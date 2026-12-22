'use strict';

const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { fault } = require('../../packages/policy/index.cjs');
const runtime = require('./runtime.cjs');

class Shield {
  constructor(marker, onAction, onFailure, name, options = {}) {
    this.sequence = 0;
    this.pending = new Map();
    this.logger = options.logger;
    const label = Buffer.from(name.slice(0, 18)).toString('base64');
    this.proc = spawn(runtime.shieldPath(), [String(process.pid), runtime.exe, marker, label], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.stdin.on('error', () => {});
    createInterface({ input: this.proc.stderr }).on('line', (line) => {
      if (line.trim()) this.logger?.warn('shield.stderr', { line });
    });
    const fail = () => {
      if (this.dead) return;
      this.dead = true;
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(fault('SHIELD_LOST'));
      }
      this.pending.clear();
      if (!this.closing) onFailure();
    };
    this.proc.once('error', (err) => {
      this.logger?.error('shield.spawn_error', { err });
      fail();
    });
    this.proc.once('exit', (code, signal) => {
      if (!this.closing) this.logger?.warn('shield.exited', { code, signal });
      fail();
    });
    createInterface({ input: this.proc.stdout }).on('line', (line) => {
      if (['take', 'resume', 'stop'].includes(line)) {
        onAction(line);
        return;
      }
      const [type, seq, mode, count, pid] = line.split(' ');
      if (type !== 'state' || !this.pending.has(Number(seq))) return;
      if (
        !Number.isSafeInteger(Number(pid)) ||
        Number(pid) < 1 ||
        Number(count) < 1 ||
        (this.state && this.state.pid !== Number(pid)) ||
        this.pending.get(Number(seq)).mode !== mode
      ) {
        fail();
        return;
      }
      this.state = { mode, windows: Number(count), pid: Number(pid) };
      this.pending.get(Number(seq))?.resolve(this.state);
    });
    this.ready = this.response(0, 'running');
    this.chain = this.ready;
    this.cursorEnabled = options.cursorEnabled !== false;
    if (!this.cursorEnabled) {
      this.ready.then(() => this.setCursorEnabled(false)).catch(() => {});
    }
  }

  response(seq, mode) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(fault('SHIELD_TIMEOUT')), 12000);
      this.pending.set(seq, { resolve, reject, timer, mode });
    }).finally(() => {
      clearTimeout(this.pending.get(seq)?.timer);
      this.pending.delete(seq);
    });
  }

  set(mode) {
    // Recover from prior rejections so a transient SHIELD_TIMEOUT never permanently poisons the chain
    const next = this.chain
      .catch(() => {})
      .then(async () => {
        if (this.dead || this.closing) throw fault('SHIELD_LOST');
        const seq = ++this.sequence;
        const result = this.response(seq, mode);
        this.proc.stdin.write(mode + ' ' + seq + '\n');
        return result;
      });
    this.chain = next;
    return next;
  }

  setCursorEnabled(enabled) {
    this.cursorEnabled = Boolean(enabled);
    if (this.dead || this.closing || !this.proc?.stdin?.writable) return;
    try {
      this.proc.stdin.write(`cursor_enabled ${this.cursorEnabled ? 1 : 0}\n`);
    } catch {}
  }

  showCursor(x, y, label = '', offsetX = 0, offsetY = 0) {
    if (!this.cursorEnabled || this.dead || this.closing || !this.proc?.stdin?.writable) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const ix = Math.max(0, Math.min(32000, Math.round(x)));
    const iy = Math.max(0, Math.min(32000, Math.round(y)));
    const ox = Math.max(0, Math.min(2000, Math.round(Number(offsetX) || 0)));
    const oy = Math.max(0, Math.min(2000, Math.round(Number(offsetY) || 0)));
    const safeLabel = String(label || '')
      .replace(/[\r\n\t\u0000-\u001f]+/g, ' ')
      .trim()
      .slice(0, 48);
    const encoded = safeLabel ? Buffer.from(safeLabel, 'utf8').toString('base64') : '-';
    try {
      this.proc.stdin.write(`cursor ${ix} ${iy} ${ox} ${oy} ${encoded}\n`);
    } catch {}
  }

  hideCursor() {
    if (this.dead || this.closing || !this.proc?.stdin?.writable) return;
    try {
      this.proc.stdin.write('cursor_hide\n');
    } catch {}
  }

  close() {
    if (this.closing) return;
    this.closing = true;
    try {
      this.proc.stdin.end('exit\n');
    } catch {}
    const killTimer = setTimeout(() => {
      if (!this.dead) {
        try {
          this.proc.kill();
        } catch {}
      }
    }, 2000);
    killTimer.unref();
  }
}

module.exports = { Shield };
