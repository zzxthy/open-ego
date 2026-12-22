'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { fork } = require('node:child_process');
const { check, fault, sleep } = require('../policy/index.cjs');
const { validateSessionId, sessionMetaPath } = require('./session-worker.cjs');

function readMeta(folder, sessionId) {
  const file = sessionMetaPath(folder, sessionId);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function sendRpc(endpoint, payload, timeoutMs = 65000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    let data = '';
    let settled = false;
    socket.setEncoding('utf8');
    socket.setTimeout(timeoutMs, () => {
      if (!settled) {
        settled = true;
        socket.destroy();
        reject(fault('EGO_DEADLINE'));
      }
    });
    socket.on('connect', () => socket.write(JSON.stringify(payload) + '\n'));
    socket.on('data', (chunk) => {
      data += chunk;
      const nl = data.indexOf('\n');
      if (nl === -1) return;
      if (!settled) {
        settled = true;
        try {
          resolve(JSON.parse(data.slice(0, nl)));
        } catch {
          reject(fault('BAD_JSON'));
        } finally {
          socket.destroy();
        }
      }
    });
    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    socket.on('close', () => {
      if (!settled) {
        settled = true;
        reject(fault('SESSION_CLOSED'));
      }
    });
  });
}

async function spawnWorker(folder, sessionId) {
  const workerPath = path.join(__dirname, 'session-worker.cjs');
  const child = fork(workerPath, [], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      ...process.env,
      OPEN_EGO_SESSION_ID: sessionId,
      OPEN_EGO_SESSION_FOLDER: path.resolve(folder),
    },
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      reject(fault('SESSION_START_TIMEOUT'));
    }, 10000);
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(fault('SESSION_START_FAILED'));
    });
    child.once('message', (msg) => {
      clearTimeout(timer);
      if (child.connected) child.disconnect();
      child.unref();
      if (msg?.error) reject(fault(msg.error));
      else resolve(msg);
    });
  });
  return readMeta(folder, sessionId);
}

async function ensureSession(folder, sessionId) {
  validateSessionId(sessionId);
  const existing = readMeta(folder, sessionId);
  if (existing?.endpoint && existing?.token) {
    try {
      const pong = await sendRpc(existing.endpoint, { op: 'ping', token: existing.token }, 1500);
      if (pong?.ok) return { meta: existing, rebuilt: false };
    } catch {}
    try {
      fs.unlinkSync(sessionMetaPath(folder, sessionId));
    } catch {}
  }
  const meta = await spawnWorker(folder, sessionId);
  return { meta, rebuilt: Boolean(existing) };
}

async function runInSession(folder, sessionId, code, { timeoutMs = 60000 } = {}) {
  check(typeof code === 'string' && code.length <= 4 * 1024 * 1024, 'BAD_ARGUMENT');
  const safeTimeout = Math.max(1000, Math.min(600000, Number(timeoutMs) || 60000));
  const { meta, rebuilt } = await ensureSession(folder, sessionId);
  const res = await sendRpc(
    meta.endpoint,
    { op: 'eval', token: meta.token, code, timeoutMs: safeTimeout },
    safeTimeout + 5000
  );
  return { ...res, rebuilt };
}

async function listSessions(folder) {
  const dir = path.join(path.resolve(folder), 'sessions');
  if (!fs.existsSync(dir)) return [];
  const active = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const sessionId = name.slice(0, -5);
    const meta = readMeta(folder, sessionId);
    if (!meta?.endpoint) continue;
    try {
      const pong = await sendRpc(meta.endpoint, { op: 'ping', token: meta.token }, 1000);
      if (pong?.ok) active.push({ sessionId, pid: pong.pid, createdAt: pong.createdAt });
    } catch {
      try {
        fs.unlinkSync(path.join(dir, name));
      } catch {}
    }
  }
  return active;
}

async function stopSession(folder, sessionId) {
  validateSessionId(sessionId);
  const meta = readMeta(folder, sessionId);
  if (!meta) return { ok: true, stopped: false, sessionId };
  try {
    return await sendRpc(meta.endpoint, { op: 'stop', token: meta.token }, 2000);
  } catch {
    try {
      fs.unlinkSync(sessionMetaPath(folder, sessionId));
    } catch {}
    await sleep(50);
    return { ok: true, stopped: true, sessionId };
  }
}

module.exports = { runInSession, listSessions, stopSession, validateSessionId };
