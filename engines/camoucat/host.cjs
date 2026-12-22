'use strict';

const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Broker, states, terminal } = require('../../packages/broker/index.cjs');
const { Store } = require('../../packages/storage/index.cjs');
const { Logger } = require('../../packages/storage/logger.cjs');
const { LocalPipe } = require('../../packages/broker/pipe.cjs');
const { check, fault, equal, id, safeError, origin, shortText } = require('../../packages/policy/index.cjs');
const { Camoucat } = require('./index.cjs');
const runtime = require('./runtime.cjs');
const { version } = runtime;
const { PersonalSpaces } = require('./spaces.cjs');
const { proxyAddress } = require('../../packages/policy/proxy.cjs');
const { countImportedBookmarks } = require('../../packages/storage/browser-import.cjs');

const execFileAsync = promisify(execFile);

const BOOTSTRAP_TTL_MS = 25000;
const PANEL_COOKIE_NAME = 'oe_panel';

function parseCookies(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function cleanupOrphanTempDirs(folder, logger) {
  if (!folder || !fs.existsSync(folder)) return;
  for (const name of fs.readdirSync(folder)) {
    if (name === 'task-profiles' || !/^(?:task|guest)-[\w-]+$/.test(name)) continue;
    const full = path.join(folder, name);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      // Only remove directories older than 2 minutes so active sibling tests aren't disturbed
      if (Date.now() - st.mtimeMs < 120000) continue;
      fs.rmSync(full, { recursive: true, force: true });
      logger?.info('startup.orphan_removed', { name });
    } catch (err) {
      logger?.warn('startup.orphan_remove_failed', { name, err });
    }
  }
}

