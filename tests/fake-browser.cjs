'use strict';
const { fault, check, sleep, cleanUrl } = require('../packages/policy/index.cjs');
// Deterministic in-memory adapter; intentionally has no browser dependency.
class FakeBrowser {
  name = 'memory';
  embedded = false;
  calls = [];
  data = new Map();
  seen = [];
  events = null;
  before = null;
  connect(events) {
    this.events = events;
  }
  async openTab(_s, p) {
    this.calls.push('openTab');
    this.data.set(p.id, { value: '', identity: 'team-a', sensitive: false, protected: false, formHash: 'original' });
    p.loaded = true;
  }
  movePersonalTab(from, to, p) {
    check(this.data.has(p.id), 'STALE_PAGE');
    this.calls.push('movePersonalTab');
    this.seen.push({ id: p.id, from: from.id, to: to.id });
  }
  async closeTab(_s, p) {
    this.calls.push('closeTab');
    this.data.delete(p.id);
  }
  async disposeProfile() {
    this.calls.push('disposeProfile');
  }
  async navigate(_s, p, url) {
    if (url.endsWith('/timeout')) throw fault('LOAD_TIMEOUT');
    this.calls.push('navigate');
    p.url = url;
    p.title = 'Test';
    p.doc++;
    p.events.emit('load', { url: cleanUrl(url) });
    return { url: cleanUrl(url) };
  }
  async inspect(_s, p, a) {
    const row = this.data.get(p.id);
    return {
      identity: row.identity,
      sensitive: row.sensitive,
      protected: row.protected,
      label: a.target === 'submit' ? '提交' : '普通',
      submit: a.target === 'submit',
      formHash: row.formHash,
    };
  }
  pause(s, p, reason) {
    this.calls.push('pause');
    this.seen.push({ kind: 'pause', id: p.id, epoch: s.epoch, reason });
  }
  async resume(s, p) {
    this.calls.push('resume');
    this.seen.push({ kind: 'resume', id: p.id, epoch: s.epoch });
    return this.inspect(s, p, {});
  }
  async snapshot(_s, p, _args, guard) {
    guard();
    this.calls.push('snapshot');
    return { value: this.data.get(p.id).value };
  }
  async screenshot(_s, _p, _args, guard) {
    guard();
    this.calls.push('screenshot');
    return { name: 'fixture.png' };
  }
  async exportPdf(_s, _p, _args, guard) {
    guard();
    this.calls.push('exportPdf');
    return { name: 'fixture.pdf' };
  }
  async execute(s, p, op, args, guard, signal, approval) {
    if (this.before) await this.before({ s, p, op, args, signal });
    guard();
    if (args.delay) await sleep(args.delay, signal);
    guard();
    const row = this.data.get(p.id);
    this.calls.push(op);
    this.seen.push({ kind: op, id: p.id, epoch: s.epoch, value: args.value, approved: !!approval });
    if (op === 'fill') row.value = args.value;
    if (op === 'click') {
      row.clicks = (row.clicks || 0) + 1;
      if (args.lose) throw Error('ack lost');
      return row.clicks;
    }
    if (op === 'waitForSelector') return true;
    return { value: row.value };
  }
}
module.exports = { FakeBrowser };
