'use strict';

const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { id, equal, shortText, check, safeError, fault } = require('../policy/index.cjs');
const { restrictDirectoryAcl } = require('../storage/dpapi.cjs');

const MAX_REPLAY_ENTRIES = 10000;
const MAX_PAIR_FAILURES = 5;
const PAIR_LOCKOUT_MS = 30000;
const INITIAL_READ_TIMEOUT_MS = 5000;
const EXECUTION_TIMEOUT_MS = 130000;

function sign(key, body) {
  return crypto.createHmac('sha256', key).update(JSON.stringify(body)).digest('base64url');
}

function pipeAddress(name, folder = '', platform = process.platform) {
  if (platform === 'win32') {
    return String.raw({ raw: ['\\\\.\\pipe\\open-ego-'] }) + name;
  }
  const base = folder || '/tmp';
  return path.join(base, `open-ego-${name}.sock`);
}

function isValidEndpoint(endpoint, platform = process.platform) {
  if (typeof endpoint !== 'string') return false;
  if (platform === 'win32') {
    return /^\\\\\.\\pipe\\open-ego-[\w-]{16}$/.test(endpoint);
  }
  return /open-ego-[\w-]{16}\.sock$/.test(endpoint) && path.isAbsolute(endpoint);
}

function atomicWriteJson(file, payload) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  check(!fs.lstatSync(dir).isSymbolicLink(), 'LINK_DENIED');
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600, flag: 'wx' });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw e;
  }
}

class LocalPipe {
  constructor(broker, folder, options = {}) {
    this.broker = broker;
    this.folder = folder;
    this.platform = options.platform || process.platform;
    this.descriptor = path.join(folder, 'active.json');
    this.endpoint = pipeAddress(id(), folder, this.platform);
    this.sessions = new Map();
    this.pins = new Map();
    this.replays = new Map();
    this.sockets = new Set();
    this.pairFailures = 0;
    this.pairLockedUntil = 0;
  }

  issue(profile = 'default') {
    check(this.broker.profile(profile), 'PROFILE_NOT_FOUND');
    const code = id('oe_');
    this.pins.set(code, { profile, expires: Date.now() + 90000 });
    return { code, seconds: 90 };
  }

  pair(code, label) {
    const now = Date.now();
    check(now >= this.pairLockedUntil, 'PAIRING_LOCKED');

    // Constant-time search across active pins so timing does not leak code prefixes
    let matchedKey = null;
    let matchedPin = null;
    if (typeof code === 'string' && code.length >= 16 && code.length <= 128) {
      for (const [k, pin] of this.pins) {
        if (equal(k, code)) {
          matchedKey = k;
          matchedPin = pin;
        }
      }
    }

    if (!matchedPin || matchedPin.expires <= now) {
      this.pairFailures++;
      if (this.pairFailures >= MAX_PAIR_FAILURES) {
        this.pairFailures = 0;
        this.pairLockedUntil = now + PAIR_LOCKOUT_MS;
        this.pins.clear();
        throw fault('PAIRING_LOCKED');
      }
      throw fault('INVALID_PAIRING');
    }

    this.pairFailures = 0;
    this.pins.delete(matchedKey);
    const client = id('client_');
    const secret = id() + id();
    const expires = now + 3600000;
    this.sessions.set(client, { secret, expires, profile: matchedPin.profile });
    this.broker.clients.set(client, {
      label: shortText(label, 48) || 'Local SDK',
      profiles: [matchedPin.profile],
      expires,
    });
    this.broker.emit('change');
    return { client, secret, expires, endpoint: this.endpoint };
  }

  revoke(client) {
    this.sessions.delete(client);
    this.broker.clients.delete(client);
    for (const s of this.broker.spaces.values()) {
      if (s.owner === client && ['running', 'review', 'manual', 'waiting'].includes(s.state)) {
        this.broker.cancel(s, 'CLIENT_REVOKED');
      }
    }
    this.broker.emit('change');
  }

  pruneReplays(now = Date.now()) {
    for (const [k, t] of this.replays) {
      if (now - t > 65000) this.replays.delete(k);
    }
  }