async function createHost({ folder, site, guest = false, allowPrivateProxy = false, consoleMode = false }) {
  fs.mkdirSync(folder, { recursive: true });
  const logger = new Logger(guest || site ? ':memory:' : folder, { component: 'host' });
  cleanupOrphanTempDirs(folder, logger);

  const store = new Store(guest || site ? ':memory:' : folder, {
    onRecover: (info) => logger.warn('store.recovered_corrupt_db', info),
  });
  const busy = new Set();
  const engine = new Camoucat({
    folder,
    site,
    cursorEnabled: store.prefs.cursorHud !== false,
    logger: logger.child('camoucat'),
    onControl: (s, op) =>
      control(s, op).catch((e) => {
        logger.warn('control.failed', { spaceId: s.id, op, err: e });
        s.notice = safeError(e).code;
      }),
    onClose: (s) => {
      if (!closed && !terminal.has(s.state)) broker.cancel(s, 'WINDOW_CLOSED');
    },
  });
  const broker = new Broker(store, engine, { allowPrivateProxy });
  const bootstrapTickets = new Map();
  const panelSessions = new Map();
  let address = '';

  function issueBootstrap(spaceKey = 'home') {
    const now = Date.now();
    for (const [k, v] of bootstrapTickets) {
      if (v.expires <= now) bootstrapTickets.delete(k);
    }
    const ticket = id('bt_');
    bootstrapTickets.set(ticket, { space: spaceKey, expires: now + BOOTSTRAP_TTL_MS });
    return `http://${address}/bootstrap/${ticket}`;
  }

  const personal = new PersonalSpaces(store, folder, guest, {
    logger: logger.child('spaces'),
    consoleMode,
  });
  const pipe = new LocalPipe(broker, path.join(folder, 'ipc'));
  let closed = false;
  const timer = setInterval(() => broker.sweep(), 1000);
  timer.unref();
  if (!guest) await pipe.start();

  async function control(s, op) {
    if (op === 'stop') {
      broker.cancel(s);
      return;
    }
    check(!busy.has(s.id), 'BUSY');
    busy.add(s.id);
    try {
      const entry = await engine.sessions.get(s.id);
      check(entry && !entry.closed, 'PAGE_CLOSED');
      s.notice = '';
      if (op === 'focus') {
        const v = engine.views.get(s.active);
        check(v, 'PAGE_CLOSED');
        await v.page.bringToFront();
      } else if (op === 'take') {
        broker.manual(s);
        await entry.shield.chain.catch(() => {});
      } else if (op === 'resume') {
        check(s.state === 'manual', 'NO_HANDOFF');
        await entry.shield.set('running');
        try {
          await broker.resume(s);
        } catch (e) {
          if (s.state === 'manual') await entry.shield.set('manual').catch(() => {});
          throw e;
        }
      } else {
        throw fault('INVALID_COMMAND');
      }
    } finally {
      busy.delete(s.id);
    }
  }

  function state() {
    const clients = [...broker.clients].map(([client, x]) => ({ client, name: x.label }));
    const requests = [...broker.pending.values()]
      .filter((r) => !r.done && !r.deciding && Date.now() - r.created < 120000)
      .map((r) => ({
        ticket: r.ticket,
        name: r.name,
        owner: broker.clients.get(r.agent)?.label,
        allowed: r.allowed,
        resources: r.resources || [],
        taskProfile: r.taskProfile || '',
        adapters: r.adapters || [],
        scopes: r.capabilities,
        ttl: r.ttl,
        claim: r.claim,
        proxy: r.proxy,
      }));
    const tasks = [...broker.spaces.values()].map((s) => ({
      id: s.id,
      name: s.name,
      status: states[s.state],
      state: s.state,
      notice: s.notice || s.reason,
      site: origin(s.pages.get(s.active)?.url),
      title: s.pages.get(s.active)?.title,
      epoch: s.epoch,
      pinned: s.pinned,
      pages: s.pages.size,
      document: s.pages.get(s.active)?.doc,
      proxy: s.proxy,
      taskProfile: s.taskProfile || '',
      adapters: s.adapters || [],
      preview: s.state === 'running' && s.scopes.includes('capture') && s.pages.get(s.active)?.loaded,
      sharing:
        s.state === 'manual'
          ? [...s.pages.values()]
              .filter((p) => p.openedBy === 'user' && p.loaded && s.origins.includes(origin(p.url)))
              .map((p) => ({
                label: p.label,
                title: p.title,
                site: origin(p.url),
                document: p.doc,
                shared: broker.canSee(s, p),
              }))
          : [],
    }));
    return {
      version,
      locale: store.prefs.locale || 'auto',
      cursorHud: store.prefs.cursorHud !== false,
      installRoot: path.resolve(__dirname, '../..'),
      importedBookmarks: guest ? 0 : countImportedBookmarks(folder),
      clients,
      requests,
      tasks,
      personal: personal.list(),
      demo: site?.base,
      guest,
      standby: engine.standby?.state,
    };
  }

  async function action({ op, key, epoch, value }) {
    check(!closed, 'APP_NOT_RUNNING');
    if (op === 'state') return state();
    if (op === 'locale') {
      store.updatePrefs({ locale: value });
      return store.prefs.locale;
    }
    if (op === 'cursorHud') {
      const enabled = Boolean(value);
      store.updatePrefs({ cursorHud: enabled });
      engine.setCursorEnabled(enabled);
      return enabled;
    }
    check(!guest, 'GUEST_RESTRICTED');
    if (op === 'personalPreview') {
      const image = personal.previews.get(key);
      check(image && image.revision === value, 'PREVIEW_UNAVAILABLE');
      return image.src;
    }
    if (op === 'minimize') {
      const win = personal.live.get(key);
      check(personal.tray && win, 'SPACE_NOT_FOUND');
      personal.tray.send('hide ' + win.pid);
      return true;
    }
    if (op === 'openPersonal') return personal.open(key);
    if (op === 'restartPersonal') {
      check(
        personal.list().some((x) => x.id === key && x.proxyPending),
        'NO_PENDING_CHANGES'
      );
      await personal.restart(key);
      return true;
    }
    if (
      ['create', 'move', 'pin', 'remove', 'rename', 'proxy'].includes(op) &&
      (op === 'create' || personal.items.some((x) => x.id === key))
    ) {
      const target = personal.change(op, key, value);
      if (op === 'create' && (personal.url || personal.openUrl)) await personal.open(target);
      return target;
    }
    if (op === 'pair') {
      pipe.pins.clear();
      return pipe.issue();
    }
    if (op === 'revoke') {
      pipe.revoke(key);
      return true;
    }
    if ((op === 'demo' || op === 'background') && site) {
      const s = broker.addSpace({
        personal: false,
        name: (op === 'demo' ? 'Handoff Demo ' : 'Background Demo ') + (broker.spaces.size + 1),
        owner: 'demo',
        allowed: site.origins,
        capabilities: ['read', 'navigate', 'interact', 'capture'],
      });
      try {
        await broker.newPage(s, { url: site.base + (op === 'demo' ? '/verify' : '/') });
        if (op === 'demo') {
          await broker.call(s.owner, { spaceId: s.id, token: s.token, epoch: s.epoch, op: 'handOff' });
        } else {
          const task = { spaceId: s.id, token: s.token, page: 'p1', epoch: s.epoch };
          await broker.call(s.owner, { ...task, op: 'snapshot' });
          await broker.call(s.owner, { ...task, op: 'click', args: { target: '#inc' }, requestId: id() });
        }
      } catch (e) {
        broker.cancel(s, 'OPEN_FAILED');
        throw e;
      }
      return true;
    }
    if (['accept', 'reject'].includes(op)) {
      const r = broker.pending.get(key);
      check(r && !r.deciding && !r.done && broker.clients.has(r.agent), 'TICKET_EXPIRED');
      if (op === 'accept') {
        if (site)
          check(
            r.allowed.every((o) => site.origins.includes(o)),
            'ORIGIN_DENIED'
          );
        // Human explicitly editing the proxy field in the panel may choose a local proxy tool
        if (!r.claim && value !== undefined) {
          r.proxy = proxyAddress(value, { allowPrivate: true });
          r.humanApprovedProxy = Boolean(r.proxy);
        }
      }
      await broker.decide(key, op === 'accept');
      return true;
    }
    const s = broker.getSpace(key);
    check(s.epoch === epoch, 'CONTROL_LOST');
    if (op === 'preview') return engine.preview(s, broker.getPage(s));
    if (op === 'share' || op === 'unshare') {
      const page = broker.getPage(s, value.label);
      return broker.shareUserPage(s, page, { epoch, document: value.document, approve: op === 'share', confirm: true });
    }
    if (op === 'stop') broker.cancel(s);
    else if (op === 'pin') s.pinned = !s.pinned;
    else if (op === 'rename') {
      const name = shortText(value, 48);
      check(name && ![...broker.spaces.values()].some((o) => o !== s && o.name === name), 'NAME_CONFLICT');
      s.name = name;
    } else if (op === 'remove' && terminal.has(s.state)) {
      await engine.disposeProfile(s);
      broker.spaces.delete(key);
    } else {
      await control(s, op);
    }
    return true;
  }

  function authenticateSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const cookieId = cookies[PANEL_COOKIE_NAME];
    if (!cookieId) return null;
    for (const [k, sess] of panelSessions) {
      if (equal(k, cookieId)) return sess;
    }
    return null;
  }

  const assets = { '/': 'index.html', '/panel.css': 'panel.css', '/panel.js': 'panel.js' };
  const server = http.createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self'; script-src 'self'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      check(req.headers.host === address, 'ACCESS_DENIED');
      const parsedUrl = new URL(req.url, 'http://' + address);
      const pathname = parsedUrl.pathname;

      if (req.method === 'GET' && pathname === '/healthz') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ ok: !closed, version, standby: engine.standby?.state || 'off' }));
      }

      // Single-use bootstrap ticket exchange: sets HttpOnly cookie and strips ticket from URL
      const bootMatch = req.method === 'GET' && /^\/bootstrap\/(bt_[\w-]+)(?:\.([a-zA-Z0-9_-]+))?$/.exec(pathname);
      if (bootMatch) {
        const [, rawTicket, suffixSpace] = bootMatch;
        let matchedKey = null;
        let entry = null;
        for (const [k, v] of bootstrapTickets) {
          if (equal(k, rawTicket)) {
            matchedKey = k;
            entry = v;
          }
        }
        check(entry && entry.expires > Date.now(), 'ACCESS_DENIED');
        bootstrapTickets.delete(matchedKey);
        const cookieId = id() + id();
        const csrf = id() + id();
        const space = suffixSpace || entry.space || 'home';
        panelSessions.set(cookieId, { csrf, space, created: Date.now() });
        if (panelSessions.size > 64) {
          panelSessions.delete(panelSessions.keys().next().value);
        }
        res.statusCode = 302;
        res.setHeader('Set-Cookie', `${PANEL_COOKIE_NAME}=${cookieId}; HttpOnly; SameSite=Strict; Path=/`);
        res.setHeader('Location', '/?space=' + encodeURIComponent(space));
        return res.end();
      }

      if (req.method === 'GET' && pathname === '/session') {
        const sess = authenticateSession(req);
        check(sess, 'ACCESS_DENIED');
        const fetchSite = req.headers['sec-fetch-site'];
        if (fetchSite) check(fetchSite === 'same-origin', 'ACCESS_DENIED');
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ token: sess.csrf, space: sess.space }));
      }

      if (req.method === 'GET' && Object.hasOwn(assets, pathname)) {
        const type = { '/': 'text/html', '/panel.js': 'text/javascript', '/panel.css': 'text/css' }[pathname];
        res.setHeader('Content-Type', type + '; charset=utf-8');
        return res.end(fs.readFileSync(path.join(__dirname, '../../apps/panel', assets[pathname])));
      }

      check(
        req.method === 'POST' && pathname === '/command' && req.headers.origin === 'http://' + address,
        'ACCESS_DENIED'
      );
      const sess = authenticateSession(req);
      check(sess && equal(req.headers['x-open-ego'], sess.csrf), 'ACCESS_DENIED');

      let row = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        row += chunk;
        check(row.length <= 4096, 'REQUEST_LIMIT');
      }
      let body;
      try {
        body = JSON.parse(row);
      } catch {
        throw fault('BAD_JSON');
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ value: await action(body) }));
    } catch (e) {
      const safe = safeError(e);
      if (safe.code !== 'ACCESS_DENIED') {
        logger.warn('panel.request_error', { path: req.url, code: safe.code, err: e });
      }
      res.statusCode =
        safe.code === 'ACCESS_DENIED'
          ? 403
          : ['BAD_JSON', 'REQUEST_LIMIT', 'INVALID_PROXY', 'PROXY_PRIVATE_DENIED', 'NAME_CONFLICT'].includes(safe.code)
            ? 400
            : safe.code === 'OPERATION_FAILED'
              ? 500
              : 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(safe));
    }
  });

  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  address = '127.0.0.1:' + server.address().port;

  async function close() {
    if (closed) return;
    closed = true;
    personal.previews.clear();
    clearInterval(timer);
    server.close();
    server.closeAllConnections();
    if (!guest) pipe.close();
    for (const s of broker.spaces.values()) {
      if (!terminal.has(s.state)) broker.cancel(s, 'APP_CLOSED');
    }
    try {
      await engine.close();
    } catch (err) {
      logger.error('host.engine_close_error', { err });
    } finally {
      try {
        broker.shutdown();
      } catch (err) {
        logger.error('host.broker_shutdown_error', { err });
      }
      try {
        store.close();
      } catch (err) {
        logger.error('host.store_close_error', { err });
      }
      try {
        site?.close();
      } catch {}
    }
  }

  async function spaceStatus(spaceId) {
    const s = broker.spaces.get(spaceId);
    if (!s) return null;
    const entry = await engine.sessions.get(s.id)?.catch(() => null);
    const activePage = s.pages.get(s.active);
    return {
      spaceId: s.id,
      name: s.name,
      state: s.state,
      epoch: s.epoch,
      pid: entry?.shield?.state?.pid || 0,
      url: activePage?.url || '',
      title: activePage?.title || '',
      loaded: Boolean(activePage?.loaded),
      notice: s.notice || s.reason || '',
    };
  }

  async function captureSpacePreview(spaceId) {
    const s = broker.spaces.get(spaceId);
    if (!s || s.state !== 'running') return null;
    const p = s.pages.get(s.active);
    if (!p || !p.loaded || p.loading) return null;
    const url = String(p.url || '');
    if (/\/(login|signin|register|mfa|verify)\b/i.test(url)) return null;
    const view = engine.views.get(p.id);
    if (!view?.page || view.page.isClosed()) return null;
    try {
      const hasPassword = await view.page
        .evaluate(() => {
          const el = document.querySelector('input[type="password"]');
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .catch(() => false);
      if (hasPassword) return null;
      const buf = await view.page.screenshot({ type: 'jpeg', quality: 50, timeout: 4500 });
      return 'data:image/jpeg;base64,' + buf.toString('base64');
    } catch {
      return null;
    }
  }

  async function arrangeWindows(mode = 'split', spaceIds = []) {
    const safeMode = ['split', 'grid', 'show_all', 'minimize_all', 'focus_pid'].includes(mode) ? mode : 'split';
    const taskPids = [];
    const targetIds = spaceIds.length ? spaceIds : [...broker.spaces.keys()];
    for (const sid of targetIds) {
      const s = broker.spaces.get(sid);
      if (!s || terminal.has(s.state)) continue;
      const entry = await engine.sessions.get(sid)?.catch(() => null);
      const pid = entry?.shield?.state?.pid || 0;
      if (pid > 0) taskPids.push(String(pid));
    }
    const primaryPid = String(personal.primaryBrowserPid || 0);
    if (process.platform !== 'win32' || (!taskPids.length && primaryPid === '0')) {
      return { ok: true, mode: safeMode, arranged: taskPids.length };
    }
    await execFileAsync(runtime.shieldPath(), ['layout', runtime.exe, safeMode, primaryPid, ...taskPids], {
      windowsHide: true,
      timeout: 6000,
    }).catch(() => {});
    return { ok: true, mode: safeMode, arranged: taskPids.length };
  }

  return {
    get url() {
      return issueBootstrap('home');
    },
    origin: 'http://' + address,
    openUrl: issueBootstrap,
    state,
    action,
    spaceStatus,
    captureSpacePreview,
    arrangeWindows,
    close,
    broker,
    engine,
    pipe,
    personal,
    store,
    logger,
  };
}

module.exports = { createHost, cleanupOrphanTempDirs };
