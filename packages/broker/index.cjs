'use strict';
const { EventEmitter } = require('node:events');
const { createBrowserPort } = require('../engine-api/index.cjs');
const {
  fault,
  check,
  id,
  digest,
  equal,
  shortText,
  redact,
  origin,
  origins,
  resourceOrigins,
  taskProfileName,
  adapterIds,
  scopes,
  web,
  cleanUrl,
  policyFor,
  controlFor,
  safeError,
  budget,
  sleep,
} = require('../policy/index.cjs');
const { Queues, Events } = require('./queue.cjs');
const { proxyAddress } = require('../policy/proxy.cjs');
const terminal = new Set(['finished', 'cancelled', 'failed', 'archived']);
const lowRisk = new Set([
  'url',
  'title',
  'info',
  'snapshot',
  'events',
  'waitForURL',
  'waitForSelector',
  'waitForEvent',
  'waitForLoadState',
  'waitForTimeout',
  'waitForFunction',
  'evaluate',
  'fetch',
  'waitForFileChooser',
  'download.failure',
  'download.path',
  'screenshot',
  'pdf',
  'adapter.capabilities',
]);
const sharedReads = new Set([
  'page',
  'userPage',
  'info',
  'snapshot',
  'title',
  'url',
  'waitForLoadState',
  'waitForSelector',
  'waitForFunction',
  'evaluate',
]);
const waits = new Set([
  'waitForURL',
  'waitForSelector',
  'waitForEvent',
  'waitForLoadState',
  'waitForTimeout',
  'waitForFunction',
  'waitForFileChooser',
]);
const commands = new Set([
  'goto',
  'reload',
  'back',
  'forward',
  'close',
  'click',
  'dblclick',
  'hover',
  'dragAndDrop',
  'fill',
  'selectOption',
  'focus',
  'press',
  'setInputFiles',
  'fileChooser.setFiles',
  'acceptDialog',
  'dismissDialog',
  'mouse.click',
  'mouse.move',
  'mouse.down',
  'mouse.up',
  'mouse.wheel',
  'keyboard.down',
  'keyboard.up',
  'keyboard.press',
  'keyboard.type',
  'keyboard.insertText',
  'keyboard.paste',
  'download.saveAs',
  'download.cancel',
  'download.delete',
  'clearOriginData',
  'deleteCookie',
  'setPermission',
  'startRecording',
  'stopRecording',
  'adapter.execute',
  ...lowRisk,
]);
const states = {
  running: '运行中',
  waiting: '等待用户',
  manual: '用户接管',
  review: '待确认',
  cancelled: '已停止',
  finished: '已完成',
  failed: '出错',
  personal: '个人',
  archived: '已归档',
};
const taskView = (s) => ({
  spaceId: s.id,
  name: s.name,
  profile: s.profile,
  taskProfile: s.taskProfile || '',
  resources: s.resourceOrigins || [],
  adapters: s.adapters || [],
  state: s.state,
  ownership: { owner: s.owner, epoch: s.epoch, controlled: s.state === 'running' },
  reason: s.reason,
  expires: s.until,
});
const pageView = (p) => ({
  label: p.label,
  spaceId: p.spaceId,
  targetId: p.id,
  openedBy: p.openedBy,
  opener: p.opener || null,
  document: p.doc,
});
class Broker extends EventEmitter {
  constructor(store, engine, options = {}) {
    super();
    this.store = store;
    this.allowPrivateProxy = Boolean(options.allowPrivateProxy);
    // Host policy is fixed at composition time. It is never selected by a page
    // or a client request. The native browser only transfers on explicit intent.
    this.explicitHandoff = engine.explicitHandoff === true;
    this.browser = createBrowserPort(engine, {
      requestHuman: (space, reason, page) => this.waitHuman(space, reason, page),
      manualInput: (space) => this.manual(space),
      openPopup: (space, options) => this.newPage(space, options),
      invalidatePreview: (key) => this.thumbnails.delete(key),
      rememberVisit: (profile, url, title) => this.store.remember('history', profile, url, title),
      readPermissions: (profile) => this.store.get('permissions:' + profile, []),
    });
    this.spaces = new Map();
    this.active = '';
    this.queues = new Queues();
    this.globalEvents = new Events();
    this.pending = new Map();
    this.cache = new Map();
    this.learned = new Map();
    this.pageGrants = new WeakMap();
    this.clients = new Map();
    this.approvals = new Map();
    this.thumbnails = new Map();
    this.pairs = new Map();
    this.on('change', () => this.saveSoon());
  }
  saveSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 180);
    this.saveTimer.unref?.();
  }
  save() {
    const saved = [];
    for (const s of this.spaces.values()) {
      if (s.guest || !this.store.profileList.some((x) => x.id === s.profile)) continue;
      saved.push({
        name: s.autoName ? '' : s.name,
        profile: s.profile,
        personal: s.personal,
        pinned: s.pinned,
        state: s.state,
        pages: [...s.pages.values()]
          .filter((p) => p.openedBy === 'user' || s.pinned || s.state === 'finished')
          .map((p) => ({
            title: redact(p.title),
            url: cleanUrl(p.url),
            pinned: p.pinned,
            suspended: !!p.suspended,
            group: p.group,
            groupColor: p.groupColor,
          })),
      });
    }
    this.store.set('restore', saved);
  }
  profile(profile) {
    return this.store.profileList.find((x) => x.id === profile);
  }
  getSpace(key) {
    const s = this.spaces.get(key);
    check(s, 'SPACE_NOT_FOUND');
    return s;
  }
  getPage(s, key) {
    const p = s.pages.get(key || s.active) || [...s.pages.values()].find((p) => p.label === key);
    check(p, 'PAGE_NOT_FOUND');
    return p;
  }
  change(s, op, status = 'OK', hash = '', saved = false) {
    if (s) {
      s.updated = Date.now();
      s.trace.unshift({ op, status, time: s.updated });
      s.trace.length = Math.min(32, s.trace.length);
      if (!s.guest && !saved)
        this.store.audit(s.id, op, status, hash, status === 'OK' && ['snapshot', 'evaluate', 'fetch'].includes(op));
    }
    this.emit('change');
  }
  addSpace({
    name,
    profile = 'default',
    guest = false,
    personal = true,
    owner = '',
    allowed = [],
    resources = [],
    taskProfile = '',
    adapters = [],
    capabilities = ['read'],
    ttl = 1800000,
    identity = '',
    token,
    proxy = '',
    humanApprovedProxy = false,
  } = {}) {
    const autoName = personal && !guest && typeof name === 'string' && !name.trim();
    if (autoName) {
      let n = this.nextSpaceNumber || 2;
      while ([...this.spaces.values()].some((x) => x.name === 'Space ' + n)) n++;
      name = 'Space ' + n;
      this.nextSpaceNumber = n + 1;
    }
    name = shortText(name || (guest ? '访客空间' : '个人空间'), 72);
    check(name, 'NAME_REQUIRED');
    check(guest || this.profile(profile), 'PROFILE_NOT_FOUND');
    check(!this.store.pendingDeletion?.has(profile), 'PROFILE_IN_USE');
    const persistentName = personal ? '' : taskProfileName(taskProfile);
    if (!personal)
      check([...this.spaces.values()].filter((s) => !s.personal && !terminal.has(s.state)).length < 8, 'TASK_LIMIT');
    if (!personal)
      check(
        ![...this.spaces.values()].some((s) => !terminal.has(s.state) && s.name === name && s.profile === profile),
        'NAME_CONFLICT'
      );
    if (persistentName) {
      check(
        ![...this.spaces.values()].some(
          (s) => !s.personal && !terminal.has(s.state) && s.taskProfile === persistentName
        ),
        'PROFILE_IN_USE'
      );
    }
    const maxTtl = persistentName ? 28800000 : 3600000;
    const sid = id('s_');
    const s = {
      id: sid,
      name,
      autoName,
      profile: guest ? 'guest_' + sid : profile,
      taskProfile: persistentName,
      guest,
      personal,
      owner,
      proxy: proxyAddress(proxy, { allowPrivate: personal || this.allowPrivateProxy || humanApprovedProxy }),
      scopes: personal ? [] : scopes(capabilities),
      origins: personal ? [] : origins(allowed),
      resourceOrigins: personal ? [] : resourceOrigins(resources),
      adapters: personal ? [] : adapterIds(adapters),
      token: token || id('t_'),
      epoch: 1,
      until: Date.now() + Math.max(1000, Math.min(Number(ttl) || 1800000, maxTtl)),
      identity: shortText(identity, 120),
      state: personal ? 'personal' : 'running',
      reason: '',
      pages: new Map(),
      serial: 0,
      pinned: false,
      active: '',
      trace: [],
      controller: new AbortController(),
      updated: Date.now(),
    };
    this.spaces.set(sid, s);
    if (!this.active) this.active = sid;
    this.change(s, 'space.created');
    return s;
  }
  canSee(s, p) {
    if (!p || s.personal || p.openedBy === 'unknown' || s.pages.get(p.id) !== p) return false;
    if (p.openedBy !== 'user') return true;
    const grant = this.pageGrants.get(p);
    return (
      !!grant &&
      grant.space === s.id &&
      grant.owner === s.owner &&
      grant.doc === p.doc &&
      grant.route === p.route &&
      grant.url === p.url &&
      grant.tokenHash === digest(s.token) &&
      s.origins.includes(origin(p.url))
    );
  }
  shareUserPage(s, p, { epoch, document, route, approve, confirm }) {
    check(!s.personal && s.state === 'manual' && s.epoch === epoch && s.until > Date.now(), 'CONTROL_LOST');
    check(
      p && s.pages.get(p.id) === p && p.openedBy === 'user' && p.doc === document && p.route === route,
      'STALE_PAGE'
    );
    check(typeof approve === 'boolean' && confirm === true, 'CONFIRM_REQUIRED');
    if (approve) {
      check(p.url && p.loaded && !p.loading && !p.error && s.origins.includes(origin(p.url)), 'PAGE_NOT_LOADED');
      this.pageGrants.set(p, {
        space: s.id,
        owner: s.owner,
        tokenHash: digest(s.token),
        doc: p.doc,
        route: p.route,
        url: p.url,
      });
    } else this.pageGrants.delete(p);
    this.thumbnails.delete(p.id);
    this.change(s, approve ? 'page.sharedReadOnly' : 'page.revoked');
    return approve;
  }
  async newPage(s, { url = '', openedBy = 'agent', opener = null, activate = false } = {}) {
    check(this.spaces.has(s.id), 'SPACE_NOT_FOUND');
    if (!s.personal)
      check(
        s.pages.size < 12 &&
          [...this.spaces.values()].filter((x) => !x.personal).reduce((n, x) => n + x.pages.size, 0) < 32,
        'TASK_TAB_LIMIT'
      );
    if (url) web(url, s.personal ? undefined : s.origins);
    const automated = !s.personal && ['agent', 'popup'].includes(openedBy);
    const openingEpoch = s.epoch;
    if (automated) check(s.state === 'running', 'CONTROL_LOST');
    const p = {
      id: id('pg_'),
      label: 'p' + ++s.serial,
      spaceId: s.id,
      openedBy,
      opener,
      doc: 0,
      url: '',
      title: '新标签页',
      loaded: false,
      loading: false,
      events: new Events(),
      pinned: false,
      group: '',
      groupColor: 0,
      zoom: this.store.prefs.zoom,
    };
    s.pages.set(p.id, p);
    if (!s.active || activate) s.active = p.id;
    try {
      await this.browser.openTab(s, p);
      // A delayed adapter must not navigate after revocation, even if the person
      // already returned control under a new generation while openTab was pending.
      check(this.spaces.get(s.id) === s && s.pages.get(p.id) === p, 'PAGE_CLOSED');
      if (automated) this.checkControl(s, openingEpoch);
      if (url) await this.browser.navigate(s, p, url);
      else p.loaded = true;
      this.change(s, 'page.opened');
      return p;
    } catch (e) {
      s.pages.delete(p.id);
      if (s.active === p.id) s.active = s.pages.keys().next().value || '';
      await this.browser.closeTab(s, p).catch(() => {});
      throw e;
    }
  }
  nextLive(s, p) {
    const pages = [...s.pages.values()];
    const i = pages.indexOf(p);
    return [...pages.slice(i + 1), ...pages.slice(0, i).reverse()].find(
      (x) => x !== p && !x.suspended && !x.transition
    );
  }
  async suspendPin(s, p) {
    check(s.personal && p.openedBy === 'user' && p.pinned && s.pages.get(p.id) === p, 'TASK_ISOLATION');
    if (p.suspended || p.transition) return false;
    p.transition = true;
    try {
      if (s.active === p.id) {
        let fallback = this.nextLive(s, p);
        if (!fallback) fallback = await this.newPage(s, { openedBy: 'user' });
        check(
          this.spaces.get(s.id) === s && s.pages.get(p.id) === p && s.pages.get(fallback.id) === fallback && p.pinned,
          'STALE_PAGE'
        );
        if (s.active === p.id) s.active = fallback.id;
      }
      this.thumbnails.delete(p.id);
      await this.browser.closeTab(s, p);
      // A bookmark does not restore form bodies, query strings or old handles.
      Object.assign(p, {
        suspended: true,
        doc: p.doc + 1,
        loaded: false,
        loading: false,
        canBack: false,
        canForward: false,
        error: '',
        dialog: null,
        url: p.url ? cleanUrl(p.url) : '',
      });
      this.change(s, 'page.unloaded');
      return true;
    } finally {
      p.transition = false;
    }
  }
  async awaken(s, p) {
    check(!p.transition && s.pages.get(p.id) === p, 'STALE_PAGE');
    if (!p.suspended) return;
    check(s.personal && p.openedBy === 'user', 'TASK_ISOLATION');
    const url = p.url;
    p.transition = true;
    try {
      await this.browser.openTab(s, p);
      check(this.spaces.get(s.id) === s && s.pages.get(p.id) === p, 'PAGE_CLOSED');
      if (url) await this.browser.navigate(s, p, url);
      else p.loaded = true;
      check(this.spaces.get(s.id) === s && s.pages.get(p.id) === p, 'PAGE_CLOSED');
      p.suspended = false;
      this.change(s, 'page.reopened');
    } catch (e) {
      await this.browser.closeTab(s, p).catch(() => {});
      p.url = url;
      p.loading = false;
      throw e;
    } finally {
      p.transition = false;
    }
  }
  reorderSpace(s, before) {
    check(
      s !== before &&
        s.windowId === before.windowId &&
        s.pinned === before.pinned &&
        this.spaces.get(s.id) === s &&
        this.spaces.get(before.id) === before,
      'WRONG_WINDOW'
    );
    const a = [...this.spaces.values()];
    const index = a.indexOf(before);
    a.splice(a.indexOf(s), 1);
    a.splice(index, 0, s);
    this.spaces = new Map(a.map((x) => [x.id, x]));
    this.change(s, 'space.reordered');
  }
  async movePersonalTab(from, to, p) {
    const guard = () => {
      check(
        !p.suspended &&
          !p.transition &&
          from !== to &&
          from.personal &&
          to.personal &&
          !from.guest &&
          !to.guest &&
          from.profile === to.profile &&
          p.openedBy === 'user',
        'TASK_ISOLATION'
      );
      check(
        this.spaces.get(from.id) === from &&
          this.spaces.get(to.id) === to &&
          from.pages.get(p.id) === p &&
          !to.pages.has(p.id),
        'STALE_PAGE'
      );
    };
    guard();
    if (!this.nextLive(from, p)) await this.newPage(from, { openedBy: 'user' });
    guard();
    // Change adapter event routing and ownership in one synchronous turn.
    this.browser.movePersonalTab(from, to, p);
    if (from.active === p.id) from.active = this.nextLive(from, p)?.id || '';
    from.pages.delete(p.id);
    this.thumbnails.delete(p.id);
    p.spaceId = to.id;
    p.label = 'p' + ++to.serial;
    p.opener = null;
    to.pages.set(p.id, p);
    to.active = p.id;
    this.change(from, 'page.movedAway');
    this.change(to, 'page.received');
    return p;
  }
  async dropPage(s, p, { human = false, allowLast = false } = {}) {
    if (!human) check(p.openedBy === 'agent' || p.openedBy === 'popup', 'USER_PAGE_PROTECTED');
    if (!s.pages.has(p.id)) return false;
    if (s.active === p.id) s.active = this.nextLive(s, p)?.id || '';
    this.thumbnails.delete(p.id);
    s.pages.delete(p.id);
    await this.browser.closeTab(s, p);
    if (!s.active && !allowLast) {
      if (s.personal) await this.newPage(s, { openedBy: 'user', activate: true });
      else if (!terminal.has(s.state)) this.cancel(s, 'LAST_PAGE_CLOSED');
    }
    this.change(s, 'page.closed');
    return true;
  }
  async removeSpace(s) {
    if (this.spaces.size === 1) throw fault('LAST_SPACE');
    if (!s.personal && !terminal.has(s.state)) this.cancel(s, 'REMOVED');
    for (const p of [...s.pages.values()]) await this.dropPage(s, p, { allowLast: true, human: true });
    this.spaces.delete(s.id);
    if (this.active === s.id) this.active = this.spaces.keys().next().value;
    await this.browser.disposeProfile(s);
    this.emit('change');
  }
  async finish(s, keep = []) {
    if (s.state === 'finished') return s.result;
    check(s.state === 'running', 'CONTROL_LOST');
    check(Array.isArray(keep), 'BAD_KEEP');
    const ids = keep.map((k) => this.getPage(s, k).id);
    this.revoke(s, 'finished', '');
    s.result = { spaceId: s.id, kept: [], closed: [] };
    for (const p of [...s.pages.values()]) {
      if (!['agent', 'popup'].includes(p.openedBy) || p.pinned || ids.includes(p.id)) {
        if (this.canSee(s, p)) s.result.kept.push(p.label);
        p.openedBy = 'user';
        this.pageGrants.delete(p);
      } else {
        await this.dropPage(s, p, { allowLast: true });
        s.result.closed.push(p.label);
      }
    }
    this.change(s, 'space.finished');
    return s.result;
  }
  revoke(s, state, reason) {
    check(!s.personal && !terminal.has(s.state), 'NOT_ACTIVE');
    s.controller.abort();
    s.controller = new AbortController();
    s.epoch++;
    s.state = state;
    s.reason = shortText(reason, 80);
    this.approvals.delete(s.id);
    s.approval = null;
    for (const p of s.pages.values()) {
      this.thumbnails.delete(p.id);
      this.browser.pause(s, p, reason || state);
      p.events.emit('control', { state, epoch: s.epoch });
    }
    this.globalEvents.emit('state', { spaceId: s.id, state });
    this.change(s, 'control.' + state, reason || 'OK');
  }
  manual(s) {
    if (s.state !== 'manual') this.revoke(s, 'manual', 'USER_IN_CONTROL');
  }
  waitHuman(s, reason, page, { explicit = false } = {}) {
    if (this.explicitHandoff && !explicit && reason !== 'REQUESTED_BY_AGENT') return;
    if (!['running', 'review'].includes(s.state)) return;
    if (page) s.active = page.id;
    this.revoke(s, 'waiting', reason);
  }
  cancel(s, reason = 'CANCELLED') {
    if (!terminal.has(s.state)) this.revoke(s, 'cancelled', reason);
  }
  async resume(s) {
    check(s.state === 'manual' || s.state === 'waiting', 'NO_HANDOFF');
    check(s.until > Date.now(), 'LEASE_EXPIRED');
    const epoch = s.epoch;
    for (const p of s.pages.values()) {
      if (!this.canSee(s, p)) continue;
      if (p.url) web(p.url, s.origins);
      else continue;
      check(!p.error && !p.loading && p.loaded, 'PAGE_NOT_LOADED');
      const now = await this.browser.resume(s, p);
      check(!now.protected, 'HUMAN_REQUIRED');
      if (!this.explicitHandoff) check(!now.sensitive, 'HUMAN_REQUIRED');
      if (!this.explicitHandoff) check(!now.opaque, 'UNOBSERVABLE');
      check(!s.identity || now.identity === s.identity, 'IDENTITY_MISMATCH');
    }
    check(s.epoch === epoch, 'CONTROL_LOST');
    if (s.pages.size && !this.canSee(s, s.pages.get(s.active))) {
      const visible = [...s.pages.values()].find((p) => this.canSee(s, p));
      check(visible, 'NO_SHARED_PAGE');
      s.active = visible.id;
    }
    this.revoke(s, 'running', '');
    return taskView(s);
  }
  checkControl(s, epoch, scope = 'read') {
    if (s.until <= Date.now()) {
      if (!terminal.has(s.state)) this.cancel(s, 'LEASE_EXPIRED');
      throw fault('LEASE_EXPIRED');
    }
    check(!s.personal && s.state === 'running' && s.epoch === epoch, 'CONTROL_LOST');
    check(s.scopes.includes(scope), 'CAPABILITY_DENIED');
  }
  request(agent, req) {
    const name = shortText(req.name, 72);
    check(name, 'NAME_REQUIRED');
    const ticket = id('rq_');
    const persistentName = taskProfileName(req.taskProfile);
    const maxTtl = persistentName ? 28800000 : 3600000;
    const requested = {
      name,
      profile: req.profile || 'default',
      taskProfile: persistentName,
      allowed: origins(req.allowed),
      resources: resourceOrigins(req.resources),
      adapters: adapterIds(req.adapters),
      capabilities: scopes(req.capabilities || ['read']),
      ttl: budget(req.ttl, 1800000, maxTtl),
      identity: shortText(req.identity, 120),
    };
    check(this.profile(requested.profile), 'PROFILE_NOT_FOUND');
    if (req.url) web(req.url, requested.allowed);
    check(this.pending.size < 24, 'TOO_MANY_REQUESTS');
    requested.proxy = proxyAddress(req.proxy, { allowPrivate: this.allowPrivateProxy });
    if (req.claim) {
      const s = this.getSpace(req.claim);
      check(!s.personal && !terminal.has(s.state), 'NOT_CLAIMABLE');
      check(requested.profile === s.profile, 'PROFILE_MISMATCH');
      check(req.taskProfile === undefined || requested.taskProfile === (s.taskProfile || ''), 'PROFILE_MISMATCH');
      check(req.proxy === undefined || requested.proxy === s.proxy, 'PROXY_LOCKED');
      requested.taskProfile = s.taskProfile || '';
      requested.proxy = s.proxy;
    } else if (persistentName) {
      check(
        ![...this.spaces.values()].some(
          (s) => !s.personal && !terminal.has(s.state) && s.taskProfile === persistentName
        ),
        'PROFILE_IN_USE'
      );
    }
    this.pending.set(ticket, {
      ticket,
      agent,
      ...requested,
      claim: req.claim || '',
      url: req.url || '',
      created: Date.now(),
    });
    this.emit('change');
    return { ticket };
  }
  async decide(ticket, approve) {
    const r = this.pending.get(ticket);
    check(r && !r.done && !r.deciding, 'TICKET_EXPIRED');
    r.deciding = true;
    if (!approve || Date.now() - r.created > 120000) {
      r.done = true;
      r.rejected = true;
      this.emit('change');
      return;
    }
    try {
      let s;
      if (r.claim) {
        s = this.getSpace(r.claim);
        check(!s.personal && !terminal.has(s.state), 'NOT_CLAIMABLE');
        for (const p of s.pages.values()) if (p.url && ['agent', 'popup'].includes(p.openedBy)) web(p.url, r.allowed);
        for (const p of s.pages.values()) {
          this.pageGrants.delete(p);
          p.events.history.length = 0;
        }
        this.revoke(s, 'manual', 'OWNER_CHANGED');
        s.owner = r.agent;
        s.token = id('t_');
        s.origins = r.allowed;
        s.resourceOrigins = r.resources || [];
        s.adapters = r.adapters || [];
        s.scopes = r.capabilities;
        s.identity = r.identity;
        s.until = Date.now() + r.ttl;
        try {
          await this.resume(s);
        } catch (e) {
          if (
            ![
              'HUMAN_REQUIRED',
              'IDENTITY_MISMATCH',
              'UNOBSERVABLE',
              'PAGE_NOT_LOADED',
              'NO_SHARED_PAGE',
              'DIALOG_OPEN',
            ].includes(e.code)
          )
            throw e;
          // A grant is valid but remains suspended. The user must resolve the page
          // before the new owner receives a usable control epoch.
          if (this.explicitHandoff) {
            this.cancel(s, e.code);
            throw e;
          }
          this.revoke(s, 'waiting', e.code);
        }
      } else {
        s = this.addSpace({ ...r, personal: false, owner: r.agent });
        try {
          await this.newPage(s, { url: r.url });
        } catch (e) {
          this.cancel(s, 'OPEN_FAILED');
          throw e;
        }
      }
      r.grant = { ...taskView(s), token: s.token };
      r.done = true;
    } catch (e) {
      r.done = true;
      r.rejected = true;
      throw e;
    } finally {
      this.emit('change');
    }
  }
  ticket(agent, ticket) {
    const r = this.pending.get(ticket);
    check(r?.agent === agent && Date.now() - r.created <= 130000, 'TICKET_EXPIRED');
    if (r.rejected) throw fault('APPROVAL_DENIED');
    if (!r.done) return { pending: true };
    this.pending.delete(ticket);
    return r.grant;
  }
  verify(agent, q) {
    const s = this.getSpace(q.spaceId);
    check(s.owner === agent && equal(s.token, q.token), 'ACCESS_DENIED');
    return s;
  }
  approveAction(s, approve) {
    check(s.state === 'review' && s.approval, 'NO_REVIEW');
    const info = s.approval;
    if (!approve) {
      this.revoke(s, 'waiting', 'ACTION_DECLINED');
      return;
    }
    check(info.until > Date.now(), 'ACTION_EXPIRED');
    this.revoke(s, 'running', '');
    this.approvals.set(s.id, { ...info, epoch: s.epoch });
  }
  askAction(s, p, op, meta, hash) {
    const prior = this.approvals.get(s.id);
    if (
      prior &&
      prior.hash === hash &&
      prior.page === p.id &&
      prior.doc === p.doc &&
      prior.epoch === s.epoch &&
      prior.until > Date.now()
    ) {
      this.approvals.delete(s.id);
      return { origin: prior.origin, epoch: s.epoch, doc: p.doc, plan: meta.submission, until: Date.now() + 1500 };
    }
    this.revoke(s, 'review', 'CONFIRM_ACTION');
    s.approval = {
      op,
      page: p.id,
      doc: p.doc,
      origin: origin(p.url),
      label: redact(meta.label, 100),
      hash,
      until: Date.now() + 60000,
      submission: meta.submission
        ? { endpoint: meta.submission.display, preview: meta.submission.preview, count: meta.submission.count }
        : null,
    };
    this.emit('change');
    throw fault('APPROVAL_REQUIRED');
  }
  async call(agent, q) {
    check(q && typeof q === 'object' && typeof q.op === 'string', 'BAD_REQUEST');
    switch (q.op) {
      case 'hello':
        return {
          version: 1,
          capabilities: [
            'space',
            'snapshot',
            'namedExtractors',
            'handoff',
            'fileGrants',
            this.explicitHandoff ? 'explicitHandoff' : 'confirmedActions',
          ],
          unavailable: ['rawCDP', 'arbitraryJS', 'credentialExport'],
        };
      case 'profiles':
        return this.store.profileList
          .filter((p) => this.clients.get(agent)?.profiles?.includes(p.id))
          .map(({ id, name }) => ({ id, name }));
      case 'listTaskSpaces':
        return [...this.spaces.values()].filter((s) => !s.personal && s.owner === agent).map(taskView);
      case 'createTaskSpace':
      case 'taskSpace':
        return this.request(agent, q);
      case 'claimTaskSpace':
      case 'takeOverTaskSpace':
        check(q.spaceId, 'SPACE_REQUIRED');
        return this.request(agent, { ...q, claim: q.spaceId });
      case 'ticket':
        return this.ticket(agent, q.ticket);
    }
    const s = this.verify(agent, q);
    if (q.op === 'cancel') {
      this.cancel(s);
      return taskView(s);
    }
    if (q.op === 'useTaskSpace' || q.op === 'status') return taskView(s);
    if (q.op === 'waitForControl') {
      const end = Date.now() + budget(q.timeout, 30000, 120000);
      while (s.state !== 'running') {
        check(!terminal.has(s.state), 'TASK_ENDED');
        check(Date.now() < end, 'TIMEOUT');
        await sleep(50);
        this.verify(agent, q);
      }
      this.checkControl(s, s.epoch);
      return taskView(s);
    }
    if (s.state === 'finished' && q.op === 'finish') return s.result;
    const epoch = q.epoch;
    this.checkControl(s, epoch);
    if (q.op === 'handOff') {
      this.waitHuman(s, 'REQUESTED_BY_AGENT');
      return taskView(s);
    }
    if (q.op === 'finish') {
      check(Array.isArray(q.keep || []), 'BAD_KEEP');
      for (const key of q.keep || []) check(this.canSee(s, this.getPage(s, key)), 'PAGE_NOT_FOUND');
      return this.finish(s, q.keep || []);
    }
    if (q.op === 'cdp') throw fault('RAW_PROTOCOL_DISABLED');
    if (q.op === 'pages' || q.op === 'tabs')
      return [...s.pages.values()].filter((p) => this.canSee(s, p)).map(pageView);
    if (q.op === 'release') {
      const page = this.getPage(s, q.page);
      check(this.canSee(s, page), 'PAGE_NOT_FOUND');
      check(page.openedBy === 'user', 'USER_PAGE_PROTECTED');
      this.pageGrants.delete(page);
      this.thumbnails.delete(page.id);
      this.change(s, 'page.released');
      return { released: page.label };
    }
    if (q.op === 'newPage') {
      this.checkControl(s, epoch, 'navigate');
      const opened = await this.newPage(s, { url: q.url });
      const visible = [...s.pages.values()].filter((p) => this.canSee(s, p)).length;
      const policy = visible >= 5 ? 'REUSE_OPEN_PAGES' : undefined;
      if (policy) opened.events.emit('page.advice', { code: policy, count: visible });
      return { ...pageView(opened), advice: policy };
    }
    const p = this.getPage(s, q.page);
    check(this.canSee(s, p), 'PAGE_NOT_FOUND');
    if (p.openedBy === 'user') {
      check(q.op !== 'close', 'USER_PAGE_PROTECTED');
      check(
        sharedReads.has(q.op) &&
          (q.op !== 'evaluate' || ['links', 'tables', 'text', 'ready'].includes(q.args?.extractor)),
        'USER_PAGE_READ_ONLY'
      );
    }
    if (q.op === 'page' || q.op === 'userPage') {
      if (q.op === 'userPage') check(p.openedBy === 'user', 'USER_PAGE_REQUIRED');
      return pageView(p);
    }
    check(commands.has(q.op), 'UNSUPPORTED_OPERATION');
    this.checkControl(s, epoch, controlFor(q.op));
    const args = q.args || {};
    check(typeof args === 'object' && JSON.stringify(args).length <= 131072, 'INVALID_ARGS');
    const op = q.op;
    const signal = s.controller.signal;
    const doc = p.doc;
    const guard = () => {
      this.checkControl(s, epoch, controlFor(op));
      check(s.pages.get(p.id) === p, 'PAGE_CLOSED');
      check(this.canSee(s, p), 'PAGE_NOT_FOUND');
      check(!signal.aborted, 'CONTROL_LOST');
      if (p.url) web(p.url, s.origins);
    };
    if (waits.has(op)) return this.wait(s, p, op, args, guard, signal);
    const mutation = !lowRisk.has(op);
    const actionHash = digest([s.id, p.id, op, args]);
    const key = mutation ? digest([agent, s.id, q.requestId]) : '';
    if (mutation) check(typeof q.requestId === 'string' && /^[\w-]{12,100}$/.test(q.requestId), 'REQUEST_ID_REQUIRED');
    // A synchronous alert blocks the page action that triggered it. Only an
    // answer to that particular informational prompt may unblock its lane.
    const answering = op === 'acceptDialog' || op === 'dismissDialog';
    const prompt = answering ? p.dialog : null;
    const samePrompt = () => {
      if (!answering) return;
      check(prompt && p.dialog === prompt && p.doc === doc, 'NO_DIALOG');
      if (op === 'acceptDialog' || !this.explicitHandoff) check(prompt.type === 'alert', 'HUMAN_REQUIRED');
    };
    return this.queues.schedule(answering ? 'prompt:' + p.id : p.id, async () => {
      guard();
      if (mutation) {
        const old = this.store.receipt(key);
        if (old) {
          check(old.h === actionHash, 'REQUEST_ID_CONFLICT');
          if (old.status === 'OK' && this.cache.has(key)) return this.cache.get(key);
          throw fault(
            old.status === 'PENDING' ? 'OUTCOME_UNKNOWN' : old.status === 'OK' ? 'ALREADY_APPLIED' : old.status
          );
        }
      }
      if (mutation) check(!this.store.uncertain(actionHash), 'OUTCOME_UNKNOWN');
      samePrompt();
      check(p.doc === doc || ['url', 'title', 'info', 'events', 'snapshot'].includes(op), 'STALE_DOCUMENT');
      if (p.error && !['info', 'events', 'url', 'title', 'goto', 'reload', 'close'].includes(op))
        throw fault('PAGE_NOT_LOADED');
      if (op === 'events') return p.events.history.filter((e) => e.seq > (args.after || 0));
      if (op === 'info') return { ...pageView(p), url: cleanUrl(p.url), title: redact(p.title), loaded: p.loaded };
      if (op === 'url') return cleanUrl(p.url);
      if (op === 'title') return redact(p.title);
      if (['snapshot', 'evaluate', 'fetch'].includes(op))
        return this.readObservation(s, p, op, args, guard, signal, actionHash);
      if (op === 'goto') web(args.url, s.origins);
      if (op === 'goto') budget(args.timeout, 30000);
      if (op === 'close') check(p.openedBy !== 'user', 'USER_PAGE_PROTECTED');
      if (op === 'adapter.capabilities') {
        const result = await this.browser.execute(s, p, op, args, guard, signal, null);
        guard();
        this.change(s, op, 'OK', actionHash, false);
        return result;
      }
      const skipInspect = op === 'adapter.execute';
      const meta = !skipInspect && p.url && !p.error ? await this.browser.inspect(s, p, { ...args, op }) : {};
      guard();
      if (s.identity && p.url && !p.error && s.identity !== meta.identity) {
        this.waitHuman(s, 'IDENTITY_MISMATCH', p);
        throw fault('IDENTITY_MISMATCH');
      }
      const policy = this.explicitHandoff ? 'allow' : policyFor(meta, op);
      if (policy === 'approval' && meta.needsHumanWrite) {
        this.waitHuman(s, 'WRITE_NEEDS_USER', p);
        throw fault('WRITE_NEEDS_USER');
      }
      if (policy === 'manual') {
        this.waitHuman(s, 'HUMAN_REQUIRED', p);
        throw fault('HUMAN_REQUIRED');
      }
      const approval =
        policy === 'approval'
          ? this.askAction(
              s,
              p,
              op,
              meta,
              digest([actionHash, meta.formHash || '', meta.label || '', p.doc, meta.submission?.hash || ''])
            )
          : null;
      guard();
      samePrompt();
      if (mutation) this.store.mark(key, actionHash, 'PENDING');
      const eventSeqBefore = p.events.seq;
      const dialogBefore = p.dialog;
      try {
        let result;
        if (op === 'close') result = await this.dropPage(s, p);
        else if (op === 'goto')
          result = await this.browser.navigate(s, p, args.url, { timeout: budget(args.timeout, 30000) });
        else if (op === 'screenshot') result = await this.browser.screenshot(s, p, args, guard);
        else if (op === 'pdf') result = await this.browser.exportPdf(s, p, args, guard);
        else result = await this.browser.execute(s, p, op, args, guard, signal, approval);
        if (op !== 'close') guard();
        if (op === 'adapter.execute' && result?.ok === false && result?.blocked === true && args.autoHandoff === true) {
          this.waitHuman(s, result.code || 'REQUESTED_BY_AGENT', p, { explicit: true });
        }
        if (mutation && result && typeof result === 'object' && !Array.isArray(result)) {
          const popups = p.events.history
            .filter((e) => e.seq > eventSeqBefore && e.type === 'popup')
            .map(({ label, targetId }) => ({ label, targetId }));
          const dialog = p.dialog && p.dialog !== dialogBefore ? p.dialog : null;
          if (popups.length || dialog) {
            result = {
              ...result,
              ...(popups.length ? { popups } : {}),
              ...(dialog ? { dialog } : {}),
            };
          }
        }
        if (mutation) {
          this.store.completeAction(key, actionHash, s.id, op, 'OK');
          this.cache.set(key, result);
          if (this.cache.size > 512) this.cache.delete(this.cache.keys().next().value);
        }
        this.change(s, op, 'OK', actionHash, mutation);
        return result;
      } catch (e) {
        let code = safeError(e).code;
        const navigation = ['goto', 'reload', 'back', 'forward'].includes(op);
        if (navigation && s.state === 'waiting' && s.reason) code = s.reason;
        if (mutation) {
          const definite = [
            'LOAD_FAILED',
            'LOAD_TIMEOUT',
            'NO_HISTORY',
            'PAGE_CLOSED',
            'FILE_DENIED',
            'CAPABILITY_DENIED',
            'STALE_REFERENCE',
            'STALE_ACTION',
            'NO_MATCH',
            'AMBIGUOUS',
            'OCCLUDED',
            'UNSAFE_TARGET',
            'INVALID_NAME',
            'BAD_ARGUMENT',
            'NOT_VISIBLE',
            'DISABLED',
            'NOT_SELECTABLE',
            'UNSUPPORTED_OPERATION',
            'FILE_COUNT',
            'FILE_CHANGED',
            'DOWNLOAD_NOT_READY',
            'UNSAFE_KEY',
            'UNSAFE_URL',
            'ORIGIN_DENIED',
            'UNOBSERVABLE',
            'NO_DIALOG',
            'NO_CHOOSER',
            'ADAPTER_NOT_CONFIGURED',
            'ADAPTER_NOT_APPROVED',
            'BAD_ADAPTER',
            'BAD_ADAPTER_CONFIG',
            'ACTION_NOT_SUPPORTED',
          ];
          if (!navigation && !definite.includes(code)) {
            code = 'OUTCOME_UNKNOWN';
            this.waitHuman(s, code, p);
          }
          this.store.completeAction(key, actionHash, s.id, op, code);
        }
        this.change(s, op, code, actionHash, mutation);
        throw fault(code);
      }
    });
  }
  // The desktop and alternate ports implement only the named, local
  // document reads below. No network fetch, page script, dialog, navigation,
  // write, input or artifact may enter this recovery path. Revalidate before
  // and after every individual observation, while retaining the same FIFO lane.
  async readObservation(s, p, op, args, guard, signal, actionHash) {
    const doc = p.doc;
    const url = p.url;
    const validate = () => {
      guard();
      check(p.doc === doc && p.url === url, 'STALE_DOCUMENT');
      check(!p.error, 'PAGE_NOT_LOADED');
    };
    const retryable =
      op === 'snapshot' ||
      (op === 'evaluate' && ['links', 'tables', 'text', 'ready', 'count', 'selection'].includes(args.extractor)) ||
      (op === 'fetch' && ['links', 'tables', 'text'].includes(args.extractor));
    // A frame index alone is not a durable identity across a child-frame
    // navigation. An explicit subframe never gets a speculative second lookup.
    const pinnedToMain = args.frame === undefined || args.frame === 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        validate();
        const meta = url ? await this.browser.inspect(s, p, { ...args, op }) : {};
        validate();
        if (s.identity && url && s.identity !== meta.identity) throw fault('IDENTITY_MISMATCH');
        if (!this.explicitHandoff && policyFor(meta, op) === 'manual') throw fault('HUMAN_REQUIRED');
        const result =
          op === 'snapshot'
            ? await this.browser.snapshot(s, p, args, validate)
            : await this.browser.execute(s, p, op, args, validate, signal, null);
        validate();
        this.change(s, op, 'OK', actionHash);
        return result;
      } catch (e) {
        let code = safeError(e).code;
        try {
          validate();
        } catch (invalid) {
          code = safeError(invalid).code;
        }
        if (retryable && pinnedToMain && code === 'UNOBSERVABLE' && e.observationTimedOut === true && attempt === 0) {
          p.events.emit('observation.retry', { reason: 'READ_TIMEOUT', read: op });
          continue;
        }
        if (code === 'HUMAN_REQUIRED' || code === 'IDENTITY_MISMATCH') this.waitHuman(s, code, p);
        this.change(s, op, code, actionHash);
        throw fault(code);
      }
    }
  }
  async wait(s, p, op, args, guard, signal) {
    guard();
    const timeout = budget(args.timeout);
    const end = Date.now() + timeout;
    const desired = args.state ?? 'load';
    let readiness;
    if (op === 'waitForLoadState')
      check(['load', 'domcontentloaded', 'networkidle'].includes(desired), 'UNSUPPORTED_LOAD_STATE');
    if (op === 'waitForTimeout') {
      await sleep(budget(args.ms, 0), signal);
      guard();
      return true;
    }
    if (op === 'waitForEvent' || op === 'waitForFileChooser') {
      const e = await p.events.wait(
        op === 'waitForEvent' ? args.type : 'filechooser',
        { timeout, after: args.after },
        signal
      );
      guard();
      return e;
    }
    for (;;) {
      guard();
      if (op === 'waitForURL') {
        const expected = web(args.url, s.origins);
        const matchMode = args.match === 'prefix' ? 'prefix' : 'exact';
        check(!args.match || ['exact', 'prefix'].includes(args.match), 'BAD_ARGUMENT');
        if (
          p.url &&
          origin(p.url) === expected.origin &&
          (matchMode === 'prefix'
            ? cleanUrl(p.url).startsWith(cleanUrl(expected.href))
            : cleanUrl(p.url) === cleanUrl(expected.href))
        ) {
          return cleanUrl(p.url);
        }
      }
      if (op === 'waitForLoadState' && p.error) throw fault('PAGE_NOT_LOADED');
      if (op === 'waitForLoadState') {
        if (desired === 'load' && p.loaded && !p.loading) return true;
        if (desired !== 'load') {
          readiness = await this.browser.execute(s, p, 'readiness', { state: desired }, guard, signal);
          guard();
          if (readiness.ready) return true;
        }
      }
      if (['waitForSelector', 'waitForFunction'].includes(op) && p.url) {
        const meta = await this.browser.inspect(s, p, { op: 'verify' });
        guard();
        if (meta.protected) {
          this.waitHuman(s, 'HUMAN_REQUIRED', p);
          throw fault('HUMAN_REQUIRED');
        }
        if (this.explicitHandoff) {
          if (s.identity) check(meta.identity === s.identity, 'IDENTITY_MISMATCH');
        } else if (meta.sensitive || (s.identity && meta.identity !== s.identity)) {
          this.waitHuman(s, 'HUMAN_REQUIRED', p);
          throw fault('HUMAN_REQUIRED');
        }
        try {
          const r = await this.browser.execute(s, p, op, args, guard, signal);
          if (r) {
            guard();
            return r;
          }
        } catch (e) {
          if (e.code !== 'NO_MATCH') throw e;
        }
      }
      if (Date.now() >= end) {
        if (op === 'waitForLoadState' && desired === 'networkidle')
          p.events.emit('network.timeout', { pending: readiness?.pending || 0, kinds: readiness?.kinds || {} });
        throw fault('TIMEOUT');
      }
      await sleep(Math.min(60, end - Date.now()), signal);
    }
  }
  sweep(visible = []) {
    const selected = new Set(visible);
    for (const [t, r] of this.pending) if (Date.now() - r.created > 130000) this.pending.delete(t);
    for (const s of this.spaces.values()) {
      if (!s.personal && !terminal.has(s.state) && s.until <= Date.now()) this.cancel(s, 'LEASE_EXPIRED');
      if (s.state === 'review' && s.approval?.until < Date.now()) this.waitHuman(s, 'APPROVAL_EXPIRED');
      if (
        terminal.has(s.state) &&
        !s.pinned &&
        !selected.has(s.id) &&
        s.id !== this.active &&
        s.pages.size === 0 &&
        Date.now() - s.updated > this.store.prefs.idleMinutes * 60000
      )
        this.spaces.delete(s.id);
    }
  }
  shutdown() {
    clearTimeout(this.saveTimer);
    this.save();
    for (const s of this.spaces.values()) s.controller.abort();
  }
}
module.exports = { Broker, taskView, pageView, states, terminal, commands };
