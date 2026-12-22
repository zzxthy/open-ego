'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { check, fault, web, matchOrigin, origin, cleanUrl, redact, id } = require('../../packages/policy/index.cjs');
const { Files } = require('../../packages/broker/files.cjs');
const { privateState, forget } = require('../shared/private.cjs');
const { normalizeSafeKey } = require('../shared/observation.cjs');
const { Shield } = require('./shield.cjs');
const { TrustedAdapterHost } = require('./adapter-host.cjs');
const runtime = require('./runtime.cjs');
const dom = require('./observer.cjs');
const { proxyAddress, LOOPBACK_BYPASS } = require('../../packages/policy/proxy.cjs');

const execFileAsync = promisify(execFile);
const TERMINAL_STATES = new Set(['finished', 'cancelled', 'failed', 'archived']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_PERMISSIONS = new Set([
  'geolocation',
  'notifications',
  'camera',
  'microphone',
  'clipboard-read',
  'clipboard-write',
]);
const ALLOWED_STORAGE_TYPES = new Set(['cookies', 'localStorage', 'sessionStorage', 'cacheStorage', 'indexedDB']);

const TASK_FIREFOX_PREFS = Object.freeze({
  'dom.ipc.processPrelaunch.enabled': false,
  'browser.newtab.preload': false,
  'media.peerconnection.enabled': false,
  'network.dns.disablePrefetch': true,
  'network.prefetch-next': false,
  'network.http.speculative-parallel-limit': 0,
});

const dialog = async (mode, title, signal) => {
  const { stdout } = await execFileAsync(runtime.shieldPath(), [mode, Buffer.from(title).toString('base64')], {
    windowsHide: true,
    signal,
    timeout: 90000,
  });
  check(stdout.trim(), 'FILE_DENIED');
  return Buffer.from(stdout.trim(), 'base64').toString();
};

class Camoucat {
  name = 'Camoucat ' + runtime.version;
  embedded = false;
  explicitHandoff = true;

  constructor({
    folder,
    site,
    logger,
    onControl = () => {},
    onClose = () => {},
    chooseFile = dialog,
    cursorEnabled = true,
  }) {
    this.folder = folder;
    this.site = site;
    this.logger = logger;
    this.onControl = onControl;
    this.onClose = onClose;
    this.cursorEnabled = cursorEnabled !== false;
    this.files = new Files(path.join(folder, 'artifacts'));
    this.files.pruneOrphans();
    this.sessions = new Map();
    this.views = new Map();
    this.incoming = new WeakMap();
    this.registerChains = new WeakMap();
    this.chooseFile = chooseFile;
    this.adapterHost = new TrustedAdapterHost({ folder, site, logger: this.logger?.child('adapter') });
  }

  connect(events) {
    this.events = events;
  }

  enableStandby(notify, enabled, memory) {
    if (!this.standby) {
      this.standby = new (require('./standby.cjs').Standby)(notify, () => this.sessions.size === 0, enabled, {
        logger: this.logger?.child('standby'),
      });
    }
    this.standby.memory(...memory);
  }

  async start(s) {
    check(!s.personal, 'PERSONAL_BROWSER_IS_NATIVE');
    const persistent = Boolean(s.taskProfile);
    const profile = persistent
      ? path.join(this.folder, 'task-profiles', s.taskProfile)
      : this.standby
        ? null
        : fs.mkdtempSync(path.join(this.folder, 'task-'));
    if (persistent) fs.mkdirSync(profile, { recursive: true });
    const entry = { profile, persistent, s, closed: false };
    const failure = () => {
      if (entry.closed) return;
      this.logger?.warn('task.window_closed', { spaceId: s.id });
      this.onClose(s);
      this.disposeProfile(s).catch((err) => this.logger?.warn('task.dispose_error', { spaceId: s.id, err }));
    };
    try {
      const options = { viewport: null, acceptDownloads: s.scopes.includes('files'), serviceWorkers: 'block' };
      const proxy = proxyAddress(s.proxy, { allowPrivate: true });
      if (proxy) options.proxy = { server: proxy, bypass: LOOPBACK_BYPASS };
      if (this.standby && !persistent) {
        entry.warm = this.standby.state === 'warm';
        entry.browser = await this.standby.take();
        entry.context = await entry.browser.newContext(options);
        entry.first = await entry.context.newPage();
      } else {
        entry.context = await require(runtime.driver).firefox.launchPersistentContext(profile, {
          ...options,
          executablePath: runtime.exe,
          headless: false,
          timeout: 45000,
          firefoxUserPrefs: TASK_FIREFOX_PREFS,
        });
        entry.first = entry.context.pages()[0];
      }
      const context = entry.context;
      // Freeze critical DOM/JS primitives before page scripts run to resist prototype tampering
      await context.addInitScript(dom.captureCleanNatives);

      context.on('page', (page) => {
        if (s.state === 'manual') {
          this.register(s, page, 'user').catch((err) => {
            this.logger?.warn('task.user_page_register_failed', { spaceId: s.id, err });
          });
        }
      });

      const marker = id('Open Ego ');
      check(entry.first?.url() === 'about:blank', 'UNEXPECTED_INITIAL_PAGE');
      await entry.first.evaluate((text) => {
        document.title = text;
      }, marker);
      entry.shield = new Shield(marker, (action) => this.onControl(s, action), failure, s.name, {
        logger: this.logger?.child('shield'),
        cursorEnabled: this.cursorEnabled,
      });
      await entry.shield.ready;
      check(entry.first.url() === 'about:blank' && (await entry.first.title()) === marker, 'INITIAL_PAGE_CHANGED');
      await entry.first.evaluate(() => {
        document.title = 'Open Ego';
      });
      context.on('close', failure);

      await context.route('**/*', async (route) => {
        const req = route.request();
        let isMainFrameNav = false;
        try {
          isMainFrameNav = req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame();
        } catch {
          isMainFrameNav = req.isNavigationRequest();
        }
        const allowResourceMatch =
          !isMainFrameNav &&
          Boolean(s.resourceOrigins?.length) &&
          (['GET', 'HEAD', 'OPTIONS'].includes(req.method()) || s.state === 'manual');
        try {
          if (allowResourceMatch) {
            matchOrigin(req.url(), s.origins, s.resourceOrigins);
          } else {
            web(req.url(), s.origins);
          }
          if (this.site) web(req.url(), this.site.origins);
          const kept = s.state === 'finished' && entry.shield.state?.mode === 'finished';
          check(!entry.closed && (kept || (!TERMINAL_STATES.has(s.state) && s.until > Date.now())), 'CONTROL_LOST');
          if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && s.state !== 'manual' && !kept) {
            check(s.state === 'running' && s.scopes.includes('interact'), 'CAPABILITY_DENIED');
          }
          // Enforce navigate capability for non-initial main-frame navigations by agent
          if (isMainFrameNav && s.state === 'running' && !kept && !s.scopes.includes('navigate')) {
            try {
              const source = req.frame().page();
              const tab = [...this.views.values()].find((v) => v.entry === entry && v.page === source);
              if (tab && tab.p.doc > 0) {
                check(false, 'CAPABILITY_DENIED');
              }
            } catch (e) {
              if (e.code === 'CAPABILITY_DENIED') throw e;
            }
          }

          // When no custom Firefox proxy is active, inspect redirects via route.fetch({ maxRedirects: 0 })
          // so cross-origin 301/302/303/307/308 Location headers are blocked before any request is sent.
          // When a per-space HTTP/SOCKS5 proxy is configured, delegate to Firefox's native proxy stack
          // via route.continue() (Playwright APIRequestContext cannot perform SOCKS5 remote DNS or plain HTTP forward proxy).
          let bypassHeaders;
          if (isMainFrameNav) {
            try {
              const source = req.frame().page();
              const tab = [...this.views.values()].find((v) => v.entry === entry && v.page === source);
              if (tab?.bypassCacheNext) {
                tab.bypassCacheNext = false;
                bypassHeaders = {
                  ...req.headers(),
                  'cache-control': 'no-cache, no-store, must-revalidate',
                  pragma: 'no-cache',
                };
              }
            } catch {}
          }
          if (!proxy) {
            let response;
            try {
              response = await route.fetch(
                bypassHeaders ? { maxRedirects: 0, headers: bypassHeaders } : { maxRedirects: 0 }
              );
            } catch (fetchErr) {
              this.logger?.warn('route.fetch_failed', { spaceId: s.id, url: cleanUrl(req.url()), err: fetchErr });
              await route.abort().catch(() => {});
              return;
            }
            const status = response.status();
            const headers = response.headers();
            if (REDIRECT_STATUSES.has(status) && headers.location) {
              let dest;
              try {
                dest = new URL(headers.location, req.url()).href;
              } catch {
                throw fault('INVALID_URL');
              }
              if (allowResourceMatch) {
                matchOrigin(dest, s.origins, s.resourceOrigins);
              } else {
                web(dest, s.origins);
              }
              if (this.site) web(dest, this.site.origins);
            }
            await route.fulfill({ response });
          } else {
            await route.continue(bypassHeaders ? { headers: bypassHeaders } : undefined);
          }
        } catch (e) {
          this.logger?.info('route.blocked', {
            spaceId: s.id,
            code: e.code || 'REQUEST_DENIED',
            method: req.method(),
            url: cleanUrl(req.url()),
          });
          try {
            const source = req.frame().page();
            const tab = [...this.views.values()].find((v) => v.entry === entry && v.page === source);
            tab?.p.events.emit('requestBlocked', { code: e.code || 'REQUEST_DENIED', method: req.method() });
          } catch {
            // No frame yet on an initial popup request.
          }
          await route.abort().catch(() => {});
        }
      });

      await context.routeWebSocket('**/*', (socket) => {
        try {
          const rawWs = socket.url();
          const httpEquiv = rawWs.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
          if (s.resourceOrigins?.length) {
            matchOrigin(httpEquiv, s.origins, s.resourceOrigins);
            if (this.site) web(httpEquiv, this.site.origins);
            socket.connectToServer();
            return;
          }
        } catch {}
        socket.close();
      });
      return entry;
    } catch (e) {
      this.logger?.error('task.start_failed', { spaceId: s.id, err: e });
      entry.closed = true;
      entry.shield?.close();
      await (entry.browser || entry.context)?.close().catch(() => {});
      if (profile && !persistent) await this.removeProfile(profile).catch(() => {});
      throw e;
    }
  }

  async removeProfile(profile) {
    const base = path.basename(profile);
    check(
      path.dirname(profile) === this.folder && base !== 'task-profiles' && /^task-[\w-]+$/.test(base),
      'BAD_PROFILE'
    );
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }

  async session(s) {
    if (!this.sessions.has(s.id)) {
      const promise = this.start(s);
      this.sessions.set(s.id, promise);
      promise.catch(() => {
        if (this.sessions.get(s.id) === promise) this.sessions.delete(s.id);
        if (!this.sessions.size) this.standby?.prepare();
      });
    }
    return this.sessions.get(s.id);
  }

  // Serialize incoming page registrations per space instead of dropping concurrent tabs
  register(s, page, openedBy, parent) {
    const prev = this.registerChains.get(s) || Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        const key = parent?.id || id('user_');
        this.incoming.set(s, { page, openedBy, key });
        try {
          return await this.events.openPopup(s, { openedBy, opener: key, activate: false });
        } finally {
          if (this.incoming.get(s)?.page === page) this.incoming.delete(s);
        }
      });
    this.registerChains.set(s, next);
    return next;
  }

  async openTab(s, p) {
    const entry = await this.session(s);
    const user = p.openedBy === 'user';
    const incoming = this.incoming.get(s);
    check(!entry.closed && s.state === (user ? 'manual' : 'running'), 'CONTROL_LOST');
    const external = incoming && incoming.key === p.opener && incoming.openedBy === p.openedBy;
    check(!user || external, 'USER_PAGE_PROTECTED');
    const page = external ? incoming.page : entry.first || (await entry.context.newPage());
    entry.first = null;
    if (!user) await entry.shield.set('running');
    if (user) p.opener = null;
    const v = dom.view(page);
    v.s = s;
    v.p = p;
    v.entry = entry;
    this.views.set(p.id, v);

    page.on('framenavigated', (frame) => {
      dom.invalidate(frame);
      if (frame !== page.mainFrame()) return;
      const url = frame.url();
      p.doc++;
      p.url = url === 'about:blank' ? '' : url;
      p.error = '';
      forget(p);
      p.events.emit('navigation', { url: cleanUrl(p.url), document: p.doc });
      if (p.url && (!s.origins.includes(origin(p.url)) || (this.site && !this.site.origins.includes(origin(p.url))))) {
        p.error = 'ORIGIN_DENIED';
        p.events.emit('error', { code: p.error });
        // In proxy mode where route.continue() bypasses redirect pre-checks, stop loading immediately.
        v.page.evaluate(() => window.stop()).catch(() => {});
      }
    });

    page.on('request', (r) => {
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) {
        p.loading = true;
        p.loaded = false;
      }
    });

    page.on('load', () =>
      this.loaded(v).catch((err) => this.logger?.warn('page.load_error', { spaceId: s.id, page: p.label, err }))
    );

    page.on('download', async (download) => {
      let fileEntry;
      try {
        check(s.scopes.includes('files') && s.state === 'running' && p.openedBy !== 'user', 'FILE_DENIED');
        web(download.url(), s.origins);
        if (this.site) web(download.url(), this.site.origins);
        const epoch = s.epoch;
        fileEntry = this.files.allocate(s, p, download.suggestedFilename(), download.url());
        fileEntry.cancel = () => download.cancel().catch(() => {});
        await download.saveAs(fileEntry.path);
        check(s.epoch === epoch && s.state === 'running', 'CONTROL_LOST');
        p.events.emit('download', await this.files.complete(fileEntry));
      } catch (err) {
        this.logger?.warn('download.failed', { spaceId: s.id, page: p.label, err });
        await download.cancel().catch(() => {});
        if (fileEntry) {
          fileEntry.status = 'failed';
          try {
            this.files.delete(fileEntry);
          } catch (delErr) {
            this.logger?.warn('download.cleanup_failed', { spaceId: s.id, fileId: fileEntry.id, err: delErr });
          }
        }
      }
    });

    page.on('dialog', (d) => {
      v.dialog = d;
      p.dialog = { type: d.type(), message: redact(d.message(), 160), origin: origin(p.url) };
      p.events.emit('dialog', p.dialog);
    });

    page.on('popup', async (popup) => {
      if (s.state === 'manual') return;
      try {
        check(s.state === 'running' && s.scopes.includes('navigate'), 'POPUP_BLOCKED');
        // Allow initial about:blank popup a short window to start navigating before origin check
        if (popup.url() === 'about:blank') {
          await popup.waitForURL((u) => u.href !== 'about:blank', { timeout: 1500 }).catch(() => {});
        }
        const popupUrl = popup.url();
        const allowed =
          s.origins.includes(origin(popupUrl)) && (!this.site || this.site.origins.includes(origin(popupUrl)));
        check(allowed, 'POPUP_BLOCKED');
        const child = await this.register(s, popup, 'popup', p);
        p.events.emit('popup', { label: child.label, targetId: child.id });
      } catch (e) {
        await popup.close().catch(() => {});
        p.events.emit('error', { code: e.code || 'POPUP_BLOCKED' });
      }
    });

    page.on('close', () => {
      if (!this.views.delete(p.id)) return;
      forget(p);
      p.error = 'PAGE_CLOSED';
      p.loaded = false;
      if (!entry.closed) {
        s.pages.delete(p.id);
        if (s.active === p.id) s.active = s.pages.keys().next().value || '';
        if (!s.pages.size) this.onClose(s);
      }
    });

    if (external && page.url() !== 'about:blank') {
      p.url = page.url();
      p.doc++;
      await this.loaded(v);
    }
  }

  async loaded(v) {
    const { page, p } = v;
    const doc = p.doc;
    const title = await page.title();
    if (doc !== p.doc || page.isClosed() || p.error) return;
    p.title = redact(title, 160);
    p.loading = false;
    if (!p.loaded) p.events.emit('load', { url: cleanUrl(p.url) });
    p.loaded = true;
  }

  get(s, p) {
    const v = this.views.get(p.id);
    check(v?.s === s && !v.page.isClosed() && !v.entry.closed, 'PAGE_CLOSED');
    if (s.state === 'running') {
      check(!v.entry.shield.dead && v.entry.shield.state?.mode !== 'manual', 'SHIELD_LOST');
    }
    return v;
  }

  async navigate(s, p, url, options = {}) {
    web(url, s.origins);
    if (this.site) web(url, this.site.origins);
    const v = this.get(s, p);
    p.loading = true;
    p.loaded = false;
    try {
      await v.page.goto(url, { waitUntil: options.waitUntil || 'load', timeout: options.timeout || 30000 });
      await this.loaded(v);
      return { url: cleanUrl(p.url), title: p.title, document: p.doc };
    } catch (e) {
      if (e.name === 'TimeoutError') {
        try {
          const committedUrl = v.page.url();
          if (committedUrl && committedUrl !== 'about:blank' && s.origins.includes(origin(committedUrl))) {
            const ready = await v.page.evaluate(() => document.readyState).catch(() => 'loading');
            if (ready !== 'loading') {
              p.url = committedUrl;
              await this.loaded(v);
              return { url: cleanUrl(p.url), title: p.title, document: p.doc, partial: true };
            }
          }
        } catch {}
      }
      this.logger?.warn('page.navigate_failed', { spaceId: s.id, url: cleanUrl(url), err: e });
      p.loading = false;
      p.loaded = false;
      p.error = e.name === 'TimeoutError' ? 'LOAD_TIMEOUT' : 'LOAD_FAILED';
      throw fault(p.error);
    }
  }

  async inspect(s, p, a) {
    const v = this.get(s, p);
    if (v.dialog && ['acceptDialog', 'dismissDialog'].includes(a.op)) return {};
    check(!v.dialog, 'DIALOG_OPEN');
    return dom.inspect(v, s, p, a);
  }

  snapshot(s, p, a, guard) {
    return dom.snapshot(this.get(s, p), s, p, a, guard);
  }

  async preview(s, p) {
    const doc = p.doc;
    const epoch = s.epoch;
    const allowed = async () => {
      check(
        s.state === 'running' && s.scopes.includes('capture') && p.loaded && !p.loading && p.openedBy === 'agent',
        'CAPTURE_DENIED'
      );
      const m = await this.inspect(s, p, { op: 'verify' });
      check(
        !m.sensitive && !m.protected && !m.opaque && s.epoch === epoch && s.state === 'running' && p.doc === doc,
        'CAPTURE_DENIED'
      );
    };
    await allowed();
    const buf = await this.get(s, p).page.screenshot({ type: 'jpeg', quality: 52, timeout: 2400 });
    await allowed();
    return 'data:image/jpeg;base64,' + buf.toString('base64');
  }

  async screenshot(s, p, a, guard) {
    const v = this.get(s, p);
    const doc = p.doc;
    const checkPage = async () => {
      guard();
      const m = await this.inspect(s, p, { op: 'verify' });
      guard();
      check(doc === p.doc && !m.protected && !m.sensitive && !m.opaque, 'CAPTURE_DENIED');
    };
    await checkPage();
    let clip;
    if (a.target) {
      const { frame, target, index } = dom.findFrame(v, s, p, a);
      check(!index, 'UNOBSERVABLE');
      clip = (await dom.ask(frame, { op: 'describe', target })).bounds;
    }
    const buf = await v.page.screenshot({ type: 'png', clip, fullPage: !clip && !!a.fullPage, timeout: 10000 });
    await checkPage();
    const fileEntry = this.files.allocate(s, p, 'capture.png', p.url, 'screenshot');
    fs.writeFileSync(fileEntry.path, buf, { flag: 'wx' });
    const result = await this.files.complete(fileEntry);
    try {
      guard();
      check(doc === p.doc, 'STALE_DOCUMENT');
      return result;
    } catch (e) {
      try {
        this.files.delete(fileEntry);
      } catch {}
      throw e;
    }
  }

  async execute(s, p, op, a, guard, signal) {
    guard();
    const v = this.get(s, p);
    if (op === 'readiness') {
      try {
        await v.page.waitForLoadState(a.state, { timeout: 100 });
        return { ready: true };
      } catch {
        return { ready: false };
      }
    }
    if (['back', 'forward', 'reload'].includes(op)) {
      if (op === 'reload' && a.ignoreCache) v.bypassCacheNext = true;
      const method = { back: 'goBack', forward: 'goForward', reload: 'reload' }[op];
      let res;
      try {
        res = await v.page[method]({ timeout: 15000 });
      } finally {
        if (op === 'reload') v.bypassCacheNext = false;
      }
      check(res || op === 'reload', 'NO_HISTORY');
      await this.loaded(v);
      return cleanUrl(p.url);
    }
    if (op === 'acceptDialog' || op === 'dismissDialog') {
      check(v.dialog, 'NO_DIALOG');
      await v.dialog[op === 'acceptDialog' ? 'accept' : 'dismiss']();
      p.dialog = null;
      v.dialog = null;
      return true;
    }
    if (op === 'evaluate' || op === 'fetch') {
      const { frame, target } = dom.findFrame(v, s, p, a);
      check(['text', 'links', 'tables', 'count', 'selection', 'ready'].includes(a.extractor), 'UNSUPPORTED_EXTRACTOR');
      return dom.ask(frame, { op: 'extract', extractor: a.extractor, target, css: a.css });
    }
    if (op === 'waitForSelector' || op === 'waitForFunction') {
      const { frame, target } = dom.findFrame(v, s, p, a);
      const condition = a.condition ?? a.state ?? 'visible';
      check(target && ['visible', 'hidden', 'text', 'enabled'].includes(condition), 'UNSUPPORTED_CONDITION');
      check(
        a.minimum === undefined ||
          (condition === 'visible' && Number.isInteger(a.minimum) && a.minimum >= 1 && a.minimum <= 1000),
        'BAD_ARGUMENT'
      );
      return dom.ask(frame, { op: 'wait', target, condition, value: a.value, minimum: a.minimum });
    }
    if (op.startsWith('download.')) {
      const file = this.files.get(a.id, s, p);
      if (op === 'download.failure') return file.status === 'completed' ? null : file.status;
      if (op === 'download.path') return file.status === 'completed' ? 'open-ego://artifact/' + file.id : null;
      if (op === 'download.cancel') {
        if (file.status === 'progress' && file.cancel) {
          await file.cancel();
          file.status = 'cancelled';
          return true;
        }
        return false;
      }
      if (op === 'download.delete') {
        this.files.delete(file);
        return true;
      }
      if (op === 'download.saveAs') {
        const dest = await this.chooseFile('save', 'Open Ego · Save As ' + file.name, signal);
        guard();
        return this.files.save(file, dest);
      }
    }
    if (op === 'setInputFiles' || op === 'fileChooser.setFiles') {
      const state = privateState(p);
      const doc = p.doc;
      const chooser = state.chooser;
      check(!a.tokens && !a.path, 'FILE_DENIED');
      if (op === 'fileChooser.setFiles') check(chooser && chooser.id === a.chooser, 'NO_CHOOSER');
      const { frame, target } = dom.findFrame(
        v,
        s,
        p,
        op === 'setInputFiles' ? a : { frame: chooser.frame, target: { rid: chooser.rid } }
      );
      const meta = await dom.ask(frame, { op: 'describe', target, requireHit: true });
      check(meta.role === 'file', 'UNSAFE_TARGET');
      const site = origin(frame.url);
      const file = await this.chooseFile('pick', 'Open Ego · Choose a file for ' + site, signal);
      guard();
      // Validate file via file descriptor before passing path to Playwright native setInputFiles
      let fd;
      try {
        check(!fs.lstatSync(file).isSymbolicLink(), 'FILE_DENIED');
        fd = fs.openSync(file, 'r');
        const st = fs.fstatSync(fd);
        check(st.isFile() && st.size <= 8 * 1024 * 1024, 'FILE_DENIED');
      } finally {
        if (fd !== undefined) fs.closeSync(fd);
      }
      check(doc === p.doc && site === origin(frame.url), 'STALE_REFERENCE');
      const handle = await frame.source.evaluateHandle((rid) => {
        const saved = globalThis[Symbol.for('openEgo.privateRefs.v1')];
        const el = saved?.map.get(rid);
        return el?.isConnected && el.tagName === 'INPUT' && el.type === 'file' ? el : null;
      }, meta.rid);
      try {
        guard();
        check(handle.asElement() && doc === p.doc && site === origin(frame.url), 'STALE_REFERENCE');
        state.chooser = null;
        // Native browser upload — file bytes never enter untrusted page JavaScript
        await handle.asElement().setInputFiles(file);
        return { count: 1 };
      } finally {
        await handle.dispose().catch(() => {});
      }
    }

    if (op === 'clearOriginData') {
      const targetOrigin = a.origin ? web(a.origin, s.origins).origin : origin(p.url);
      check(targetOrigin && s.origins.includes(targetOrigin), 'ORIGIN_DENIED');
      const requested = Array.isArray(a.types) && a.types.length ? a.types : [...ALLOWED_STORAGE_TYPES];
      check(
        requested.every((t) => ALLOWED_STORAGE_TYPES.has(t)),
        'BAD_ARGUMENT'
      );
      const types = [...new Set(requested)];
      const cleared = [];
      const skipped = [];
      const targetHost = new URL(targetOrigin).hostname;
      if (types.includes('cookies')) {
        await v.entry.context.clearCookies({ domain: targetHost });
        cleared.push('cookies');
      }
      const pageStorageTypes = types.filter((t) => t !== 'cookies');
      if (pageStorageTypes.length) {
        if (origin(p.url) === targetOrigin) {
          const done = await v.page.evaluate(async (list) => {
            const removed = [];
            if (list.includes('localStorage')) {
              try {
                localStorage.clear();
                removed.push('localStorage');
              } catch {}
            }
            if (list.includes('sessionStorage')) {
              try {
                sessionStorage.clear();
                removed.push('sessionStorage');
              } catch {}
            }
            if (list.includes('cacheStorage') && typeof caches !== 'undefined') {
              try {
                const keys = await caches.keys();
                await Promise.all(keys.map((k) => caches.delete(k)));
                removed.push('cacheStorage');
              } catch {}
            }
            if (
              list.includes('indexedDB') &&
              typeof indexedDB !== 'undefined' &&
              typeof indexedDB.databases === 'function'
            ) {
              try {
                const dbs = await indexedDB.databases();
                await Promise.all(
                  dbs
                    .filter((d) => d.name)
                    .map(
                      (d) =>
                        new Promise((resolve) => {
                          const req = indexedDB.deleteDatabase(d.name);
                          req.onsuccess = req.onerror = req.onblocked = () => resolve();
                        })
                    )
                );
                removed.push('indexedDB');
              } catch {}
            }
            return removed;
          }, pageStorageTypes);
          cleared.push(...done);
          for (const t of pageStorageTypes) if (!done.includes(t)) skipped.push(t);
        } else {
          skipped.push(...pageStorageTypes);
        }
      }
      guard();
      return { origin: targetOrigin, cleared, skipped };
    }
    if (op === 'deleteCookie') {
      check(typeof a.name === 'string' && a.name.length > 0 && a.name.length <= 256, 'BAD_ARGUMENT');
      const targetOrigin = a.url ? web(a.url, s.origins).origin : origin(p.url);
      check(targetOrigin && s.origins.includes(targetOrigin), 'ORIGIN_DENIED');
      const opts = { name: a.name, domain: new URL(targetOrigin).hostname };
      if (a.path !== undefined) {
        check(typeof a.path === 'string' && a.path.startsWith('/') && a.path.length <= 512, 'BAD_ARGUMENT');
        opts.path = a.path;
      }
      await v.entry.context.clearCookies(opts);
      guard();
      return { deleted: a.name, origin: targetOrigin, ...(opts.path ? { path: opts.path } : {}) };
    }
    if (op === 'setPermission') {
      check(ALLOWED_PERMISSIONS.has(a.permission), 'BAD_ARGUMENT');
      check(['granted', 'denied', 'default'].includes(a.setting), 'BAD_ARGUMENT');
      const targetOrigin = a.origin ? web(a.origin, s.origins).origin : origin(p.url);
      check(targetOrigin && s.origins.includes(targetOrigin), 'ORIGIN_DENIED');
      v.entry.grantedPermissions ??= new Map();
      const set = v.entry.grantedPermissions.get(targetOrigin) || new Set();
      if (a.setting === 'granted') {
        set.add(a.permission);
        v.entry.grantedPermissions.set(targetOrigin, set);
        await v.entry.context.grantPermissions([a.permission], { origin: targetOrigin });
      } else {
        set.delete(a.permission);
        if (!set.size) v.entry.grantedPermissions.delete(targetOrigin);
        await v.entry.context.clearPermissions();
        for (const [orig, perms] of v.entry.grantedPermissions) {
          if (perms.size) await v.entry.context.grantPermissions([...perms], { origin: orig });
        }
      }
      guard();
      return {
        permission: a.permission,
        setting: a.setting,
        origin: targetOrigin,
        effective: a.setting === 'granted' ? 'granted' : 'cleared',
      };
    }
    if (op === 'adapter.capabilities') {
      return this.adapterHost.capabilities({ s, site: a.site });
    }
    if (op === 'adapter.execute') {
      return this.adapterHost.execute({
        view: v,
        s,
        p,
        site: a.site,
        action: a.action,
        input: a.input,
        guard,
        signal,
        onSync: () => this.loaded(v),
        snapshot: (opts) => dom.snapshot(v, s, p, opts, guard),
      });
    }

    // Native Playwright keyboard dispatch on main frame so modern rich editors (Slate/ProseMirror/Monaco)
    // receive genuine trusted browser keyboard events while preserving Open Ego's safe-key & target checks.
    const richHtmlPaste =
      op === 'keyboard.paste' &&
      a.value &&
      typeof a.value === 'object' &&
      !Array.isArray(a.value) &&
      typeof a.value.html === 'string' &&
      a.value.html.length > 0;
    if (
      ['keyboard.insertText', 'keyboard.type', 'keyboard.paste'].includes(op) &&
      !richHtmlPaste &&
      (!a.frame || a.frame === 0)
    ) {
      const text = a.value && typeof a.value === 'object' && !Array.isArray(a.value) ? a.value.text : a.value;
      check(typeof text === 'string' && text.length <= 32768, 'BAD_ARGUMENT');
      const editable = await v.page.evaluate(() => {
        let e = document.activeElement;
        while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
        if (!e) return false;
        if (e.isContentEditable) return true;
        if (e.tagName === 'TEXTAREA') return !e.readOnly && !e.disabled;
        if (e.tagName === 'INPUT') {
          return (
            !e.readOnly &&
            !e.disabled &&
            !['password', 'hidden', 'file', 'submit', 'checkbox', 'radio'].includes(e.type)
          );
        }
        return false;
      });
      check(editable, 'UNSAFE_TARGET');
      guard();
      await v.page.keyboard.insertText(text);
      guard();
      return { length: text.length };
    }
    if (['keyboard.press', 'keyboard.down', 'keyboard.up'].includes(op) && (!a.frame || a.frame === 0)) {
      const { chord } = normalizeSafeKey(a.key);
      guard();
      const method = op.split('.')[1];
      await v.page.keyboard[method](chord);
      guard();
      return true;
    }

    check(
      /^(click|dblclick|hover|dragAndDrop|fill|focus|press|selectOption|keyboard\..+|mouse\..+)$/.test(op),
      'UNSUPPORTED_OPERATION'
    );
    if (v.entry?.shield && /^(click|dblclick|hover|dragAndDrop|fill|mouse\.click|mouse\.move|mouse\.wheel)$/.test(op)) {
      const pt = a.point;
      const defaultLabels = {
        click: 'Click element',
        dblclick: 'Double click',
        hover: 'Hover element',
        dragAndDrop: 'Drag & drop',
        fill: 'Fill text',
        'mouse.click': 'Click',
        'mouse.move': 'Move pointer',
        'mouse.wheel': 'Scroll page',
      };
      const actionLabel = a.label || defaultLabels[op] || op;
      const show = (x, y) => {
        if (!a.frame || a.frame === 0) {
          v.page
            .evaluate(() => ({
              ox: Math.max(0, Math.round((window.mozInnerScreenX ?? window.screenX) - window.screenX)),
              oy: Math.max(0, Math.round((window.mozInnerScreenY ?? window.screenY) - window.screenY)),
            }))
            .then((offset) => v.entry.shield.showCursor(x, y, actionLabel, offset.ox, offset.oy))
            .catch(() => v.entry.shield.showCursor(x, y, actionLabel, 0, 78));
        } else {
          const { frame } = dom.findFrame(v, s, p, a);
          Promise.all([
            v.page.evaluate(() => ({
              ox: Math.max(0, Math.round((window.mozInnerScreenX ?? window.screenX) - window.screenX)),
              oy: Math.max(0, Math.round((window.mozInnerScreenY ?? window.screenY) - window.screenY)),
            })),
            frame.source
              .frameElement()
              .then((el) => el.boundingBox())
              .catch(() => null),
          ])
            .then(([offset, box]) => {
              const fx = box ? box.x : 0;
              const fy = box ? box.y : 0;
              v.entry.shield.showCursor(x + fx, y + fy, actionLabel, offset.ox, offset.oy);
            })
            .catch(() => v.entry.shield.showCursor(x, y, actionLabel, 0, 78));
        }
      };
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        show(pt.x, pt.y);
      } else {
        const cached = privateState(p).observed?.bounds;
        if (cached && Number.isFinite(cached.x) && Number.isFinite(cached.y)) {
          show(cached.x + cached.width / 2, cached.y + cached.height / 2);
        }
      }
    }
    let onDialogOpened;
    const dialogRace = new Promise((resolve) => {
      onDialogOpened = (d) => {
        setImmediate(() => {
          resolve({
            __dialogInterrupted: true,
            dialog: p.dialog || { type: d.type(), message: redact(d.message(), 160), origin: origin(p.url) },
          });
        });
      };
      v.page.once('dialog', onDialogOpened);
    });
    const actPromise = dom.act(v, s, p, op, a, guard);
    let result;
    try {
      result = await Promise.race([actPromise, dialogRace]);
    } finally {
      v.page.off('dialog', onDialogOpened);
    }
    if (result?.__dialogInterrupted) {
      actPromise.catch(() => {});
      return { dialog: result.dialog };
    }
    if (result?.nativeLink) {
      check(s.scopes.includes('navigate'), 'CAPABILITY_DENIED');
      const { href, rid, form, enter } = result.nativeLink;
      web(href, s.origins);
      if (this.site) web(href, this.site.origins);
      const { frame } = dom.findFrame(v, s, p, a);
      const proof = privateState(p).observed;
      const handle = await frame.source.evaluateHandle(
        ({ rid: itemRid, href: targetHref, form: isForm }) => {
          const saved = globalThis[Symbol.for('openEgo.privateRefs.v1')];
          const link = saved?.map.get(itemRid);
          if (!link?.isConnected) return null;
          if (!isForm) return link.href === targetHref ? link : null;
          if (!link.form) return null;
          const btn =
            link.type === 'submit' ? link : [...link.form.elements].find((x) => x.type === 'submit' && !x.disabled);
          const dest = btn?.hasAttribute('formaction') ? btn.formAction : link.form.action;
          return dest === targetHref ? link : null;
        },
        { rid, href, form }
      );
      try {
        guard();
        check(
          handle.asElement() && proof?.doc === p.doc && proof.epoch === s.epoch && proof.frame === dom.frameKey(frame),
          'STALE_REFERENCE'
        );
        if (enter) await handle.asElement().press('Enter', { timeout: 1500, noWaitAfter: true });
        else await handle.asElement().click({ timeout: 1500, noWaitAfter: true });
        return { clicked: 1 };
      } finally {
        await handle.dispose().catch(() => {});
      }
    }
    if (result?.fileChooser) {
      const chooser = { id: id('fc_'), multiple: result.multiple };
      privateState(p).chooser = { ...chooser, rid: result.rid, frame: dom.findFrame(v, s, p, a).index };
      p.events.emit('filechooser', chooser);
      return chooser;
    }
    return result;
  }

  pause(s, p) {
    forget(p);
    const v = this.views.get(p.id);
    if (!v) return;
    v.entry?.shield?.hideCursor();
    dom.release(v.page);
    if (TERMINAL_STATES.has(s.state)) {
      if (s.state !== 'finished') this.disposeProfile(s).catch(() => {});
      else v.entry.shield.set('finished').catch(() => this.onClose(s));
    } else {
      v.entry.shield.set(s.state).catch(() => this.onClose(s));
    }
  }

  async resume(s, p) {
    const v = this.get(s, p);
    await v.entry.shield.set('running');
    return this.inspect(s, p, { op: 'verify' });
  }

  async closeTab(s, p) {
    const v = this.views.get(p.id);
    this.views.delete(p.id);
    forget(p);
    if (v && !v.page.isClosed()) await v.page.close().catch(() => {});
    if (!s.pages.size) await this.disposeProfile(s);
  }

  async disposeProfile(s) {
    this.files.disposeSpace(s.id);
    const session = this.sessions.get(s.id);
    if (!session) return;
    const entry = await session.catch(() => null);
    if (!entry) return;
    if (entry.cleanup) return entry.cleanup;
    entry.closed = true;
    entry.cleanup = (async () => {
      try {
        await (entry.browser || entry.context).close().catch((err) => {
          this.logger?.warn('task.browser_close_error', { spaceId: s.id, err });
        });
      } finally {
        entry.shield.close();
        for (const p of entry.s.pages.values()) {
          this.views.delete(p.id);
          forget(p);
        }
        entry.s.pages.clear();
        entry.s.active = '';
        try {
          if (entry.profile && !entry.persistent) await this.removeProfile(entry.profile);
        } catch (err) {
          this.logger?.warn('task.profile_cleanup_failed', { spaceId: s.id, err });
        } finally {
          this.sessions.delete(s.id);
          if (!this.sessions.size) this.standby?.prepare();
        }
      }
    })();
    return entry.cleanup;
  }

  setCursorEnabled(enabled) {
    this.cursorEnabled = Boolean(enabled);
    for (const promise of this.sessions.values()) {
      promise.then((entry) => entry?.shield?.setCursorEnabled(this.cursorEnabled)).catch(() => {});
    }
  }

  async close() {
    await Promise.allSettled([
      this.standby?.close(),
      ...[...this.sessions.keys()].map((spaceId) => this.disposeProfile({ id: spaceId })),
    ]);
  }

  exportPdf() {
    throw fault('UNSUPPORTED_OPERATION');
  }

  movePersonalTab() {
    throw fault('PERSONAL_BROWSER_IS_NATIVE');
  }
}

module.exports = { Camoucat, TASK_FIREFOX_PREFS };
