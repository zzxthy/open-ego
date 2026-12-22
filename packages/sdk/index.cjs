'use strict';

const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { sign, isValidEndpoint } = require('../broker/pipe.cjs');
const { id, check, fault, budget, sleep } = require('../policy/index.cjs');

const SDK_VERSION = 1;
const SERVER_NAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;

function validateServerName(name) {
  check(typeof name === 'string' && SERVER_NAME_RE.test(name), 'BAD_SERVER_NAME');
  return name;
}

function defaultFolder(env = process.env, platform = process.platform, serverName = '') {
  const base =
    env.OPEN_EGO_HOME && env.OPEN_EGO_HOME.trim()
      ? path.resolve(env.OPEN_EGO_HOME.trim())
      : platform === 'win32'
        ? path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'OpenEgoCamoucat')
        : platform === 'darwin'
          ? path.join(os.homedir(), 'Library', 'Application Support', 'OpenEgoCamoucat')
          : path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'OpenEgoCamoucat');
  if (serverName) {
    return path.join(base, 'instances', validateServerName(serverName), 'ipc');
  }
  return path.join(base, 'ipc');
}

async function send(endpoint, row) {
  check(isValidEndpoint(endpoint), 'BAD_ENDPOINT');
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    let data = '';
    let bytes = 0;
    let complete = false;
    socket.setEncoding('utf8');
    socket.setTimeout(row.body?.request?.op === 'status' ? 2000 : 135000, () =>
      socket.destroy(fault('TRANSPORT_TIMEOUT'))
    );
    socket.on('connect', () => socket.write(JSON.stringify(row) + '\n'));
    socket.on('error', (e) => reject(fault(e.code || 'CONNECTION_FAILED')));
    // The server sends one newline-framed response per connection. On Windows
    // EOF can arrive tens of milliseconds after the last byte of that response.
    socket.on('data', (part) => {
      if (complete) return;
      bytes += Buffer.byteLength(part);
      if (bytes > 4 * 1024 * 1024) {
        socket.destroy(fault('RESPONSE_LIMIT'));
        return;
      }
      data += part;
      if (!part.includes('\n')) return;
      complete = true;
      try {
        const response = JSON.parse(data);
        if (response.ok === true) resolve(response.result);
        else reject(fault((response.ok === false && response.code) || 'OUTCOME_UNKNOWN'));
      } catch {
        reject(fault('OUTCOME_UNKNOWN'));
      } finally {
        socket.destroy();
      }
    });
    socket.on('close', () => {
      if (!complete) reject(fault('OUTCOME_UNKNOWN'));
    });
  });
}

function discover(folder = defaultFolder()) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(folder, 'active.json'), 'utf8'));
    check(config.version === SDK_VERSION, 'VERSION_MISMATCH');
    check(isValidEndpoint(config.endpoint), 'APP_NOT_RUNNING');
    return config.endpoint;
  } catch (e) {
    throw fault(e.code === 'VERSION_MISMATCH' ? e.code : 'APP_NOT_RUNNING');
  }
}

async function connect(options = {}) {
  const folder = options.folder || defaultFolder();
  const endpoint = discover(folder);
  let credentials = options.credentials;
  if (options.code) credentials = await send(endpoint, { pair: options.code, label: options.label || 'Node SDK' });
  check(credentials?.endpoint === endpoint && credentials.expires > Date.now(), 'NOT_PAIRED');
  const rpc = async (request) => {
    const body = { timestamp: Date.now(), nonce: id(), request };
    return send(endpoint, { client: credentials.client, auth: sign(credentials.secret, body), body });
  };
  const api = new Client(rpc);
  Object.defineProperty(api, 'credentials', { value: credentials });
  const hello = await api.hello();
  check(hello.version === SDK_VERSION, 'VERSION_MISMATCH');
  return api;
}

class Client {
  constructor(rpc) {
    this.rpc = rpc;
  }

  hello() {
    return this.rpc({ op: 'hello' });
  }

  profiles() {
    return this.rpc({ op: 'profiles' });
  }

  listTaskSpaces() {
    return this.rpc({ op: 'listTaskSpaces' });
  }

  async request(op, options = {}) {
    const { ticket } = await this.rpc({ ...options, op });
    const end = Date.now() + budget(options.timeout, 120000, 120000);
    do {
      const status = await this.rpc({ op: 'ticket', ticket });
      if (!status.pending) return new TaskSpace(this, status);
      await sleep(250);
    } while (Date.now() < end);
    throw fault('TIMEOUT');
  }

  async page(handle, label = 'p1') {
    const task = await this.useTaskSpace(handle);
    return task.page(await task.send('page', { page: label }));
  }

  createTaskSpace(options) {
    return this.request('createTaskSpace', options);
  }

  claimTaskSpace(options) {
    return this.request('claimTaskSpace', options);
  }

  takeOverTaskSpace(options) {
    process.emitWarning('takeOverTaskSpace is deprecated; use claimTaskSpace explicitly', {
      code: 'OE_LEGACY_CLAIM',
    });
    return this.claimTaskSpace(options);
  }

