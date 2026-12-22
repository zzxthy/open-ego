'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const vm = require('node:vm');
const util = require('node:util');
const { connect, defaultFolder, SDK_VERSION } = require('./index.cjs');
const { check, fault, id } = require('../policy/index.cjs');

const SESSION_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_TIMEOUT_MS = 600000;

function validateSessionId(name) {
  check(typeof name === 'string' && SESSION_ID_RE.test(name), 'BAD_SESSION_ID');
  return name;
}

function sessionEndpoint(folder, sessionId, platform = process.platform) {
  const safe = validateSessionId(sessionId);
  const hash = require('node:crypto')
    .createHash('sha256')
    .update(path.resolve(folder) + ':' + safe)
    .digest('hex')
    .slice(0, 20);
  if (platform === 'win32') return `\\\\.\\pipe\\open-ego-session-${hash}`;
  return path.join(path.resolve(folder), `session-${safe}-${hash.slice(0, 8)}.sock`);
}

function sessionMetaPath(folder, sessionId) {
  return path.join(path.resolve(folder), 'sessions', `${validateSessionId(sessionId)}.json`);
}

async function runWorker() {
  const sessionId = validateSessionId(process.env.OPEN_EGO_SESSION_ID || '');
  const folder = process.env.OPEN_EGO_SESSION_FOLDER || defaultFolder();
  const endpoint = sessionEndpoint(folder, sessionId);
  const metaFile = sessionMetaPath(folder, sessionId);
  const token = id('ss_');
  const createdAt = Date.now();

  fs.mkdirSync(path.dirname(metaFile), { recursive: true });
  fs.writeFileSync(
    metaFile,
    JSON.stringify({ sessionId, endpoint, token, pid: process.pid, folder, createdAt, updatedAt: createdAt }),
    { encoding: 'utf8', mode: 0o600 }
  );

  // Persistent VM context for multi-round stateful SDK orchestration.
  // All browser actions still flow strictly through the paired DPAPI/HMAC SDK pipe.
  let stdoutBuf = '';
  let stderrBuf = '';
  const fmt = (...args) =>
    args
      .map((v) =>
        typeof v === 'string' ? v : util.inspect(v, { depth: null, maxArrayLength: null, maxStringLength: null })
      )
      .join(' ');
  const sessionConsole = {
    log: (...args) => {
      stdoutBuf += fmt(...args) + '\n';
    },
    info: (...args) => {
      stdoutBuf += fmt(...args) + '\n';
    },
    warn: (...args) => {
      stderrBuf += fmt(...args) + '\n';
    },
    error: (...args) => {
      stderrBuf += fmt(...args) + '\n';
    },
  };

  const sandbox = {
    console: sessionConsole,
    state: {},
    connect: (opts = {}) => connect({ ...opts, folder: opts.folder || folder }),
    defaultFolder: () => folder,
    SDK_VERSION,
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    Promise,
    JSON,
    Math,
    Date,
    RegExp,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Error,
    TypeError,
    RangeError,
    Number,
    String,
    Boolean,
    Symbol,
    BigInt,
    fetch: globalThis.fetch,
    crypto: globalThis.crypto,
    require: (spec) => {
      check(typeof spec === 'string' && spec.startsWith('node:'), 'SESSION_IMPORT_DENIED');
      return require(spec);
    },
  };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);

  let queue = Promise.resolve();
  let shuttingDown = false;

  const cleanup = () => {
    try {
      if (fs.existsSync(metaFile)) fs.unlinkSync(metaFile);
    } catch {}
    if (process.platform !== 'win32') {
      try {
        if (fs.existsSync(endpoint)) fs.unlinkSync(endpoint);
      } catch {}
    }
  };

  const execCode = async (code, timeoutMs) => {
    const ms = Math.max(1000, Math.min(MAX_TIMEOUT_MS, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
    stdoutBuf = '';
    stderrBuf = '';
    const wrapped = `(async () => {\n${code}\n})()`;
    let timer;
    try {
      const script = new vm.Script(wrapped, { filename: `open-ego-session:${sessionId}` });
      const value = await Promise.race([
        script.runInContext(context, { timeout: ms }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(fault('EGO_DEADLINE')), ms);
        }),
      ]);
      const out = stdoutBuf;
      const err = stderrBuf;
      stdoutBuf = '';
      stderrBuf = '';
      const formatted =
        value === undefined ? null : util.inspect(value, { depth: null, maxArrayLength: null, maxStringLength: null });
      return { ok: true, sessionId, stdout: out, stderr: err, result: formatted };
    } catch (e) {
      const out = stdoutBuf;
      const err = stderrBuf;
      stdoutBuf = '';
      stderrBuf = '';
      if (e?.code === 'EGO_DEADLINE') {
        // Hard stop on deadline so runaway scripts never wedge the session runtime.
        setTimeout(() => {
          cleanup();
          process.exit(124);
        }, 20);
      }
      return {
        ok: false,
        sessionId,
        code: e?.code || 'SESSION_ERROR',
        error: String(e?.message || e),
        stdout: out,
        stderr: err,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const server = net.createServer((socket) => {
    let raw = '';
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4 * 1024 * 1024) {
        socket.end(JSON.stringify({ ok: false, code: 'REQUEST_LIMIT' }) + '\n');
        return;
      }
      const nl = raw.indexOf('\n');
      if (nl === -1) return;
      const line = raw.slice(0, nl);
      raw = raw.slice(nl + 1);
      let req;
      try {
        req = JSON.parse(line);
      } catch {
        socket.end(JSON.stringify({ ok: false, code: 'BAD_JSON' }) + '\n');
        return;
      }
      if (!req || req.token !== token) {
        socket.end(JSON.stringify({ ok: false, code: 'ACCESS_DENIED' }) + '\n');
        return;
      }
      if (req.op === 'ping') {
        socket.end(JSON.stringify({ ok: true, sessionId, pid: process.pid, createdAt }) + '\n');
        return;
      }
      if (req.op === 'stop') {
        shuttingDown = true;
        socket.end(JSON.stringify({ ok: true, stopped: true, sessionId }) + '\n', () => {
          server.close();
          cleanup();
          process.exit(0);
        });
        return;
      }
      if (req.op === 'eval') {
        queue = queue
          .then(() => execCode(String(req.code || ''), req.timeoutMs))
          .then((res) => {
            if (!socket.destroyed) socket.end(JSON.stringify(res) + '\n');
          })
          .catch((e) => {
            if (!socket.destroyed)
              socket.end(JSON.stringify({ ok: false, code: 'SESSION_ERROR', error: String(e) }) + '\n');
          });
      }
    });
  });

  if (process.platform !== 'win32' && fs.existsSync(endpoint)) {
    try {
      fs.unlinkSync(endpoint);
    } catch {}
  }

  server.listen(endpoint, () => {
    process.send?.({ ready: true, sessionId, endpoint, pid: process.pid });
  });

  process.on('SIGTERM', () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close();
    cleanup();
    process.exit(0);
  });
  process.on('exit', cleanup);
}

module.exports = { runWorker, validateSessionId, sessionEndpoint, sessionMetaPath };

if (require.main === module) {
  runWorker().catch((err) => {
    process.send?.({ error: err?.code || String(err?.message || err) });
    process.exit(1);
  });
}
