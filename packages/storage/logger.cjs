'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { redact } = require('../policy/index.cjs');

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const MAX_ROTATIONS = 3;

function sanitizeValue(value, depth = 0) {
  if (depth > 4) return '[depth]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redact(value, 512);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      code: value.code || undefined,
      message: redact(value.message || '', 512),
    };
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((x) => sanitizeValue(x, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(value)) {
      if (++count > 30) break;
      if (/^(token|secret|password|auth|cookie|authorization|x-open-ego)$/i.test(k)) {
        out[k] = '[redacted]';
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value).slice(0, 256);
}

class Logger {
  constructor(folder, options = {}) {
    this.dir = folder && folder !== ':memory:' ? path.join(folder, 'logs') : null;
    this.file = this.dir ? path.join(this.dir, options.filename || 'open-ego.jsonl') : null;
    this.maxBytes = options.maxBytes || MAX_LOG_BYTES;
    this.maxRotations = options.maxRotations || MAX_ROTATIONS;
    this.component = options.component || 'open-ego';
    if (this.dir) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
      } catch {
        this.file = null;
      }
    }
  }

  child(component) {
    const next = Object.create(Logger.prototype);
    next.dir = this.dir;
    next.file = this.file;
    next.maxBytes = this.maxBytes;
    next.maxRotations = this.maxRotations;
    next.component = component;
    return next;
  }

  #rotateIfNeeded() {
    if (!this.file) return;
    try {
      const st = fs.statSync(this.file);
      if (st.size < this.maxBytes) return;
      for (let i = this.maxRotations; i >= 1; i--) {
        const src = i === 1 ? this.file : `${this.file}.${i - 1}`;
        const dst = `${this.file}.${i}`;
        if (fs.existsSync(src)) {
          try {
            fs.renameSync(src, dst);
          } catch {}
        }
      }
    } catch {}
  }

  write(level, event, data) {
    if (!this.file) return;
    try {
      this.#rotateIfNeeded();
      const entry = {
        ts: new Date().toISOString(),
        pid: process.pid,
        level,
        component: this.component,
        event: String(event || 'log').slice(0, 80),
        ...(data !== undefined ? { data: sanitizeValue(data) } : {}),
      };
      fs.appendFileSync(this.file, JSON.stringify(entry) + '\n', { mode: 0o600 });
    } catch {
      // Logging must never crash host execution
    }
  }

  info(event, data) {
    this.write('info', event, data);
  }

  warn(event, data) {
    this.write('warn', event, data);
  }

  error(event, data) {
    this.write('error', event, data);
  }
}

module.exports = { Logger, sanitizeValue };