  async useTaskSpace(handle) {
    check(typeof handle?.spaceId === 'string' && typeof handle.token === 'string', 'BAD_HANDLE');
    const { spaceId, token } = handle;
    return new TaskSpace(this, { ...(await this.rpc({ op: 'useTaskSpace', spaceId, token })), token });
  }

  taskSpace(value) {
    process.emitWarning('taskSpace is deprecated; use createTaskSpace or useTaskSpace explicitly', {
      code: 'OE_LEGACY',
    });
    return value?.token ? this.useTaskSpace(value) : this.createTaskSpace(value);
  }
}

class TaskSpace {
  constructor(client, grant) {
    this.client = client;
    this.spaceId = grant.spaceId;
    this.name = grant.name;
    this.ownership = grant.ownership;
    Object.defineProperty(this, 'token', { value: grant.token });
  }

  handle() {
    return { spaceId: this.spaceId, token: this.token };
  }

  send(op, data = {}) {
    return this.client.rpc({
      ...data,
      op,
      spaceId: this.spaceId,
      token: this.token,
      epoch: this.ownership.epoch,
      requestId: data.requestId || crypto.randomUUID(),
    });
  }

  page(label = 'p1') {
    return new Page(this, typeof label === 'object' ? label : { label });
  }

  async userPage(label) {
    return this.page(await this.send('userPage', { page: label }));
  }

  release(page) {
    return this.send('release', { page: typeof page === 'string' ? page : page?.label });
  }

  async pages() {
    return (await this.send('pages')).map((p) => this.page(p));
  }

  tabs() {
    return this.pages();
  }

  async newPage(url = '') {
    return this.page(await this.send('newPage', { url }));
  }

  async waitForControl(options = {}) {
    const data = await this.send('waitForControl', options);
    if (data?.ownership) this.ownership = data.ownership;
    return data;
  }

  async handOff() {
    const data = await this.send('handOff');
    if (data?.ownership) this.ownership = data.ownership;
    return data;
  }

  async status() {
    const data = await this.send('status');
    if (data?.ownership) this.ownership = data.ownership;
    return data;
  }

  async roundStatus(ms = 1800) {
    let timer;
    try {
      const reply = await Promise.race([
        this.status(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(fault('STATUS_TIMEOUT')), Math.max(1, Math.min(2000, ms)));
        }),
      ]);
      check(reply.spaceId === this.spaceId, 'WRONG_TASK');
      const labels = {
        running: 'running',
        waiting: 'needs-human',
        manual: 'needs-human',
        review: 'needs-human',
        finished: 'finished',
        cancelled: 'cancelled',
        failed: 'failed',
        archived: 'archived',
      };
      check(Object.hasOwn(labels, reply.state), 'UNKNOWN_STATE');
      return { spaceId: this.spaceId, state: reply.state, label: labels[reply.state] };
    } catch {
      return { spaceId: this.spaceId, state: 'unknown', label: 'unknown' };
    } finally {
      clearTimeout(timer);
    }
  }

  async round(fn, onStatus) {
    check(typeof fn === 'function' && typeof onStatus === 'function', 'BAD_ARGUMENT');
    try {
      return await fn(this);
    } finally {
      const line = await this.roundStatus();
      try {
        await onStatus(line);
      } catch {}
    }
  }

  cancel() {
    return this.send('cancel');
  }

  finish(options = {}) {
    return this.send('finish', { keep: (options.keep || []).map((x) => x.label || x) });
  }

  cdp() {
    throw fault('RAW_PROTOCOL_DISABLED');
  }

  async batch(steps) {
    check(Array.isArray(steps) && steps.length >= 1 && steps.length <= 40, 'BATCH_SIZE');
    const out = [];
    for (const { page = 'p1', op, args } of steps) out.push(await this.page(page).invoke(op, args));
    return out;
  }
}

class Page {
  constructor(task, meta) {
    this.task = task;
    this.spaceId = task.spaceId;
    this.label = meta.label;
    this.openedBy = meta.openedBy;
    this.targetId = meta.targetId;
    this.advice = meta.advice;
    const invoke = (op, args) => this.invoke(op, args);
    let point = { x: 1, y: 1 };
    this.mouse = {
      click: (x, y, options = {}) => invoke('mouse.click', { ...options, point: (point = { x, y }) }),
      move: (x, y, options = {}) => invoke('mouse.move', { ...options, point: (point = { x, y }) }),
      down: () => invoke('mouse.down', { point }),
      up: () => invoke('mouse.up', { point }),
      wheel: (dx, dy, options = {}) => invoke('mouse.wheel', { ...options, dx, dy, point }),
    };
    this.keyboard = {};
    for (const op of ['down', 'up', 'press']) this.keyboard[op] = (key) => invoke('keyboard.' + op, { key });
    for (const op of ['type', 'insertText', 'paste'])
      this.keyboard[op] = (value) => invoke('keyboard.' + op, { value });
  }

