'use strict';
const { fault, budget } = require('../policy/index.cjs');
class Queues {
  constructor() {
    this.jobs = new Map();
  }
  schedule(lane, task) {
    const before = this.jobs.get(lane) || Promise.resolve();
    const after = before.catch(() => {}).then(task);
    this.jobs.set(lane, after);
    const clean = () => {
      if (this.jobs.get(lane) === after) this.jobs.delete(lane);
    };
    after.then(clean, clean);
    return after;
  }
  get count() {
    return this.jobs.size;
  }
}
class Events {
  constructor(limit = 100) {
    this.limit = limit;
    this.seq = 0;
    this.history = [];
    this.pending = new Set();
  }
  emit(type, data = {}) {
    const e = { type, ...data, seq: ++this.seq, time: Date.now() };
    this.history.push(e);
    if (this.history.length > this.limit) this.history.shift();
    for (const w of [...this.pending]) if (w.match(e)) w.done(e);
    return e;
  }
  wait(type, options, signal) {
    const timeout = budget(options.timeout);
    const after = options.after ?? this.seq;
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(fault('CONTROL_LOST'));
      const match = (e) => e.seq > after && e.type === type;
      const old = this.history.find(match);
      if (old) return resolve(old);
      const abort = () => {
        end();
        reject(fault('CONTROL_LOST'));
      };
      const timer = setTimeout(() => {
        end();
        reject(fault('TIMEOUT'));
      }, timeout);
      const end = () => {
        this.pending.delete(w);
        signal?.removeEventListener('abort', abort);
        clearTimeout(timer);
      };
      const w = {
        match,
        done: (e) => {
          end();
          resolve(e);
        },
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.pending.add(w);
    });
  }
}
module.exports = { Queues, Events };