  async accept(row) {
    if (row?.pair !== undefined) return this.pair(row.pair, row.label);
    const { client, auth, body } = row || {};
    const cred = this.sessions.get(client);
    const now = Date.now();
    check(cred && cred.expires > now, 'NOT_PAIRED');
    check(
      body?.nonce &&
        typeof body.nonce === 'string' &&
        body.nonce.length <= 64 &&
        Number.isSafeInteger(body.timestamp) &&
        Math.abs(now - body.timestamp) < 30000,
      'STALE_REQUEST'
    );
    check(equal(sign(cred.secret, body), auth), 'INVALID_SIGNATURE');
    check(!this.replays.has(body.nonce), 'REPLAY');
    if (this.replays.size >= MAX_REPLAY_ENTRIES) {
      this.pruneReplays(now);
      check(this.replays.size < MAX_REPLAY_ENTRIES, 'RATE_LIMITED');
    }
    this.replays.set(body.nonce, now);
    if (['createTaskSpace', 'taskSpace', 'claimTaskSpace', 'takeOverTaskSpace'].includes(body.request?.op)) {
      check((body.request.profile || 'default') === cred.profile, 'PROFILE_NOT_APPROVED');
    }
    return this.broker.call(client, body.request);
  }

  handle(socket) {
    if (this.sockets.size >= 32) return socket.destroy();
    this.sockets.add(socket);
    socket.once('close', () => this.sockets.delete(socket));
    socket.on('error', () => {});
    // Short timeout until a complete request frame arrives (prevents local Slowloris DoS)
    socket.setTimeout(INITIAL_READ_TIMEOUT_MS, () => socket.destroy());
    socket.setEncoding('utf8');
    let data = '';
    let done = false;
    socket.on('data', async (part) => {
      if (done) return;
      data += part;
      if (Buffer.byteLength(data) > 262144) {
        done = true;
        socket.destroy();
        return;
      }
      if (!data.includes('\n')) return;
      done = true;
      // Extend timeout once request frame is received for long-running wait/approval operations
      socket.setTimeout(EXECUTION_TIMEOUT_MS, () => socket.destroy());
      try {
        const result = await this.accept(JSON.parse(data.trim()));
        const payload = JSON.stringify({ ok: true, result });
        check(Buffer.byteLength(payload) < 3 * 1024 * 1024, 'RESPONSE_LIMIT');
        socket.end(payload + '\n');
      } catch (e) {
        socket.end(JSON.stringify({ ok: false, ...safeError(e) }) + '\n');
      }
    });
  }

  start() {
    fs.mkdirSync(this.folder, { recursive: true });
    if (this.platform === 'win32') {
      restrictDirectoryAcl(this.folder);
    } else {
      try {
        fs.chmodSync(this.folder, 0o700);
      } catch {}
    }

    const server = net.createServer((socket) => this.handle(socket));
    this.server = server;
    this.timer = setInterval(() => {
      const now = Date.now();
      this.pruneReplays(now);
      for (const [k, p] of this.pins) if (now > p.expires) this.pins.delete(k);
      for (const [k, v] of this.sessions) if (now > v.expires) this.revoke(k);
    }, 10000);
    this.timer.unref();

    return new Promise((resolve, reject) => {
      server.on('error', reject);
      server.listen(this.endpoint, () => {
        if (this.platform !== 'win32') {
          try {
            fs.chmodSync(this.endpoint, 0o600);
          } catch {}
        }
        atomicWriteJson(this.descriptor, {
          endpoint: this.endpoint,
          pid: process.pid,
          startedAt: Date.now(),
          version: 1,
        });
        resolve();
      });
    });
  }

  close() {
    clearInterval(this.timer);
    for (const s of this.sockets) s.destroy();
    this.server?.close();
    try {
      if (JSON.parse(fs.readFileSync(this.descriptor, 'utf8')).endpoint === this.endpoint) {
        fs.unlinkSync(this.descriptor);
      }
    } catch {}
    if (this.platform !== 'win32') {
      try {
        if (fs.existsSync(this.endpoint)) fs.unlinkSync(this.endpoint);
      } catch {}
    }
  }
}

module.exports = {
  LocalPipe,
  sign,
  pipeAddress,
  isValidEndpoint,
  atomicWriteJson,
};