  invoke(op, args, requestId) {
    return this.task.send(op, { page: this.label, args, requestId });
  }

  async info() {
    const data = await this.invoke('info');
    this.openedBy = data.openedBy;
    this.targetId = data.targetId;
    return data;
  }

  goto(url, options = {}) {
    return this.invoke('goto', { ...options, url });
  }

  waitForURL(url, options = {}) {
    return this.invoke('waitForURL', { ...options, url });
  }

  async waitForEvent(type, options = {}) {
    const row = await this.invoke('waitForEvent', { ...options, type });
    if (type === 'download') return new Download(this, row);
    if (type === 'popup') return this.task.page(row.label);
    if (type === 'filechooser') return new FileChooser(this, row);
    return row;
  }

  waitForTimeout(ms) {
    return this.invoke('waitForTimeout', { ms });
  }

  waitForFunction(condition, target, options = {}) {
    check(typeof condition === 'string', 'UNSUPPORTED_CONDITION');
    return this.invoke('waitForFunction', { ...options, condition, target });
  }

  waitForSelector(target, options = {}) {
    return this.invoke('waitForSelector', { ...options, target });
  }

  waitForLoadState(options = {}, limits = {}) {
    return this.invoke('waitForLoadState', typeof options === 'string' ? { ...limits, state: options } : options);
  }

  evaluate(extractor, options = {}) {
    check(typeof extractor === 'string', 'UNSUPPORTED_EXTRACTOR');
    return this.invoke('evaluate', { ...options, extractor });
  }

  fetch(extractor, options = {}) {
    check(typeof extractor === 'string', 'UNSUPPORTED_EXTRACTOR');
    return this.invoke('fetch', { ...options, extractor });
  }

  dragAndDrop(target, to, options = {}) {
    return this.invoke('dragAndDrop', { ...options, target, to });
  }

  fill(target, value, options = {}) {
    return this.invoke('fill', { ...options, target, value });
  }

  selectOption(target, value, options = {}) {
    return this.invoke('selectOption', { ...options, target, value });
  }

  press(target, key, options = {}) {
    return this.invoke('press', { ...options, target, key });
  }

  setInputFiles(target, tokensOrOptions, options = {}) {
    if (Array.isArray(tokensOrOptions)) {
      return this.invoke('setInputFiles', { ...options, target, tokens: tokensOrOptions });
    }
    return this.invoke('setInputFiles', { ...(tokensOrOptions || {}), target });
  }

  clearOriginData(options = {}) {
    return this.invoke('clearOriginData', options);
  }

  deleteCookie(name, options = {}) {
    return this.invoke('deleteCookie', { ...options, name });
  }

  setPermission(permission, setting, options = {}) {
    return this.invoke('setPermission', { ...options, permission, setting });
  }

  async waitForFileChooser(options = {}) {
    return new FileChooser(this, await this.invoke('waitForFileChooser', options));
  }

  adapterCapabilities(site) {
    return this.invoke('adapter.capabilities', site ? { site } : {});
  }

  runAdapter(site, action, input = {}, options = {}) {
    return this.invoke('adapter.execute', {
      ...(site ? { site } : {}),
      action,
      input,
      ...(options.autoHandoff ? { autoHandoff: true } : {}),
    });
  }

  cdp() {
    throw fault('RAW_PROTOCOL_DISABLED');
  }
}

for (const op of ['click', 'dblclick', 'hover', 'focus']) {
  Page.prototype[op] = function (target, options = {}) {
    return this.invoke(op, { ...options, target });
  };
}
for (const op of [
  'reload',
  'back',
  'forward',
  'snapshot',
  'screenshot',
  'pdf',
  'url',
  'title',
  'events',
  'acceptDialog',
  'dismissDialog',
  'close',
  'startRecording',
  'stopRecording',
]) {
  Page.prototype[op] = function (options = {}) {
    return this.invoke(op, options);
  };
}

class Download {
  constructor(page, row) {
    this.page = page;
    this.url = row.url;
    this.suggestedFilename = row.name;
    this.id = row.id;
  }

  saveAs() {
    return this.page.invoke('download.saveAs', { id: this.id });
  }

  path() {
    return this.page.invoke('download.path', { id: this.id });
  }

  failure() {
    return this.page.invoke('download.failure', { id: this.id });
  }

  cancel() {
    return this.page.invoke('download.cancel', { id: this.id });
  }

  delete() {
    return this.page.invoke('download.delete', { id: this.id });
  }
}

class FileChooser {
  constructor(page, row) {
    this.page = page;
    this.isMultiple = !!row.multiple;
    this.id = row.id;
  }

  setFiles(tokens) {
    const args = { chooser: this.id };
    if (tokens !== undefined) args.tokens = tokens;
    return this.page.invoke('fileChooser.setFiles', args);
  }
}

module.exports = {
  Client,
  TaskSpace,
  Page,
  FileChooser,
  Download,
  connect,
  discover,
  defaultFolder,
  validateServerName,
  SDK_VERSION,
};
