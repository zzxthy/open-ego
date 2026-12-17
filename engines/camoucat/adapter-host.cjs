'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { check, fault, web, sleep } = require('../../packages/policy/index.cjs');

const MAX_UPLOAD_FILES = 10;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const BLOCKING_ADAPTER_CODES = new Set([
  'MFA_REQUIRED',
  'HUMAN_VERIFICATION_REQUIRED',
  'AUTH_REQUIRED',
  'BLOCKED_CAPTCHA',
  'BLOCKED_AUTH',
  'BLOCKED_QUOTA',
]);

function normalizeAdapterKey(rawKey) {
  const value = String(rawKey || '').trim();
  check(value.length > 0 && value.length <= 64, 'UNSAFE_KEY');
  return value
    .split('+')
    .map((part) => (part === 'ControlOrMeta' ? (process.platform === 'darwin' ? 'Meta' : 'Control') : part))
    .join('+');
}

function isPathWithinRoot(filePath, rootPath) {
  const rel = path.relative(path.resolve(rootPath), path.resolve(filePath));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function readHostConfig(folder) {
  let fileConfig = {};
  if (folder) {
    const configPath = path.join(folder, 'adapters.json');
    if (fs.existsSync(configPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        if (parsed && typeof parsed === 'object') fileConfig = parsed;
      } catch {
        throw fault('BAD_ADAPTER_CONFIG');
      }
    }
  }
  const envModule = (process.env.OPEN_EGO_ADAPTER_MODULE || '').trim();
  const modulePath = envModule || (typeof fileConfig.module === 'string' ? fileConfig.module.trim() : '');
  const envAllow = (process.env.OPEN_EGO_ADAPTER_ALLOWLIST || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const enabled = envAllow.length
    ? envAllow
    : Array.isArray(fileConfig.enabled)
      ? fileConfig.enabled.filter((x) => typeof x === 'string' && x.trim())
      : null;
  const envRoots = (process.env.OPEN_EGO_ADAPTER_UPLOAD_ROOTS || '')
    .split(path.delimiter)
    .map((x) => x.trim())
    .filter(Boolean);
  const uploadRoots = envRoots.length
    ? envRoots
    : Array.isArray(fileConfig.uploadRoots)
      ? fileConfig.uploadRoots.filter((x) => typeof x === 'string' && x.trim())
      : [];
  return { modulePath, enabled, uploadRoots };
}

function validateUploadFiles(files, uploadRoots) {
  const list = Array.isArray(files) ? files : typeof files === 'string' ? [files] : [];
  check(list.length > 0 && list.length <= MAX_UPLOAD_FILES, 'FILE_DENIED');
  const validated = [];
  for (const raw of list) {
    check(typeof raw === 'string' && raw.trim().length > 0, 'FILE_DENIED');
    const resolved = path.resolve(raw);
    if (uploadRoots.length) {
      check(
        uploadRoots.some((root) => isPathWithinRoot(resolved, root)),
        'FILE_DENIED'
      );
    }
    let fd;
    try {
      const lst = fs.lstatSync(resolved);
      check(!lst.isSymbolicLink() && lst.isFile(), 'FILE_DENIED');
      fd = fs.openSync(resolved, 'r');
      const st = fs.fstatSync(fd);
      check(st.isFile() && st.size <= MAX_UPLOAD_BYTES, 'FILE_DENIED');
      validated.push(resolved);
    } catch (err) {
      if (err?.code === 'FILE_DENIED') throw err;
      throw fault('FILE_DENIED');
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  return validated;
}

class TrustedAdapterHost {
  constructor({ folder, site = null, logger = null } = {}) {
    this.folder = folder;
    this.site = site;
    this.logger = logger;
    this.cachedPath = '';
    this.cachedRuntime = null;
  }

  config() {
    return readHostConfig(this.folder);
  }

  isConfigured() {
    return Boolean(this.config().modulePath);
  }

  async loadRuntime() {
    const cfg = this.config();
    check(cfg.modulePath, 'ADAPTER_NOT_CONFIGURED');
    const resolved = path.resolve(cfg.modulePath);
    check(/\.(?:mjs|cjs|js)$/i.test(resolved), 'BAD_ADAPTER_CONFIG');
    let st;
    try {
      st = fs.lstatSync(resolved);
    } catch {
      throw fault('ADAPTER_NOT_CONFIGURED');
    }
    check(st.isFile() && !st.isSymbolicLink(), 'BAD_ADAPTER_CONFIG');
    if (this.cachedRuntime && this.cachedPath === resolved) {
      return { runtime: this.cachedRuntime, cfg };
    }
    const mod = await import(pathToFileURL(resolved).href);
    const factory = mod.createSiteRuntime || mod.default?.createSiteRuntime;
    check(typeof factory === 'function', 'BAD_ADAPTER_CONFIG');
    const runtime = factory();
    check(typeof runtime?.execute === 'function' && typeof runtime?.capabilities === 'function', 'BAD_ADAPTER_CONFIG');
    this.cachedPath = resolved;
    this.cachedRuntime = runtime;
    this.logger?.info('adapter.loaded', { module: path.basename(resolved) });
    return { runtime, cfg };
  }

  assertAllowed(siteId, s, cfg) {
    check(typeof siteId === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(siteId), 'BAD_ADAPTER');
    if (cfg.enabled && !cfg.enabled.includes(siteId)) throw fault('ADAPTER_NOT_APPROVED');
    check(Array.isArray(s.adapters) && s.adapters.includes(siteId), 'ADAPTER_NOT_APPROVED');
  }

  createAdapterPage({ view, s, p, guard, signal, uploadRoots, onSync, snapshot }) {
    const page = view.page;
    const siteFixture = this.site;
    const syncMeta = async () => {
      try {
        if (!page.isClosed()) {
          p.url = page.url();
          await onSync?.();
        }
      } catch {}
    };

    return {
      url: async () => {
        guard();
        return page.url();
      },
      title: async () => {
        guard();
        return page.title();
      },
      goto: async (targetUrl, opts = {}) => {
        guard();
        check(s.scopes.includes('navigate'), 'CAPABILITY_DENIED');
        web(targetUrl, s.origins);
        if (siteFixture) web(targetUrl, siteFixture.origins);
        try {
          await page.goto(targetUrl, {
            waitUntil: opts.waitUntil || 'domcontentloaded',
            timeout: Math.min(Number(opts.timeout) || 30000, 60000),
          });
        } catch (err) {
          if (err?.name === 'TimeoutError') {
            try {
              const current = page.url();
              if (current && current !== 'about:blank') {
                web(current, s.origins);
                const navErr = new Error('navigation committed before load timeout');
                navErr.code = 'EGO_NAVIGATION_TIMEOUT';
                throw navErr;
              }
            } catch (nested) {
              if (nested?.code === 'EGO_NAVIGATION_TIMEOUT') throw nested;
            }
          }
          throw err;
        } finally {
          await syncMeta();
        }
        guard();
      },
      evaluate: async (fn, arg) => {
        guard();
        const result = await page.evaluate(fn, arg);
        guard();
        return result;
      },
      waitForFunction: async (fn, arg, opts) => {
        guard();
        const normalizedOpts = opts && typeof opts === 'object' ? { ...opts } : undefined;
        if (normalizedOpts?.timeout) normalizedOpts.timeout = Math.min(Number(normalizedOpts.timeout), 60000);
        const handle = await page.waitForFunction(fn, arg, normalizedOpts);
        guard();
        return handle;
      },
      waitForSelector: async (selector, opts = {}) => {
        guard();
        const handle = await page.waitForSelector(selector, {
          state: opts.state || 'visible',
          timeout: Math.min(Number(opts.timeout) || 15000, 60000),
        });
        guard();
        return handle;
      },
      waitForTimeout: async (ms) => {
        await sleep(Math.max(0, Math.min(Number(ms) || 0, 30000)), signal);
        guard();
      },
      click: async (selector, opts = {}) => {
        guard();
        check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
        await page
          .locator(selector)
          .first()
          .click({
            timeout: Math.min(Number(opts.timeout) || 10000, 30000),
            force: Boolean(opts.force),
          });
        await syncMeta();
        guard();
      },
      hover: async (selector, opts = {}) => {
        guard();
        check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
        await page
          .locator(selector)
          .first()
          .hover({
            timeout: Math.min(Number(opts.timeout) || 10000, 30000),
            force: Boolean(opts.force),
          });
        guard();
      },
      fill: async (selector, value, opts = {}) => {
        guard();
        check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
        await page
          .locator(selector)
          .first()
          .fill(String(value ?? ''), {
            timeout: Math.min(Number(opts.timeout) || 10000, 30000),
          });
        guard();
      },
      setInputFiles: async (selector, files) => {
        guard();
        check(s.scopes.includes('interact') && s.scopes.includes('files'), 'CAPABILITY_DENIED');
        const validated = validateUploadFiles(files, uploadRoots);
        await page.locator(selector).first().setInputFiles(validated);
        guard();
      },
      keyboard: {
        press: async (key) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          await page.keyboard.press(normalizeAdapterKey(key));
          guard();
        },
        insertText: async (text) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          await page.keyboard.insertText(String(text ?? ''));
          guard();
        },
        type: async (text, opts = {}) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          await page.keyboard.type(String(text ?? ''), opts.delay ? { delay: Number(opts.delay) } : undefined);
          guard();
        },
        down: async (key) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          await page.keyboard.down(normalizeAdapterKey(key));
          guard();
        },
        up: async (key) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          await page.keyboard.up(normalizeAdapterKey(key));
          guard();
        },
      },
      mouse: {
        click: async (x, y) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          check(Number.isFinite(x) && Number.isFinite(y), 'BAD_ARGUMENT');
          await page.mouse.click(x, y);
          guard();
        },
        move: async (x, y) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          check(Number.isFinite(x) && Number.isFinite(y), 'BAD_ARGUMENT');
          await page.mouse.move(x, y);
          guard();
        },
        wheel: async (dx, dy) => {
          guard();
          check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          await page.mouse.wheel(Number(dx) || 0, Number(dy) || 0);
          guard();
        },
      },
      snapshot: async (opts = {}) => {
        guard();
        return snapshot ? snapshot(opts) : { items: [] };
      },
    };
  }

  async capabilities({ s, site }) {
    const { runtime, cfg } = await this.loadRuntime();
    if (site) {
      this.assertAllowed(site, s, cfg);
      return runtime.capabilities({ site });
    }
    const allowed = (s.adapters || []).filter((id) => !cfg.enabled || cfg.enabled.includes(id));
    return {
      adapters: runtime
        .list()
        .filter((item) => allowed.includes(item.id))
        .map((item) => ({
          id: item.id,
          title: item.title,
          description: item.description,
          domains: item.domains,
          actions: Object.keys(item.actions),
        })),
    };
  }

  async execute({ view, s, p, site, action, input = {}, guard, signal, onSync, snapshot }) {
    const { runtime, cfg } = await this.loadRuntime();
    check(typeof action === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(action), 'BAD_ARGUMENT');
    const resolvedSite = site || runtime.resolve({ url: view.page.url() }).adapter.id;
    this.assertAllowed(resolvedSite, s, cfg);
    const caps = runtime.capabilities({ site: resolvedSite });
    const def = caps.actions?.[action];
    check(def, 'ACTION_NOT_SUPPORTED');
    if (def.risk && def.risk !== 'read') {
      check(s.scopes.includes('interact'), 'CAPABILITY_DENIED');
    }
    if (action === 'attachFiles' || action === 'sendMedia') {
      check(s.scopes.includes('files'), 'CAPABILITY_DENIED');
    }

    const pageShim = this.createAdapterPage({
      view,
      s,
      p,
      guard,
      signal,
      uploadRoots: cfg.uploadRoots,
      onSync,
      snapshot,
    });

    try {
      const result = await runtime.execute({
        page: pageShim,
        site: resolvedSite,
        action,
        input: input && typeof input === 'object' ? input : {},
      });
      await onSync?.().catch(() => {});
      return result;
    } catch (err) {
      await onSync?.().catch(() => {});
      // Propagate Open Ego core control/security errors directly
      if (
        ['CONTROL_LOST', 'CAPABILITY_DENIED', 'ORIGIN_DENIED', 'FILE_DENIED', 'PAGE_CLOSED', 'SHIELD_LOST'].includes(
          err?.code
        )
      ) {
        throw err;
      }
      // Return structured adapter/challenge errors cleanly so callers can trigger handoff & alerting
      const code = typeof err?.code === 'string' && /^[A-Z0-9_]{2,64}$/.test(err.code) ? err.code : 'ADAPTER_ERROR';
      const blocked = BLOCKING_ADAPTER_CODES.has(code);
      return {
        ok: false,
        site: resolvedSite,
        action,
        blocked,
        code,
        error: String(err?.message || code).slice(0, 500),
        details: err?.details && typeof err.details === 'object' ? err.details : null,
      };
    }
  }
}

module.exports = { TrustedAdapterHost, BLOCKING_ADAPTER_CODES, normalizeAdapterKey, validateUploadFiles };
