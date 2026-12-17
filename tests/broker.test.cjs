'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const { Broker } = require('../packages/broker/index.cjs');
const { Store } = require('../packages/storage/index.cjs');
const { FakeBrowser } = require('./fake-browser.cjs');
const { Client } = require('../packages/sdk/index.cjs');
const { id, sleep } = require('../packages/policy/index.cjs');
const { checkBoundary, scan } = require('../tools/check-boundaries.cjs');
const { createBrowserPort, capabilityNames } = require('../packages/engine-api/index.cjs');
const url = 'https://owned.example';
async function setup(t, props = {}) {
  const store = new Store();
  const adapter = new FakeBrowser();
  const broker = new Broker(store, adapter);
  const s = broker.addSpace({
    profile: 'default',
    name: 'Task A',
    owner: 'agent',
    personal: false,
    allowed: [url],
    capabilities: ['read', 'interact', 'navigate', 'files', 'capture'],
    ...props,
  });
  const p = await broker.newPage(s, { url });
  const agent = new Client((request) => broker.call('agent', request));
  const task = await agent.useTaskSpace({ spaceId: s.id, token: s.token });
  const page = task.page('p1');
  t.after(() => {
    broker.shutdown();
    store.close();
  });
  return { adapter, broker, store, s, p, task, page, agent, row: adapter.data.get(p.id) };
}
const readFailure = (flag = true) =>
  Object.assign(Error('qa read timed out'), { code: 'UNOBSERVABLE', observationTimedOut: flag });
test('R06 named local extraction retries only a marked lost observation, with fresh identity checks', async (t) => {
  const { adapter, page, p, row } = await setup(t);
  row.value = 'fixture';
  let inspections = 0;
  let reads = 0;
  const inspect = adapter.inspect.bind(adapter);
  adapter.inspect = async (...args) => {
    inspections++;
    return inspect(...args);
  };
  adapter.before = async ({ op }) => {
    if (op === 'evaluate' && ++reads === 1) throw readFailure();
  };
  a.deepEqual(await page.evaluate('tables'), { value: 'fixture' });
  a.equal(inspections, 2);
  a.equal(reads, 2);
  a.equal(p.events.history.filter((e) => e.type === 'observation.retry').length, 1);
  a.equal(adapter.calls.includes('click'), false);
});
test('R07 in-lane recovery completes first, without rescheduling a queued write', async (t) => {
  const { adapter, page } = await setup(t);
  let reads = 0;
  const calls = [];
  adapter.before = async ({ op }) => {
    calls.push(op);
    if (op === 'fetch' && ++reads === 1) throw readFailure();
  };
  const [data] = await Promise.all([page.fetch('links'), page.fill('#input', 'new')]);
  a.equal(data.value, '');
  a.deepEqual(calls, ['fetch', 'fetch', 'fill']);
  a.equal(adapter.calls.filter((o) => o === 'fill').length, 1);
});
test('R08 identity or challenge between read attempts ends observation without dispatch', async (t) => {
  for (const kind of ['identity', 'sensitive']) {
    const { adapter, page, s, row } = await setup(t, { identity: 'team-a' });
    let reads = 0;
    adapter.before = async () => {
      reads++;
      row[kind] = kind === 'identity' ? 'team-b' : true;
      throw readFailure();
    };
    await a.rejects(page.evaluate('tables'), { code: kind === 'identity' ? 'IDENTITY_MISMATCH' : 'HUMAN_REQUIRED' });
    a.equal(reads, 1);
    a.equal(s.state, 'waiting');
  }
});
test('R08 route, document, expired grant and handoff take precedence over timeout recovery', async (t) => {
  for (const outcome of ['route', 'document', 'expired', 'manual']) {
    const { adapter, page, p, broker, s } = await setup(t);
    let reads = 0;
    adapter.before = async () => {
      reads++;
      if (outcome === 'route') p.url = url + '/different';
      if (outcome === 'document') p.doc++;
      if (outcome === 'expired') s.until = Date.now() - 1;
      if (outcome === 'manual') broker.manual(s);
      throw readFailure();
    };
    await a.rejects(page.evaluate('tables'), {
      code: outcome === 'expired' ? 'LEASE_EXPIRED' : outcome === 'manual' ? 'CONTROL_LOST' : 'STALE_DOCUMENT',
    });
    a.equal(reads, 1);
    a.equal(
      p.events.history.some((e) => e.type === 'observation.retry'),
      false
    );
  }
});
test('R09 retry budget is one; arbitrary failures, explicit child indices and unknown readers never repeat', async (t) => {
  for (const [name, frame, marked, attempts] of [
    ['text', 0, true, 2],
    ['links', 1, true, 1],
    ['unknown', 0, true, 1],
    ['tables', 0, false, 1],
  ]) {
    const { adapter, page, s } = await setup(t);
    let reads = 0;
    adapter.before = async () => {
      reads++;
      throw readFailure(marked);
    };
    await a.rejects(page.evaluate(name, { frame }), { code: 'UNOBSERVABLE' });
    a.equal(reads, attempts);
    a.equal(s.state, 'running');
  }
});
test('R09 a write cannot opt into observation retry, even if an adapter mislabels the error', async (t) => {
  const { adapter, page, p } = await setup(t);
  let dispatches = 0;
  adapter.before = async () => {
    dispatches++;
    throw readFailure();
  };
  await a.rejects(page.click('#go'), { code: 'UNOBSERVABLE' });
  a.equal(dispatches, 1);
  a.equal(
    p.events.history.some((e) => e.type === 'observation.retry'),
    false
  );
});
test('W22 session-only Space numbers do not overwrite restored names or Agent names', async (t) => {
  const { broker, store, s } = await setup(t);
  const named = broker.addSpace({ name: 'Space 2' });
  const first = broker.addSpace({ name: '' });
  const second = broker.addSpace({ name: '   ' });
  a.equal(named.autoName, false);
  a.equal(first.name, 'Space 3');
  a.equal(second.name, 'Space 4');
  a.equal(s.name, 'Task A');
  broker.save();
  a.deepEqual(
    store.get('restore').map((x) => x.name),
    ['Task A', 'Space 2', '', '']
  );
});
test('T20 / moving a personal tab rebinds only same-profile user pages, keeps the live document and protects selected windows', async (t) => {
  const { adapter, broker, store, s, p } = await setup(t);
  const from = broker.addSpace({ name: 'First' });
  const to = broker.addSpace({ name: 'Second' });
  const item = await broker.newPage(from, { url, openedBy: 'user' });
  const otherProfile = store.profile('add', { name: 'Elsewhere' }).at(-1);
  const another = broker.addSpace({ name: 'Other', profile: otherProfile.id });
  const guest = broker.addSpace({ guest: true, name: 'Guest' });
  for (const denied of [s, another, guest])
    await a.rejects(broker.movePersonalTab(from, denied, item), { code: 'TASK_ISOLATION' });
  await a.rejects(broker.movePersonalTab(s, to, p), { code: 'TASK_ISOLATION' });
  const doc = item.doc;
  adapter.data.get(item.id).value = 'unfinished draft';
  await broker.movePersonalTab(from, to, item);
  a.equal(item.doc, doc);
  a.equal(item.spaceId, to.id);
  a.equal(to.active, item.id);
  a.equal(adapter.data.get(item.id).value, 'unfinished draft');
  a.equal(from.pages.size, 1);
  a.equal(from.pages.has(item.id), false);
  a.equal(adapter.calls.filter((x) => x === 'movePersonalTab').length, 1);
  await broker.finish(s);
  s.updated = 0;
  broker.active = from.id;
  broker.sweep([s.id]);
  a.equal(broker.spaces.has(s.id), true);
  broker.sweep([]);
  a.equal(broker.spaces.has(s.id), false);
});
test('port / dependency guard rejects host imports, native types, and adapter path leaks', () => {
  const r = checkBoundary();
  a.deepEqual(r.issues, []);
  a.ok(r.files.length >= 15);
  for (const bad of [
    "const thing=require('electron')",
    "import { BrowserWindow } from 'x'",
    'let native: WebContentsView',
    "const a=require('../../engines/fake')",
    "ipcRenderer.send('a')",
  ])
    a.ok(scan(bad).length > 0, bad);
  a.deepEqual(scan("const x=require('../engine-api/index.cjs');"), []);
});
test('port / incomplete or untyped adapter fails during composition', () => {
  a.throws(() => createBrowserPort({ name: 'test', embedded: true }, {}), { code: 'MISSING_ENGINE_CAPABILITY' });
  a.throws(() => createBrowserPort({}, {}), { code: 'INVALID_ENGINE' });
  a.throws(() => createBrowserPort(new FakeBrowser(), {}), { code: 'MISSING_BROWSER_EVENT' });
});
test('port / only capabilities, no ambient adapter, private session or native references', async (t) => {
  const { broker, adapter, s, p, page } = await setup(t);
  a.ok(Object.isFrozen(broker.browser));
  a.ok(Object.isFrozen(adapter.events));
  a.deepEqual(
    Object.keys(broker.browser).sort(),
    [...capabilityNames.filter((n) => n !== 'connect'), 'name', 'embedded', 'version'].sort()
  );
  a.equal(broker.browser.data, undefined);
  a.equal(broker.browser.events, undefined);
  a.equal(broker.engine, undefined);
  a.deepEqual(await page.screenshot(), { name: 'fixture.png' });
  a.deepEqual(await page.pdf(), { name: 'fixture.pdf' });
  a.deepEqual(await page.snapshot(), { value: '' });
  broker.waitHuman(s, 'HUMAN_REQUIRED', p);
  broker.manual(s);
  await broker.resume(s);
  a.ok(adapter.calls.includes('pause'));
  a.ok(adapter.calls.includes('resume'));
  a.equal(s.active, p.id);
  a.equal(s.pages.size, 1);
  a.equal(adapter.calls.filter((x) => x === 'openTab').length, 1);
  a.equal(adapter.calls.filter((x) => x === 'navigate').length, 1);
});
test('T05 / repeated gate events are idempotent and do not override manual control', async (t) => {
  const { adapter, broker, s, p, page, row, task } = await setup(t);
  row.sensitive = true;
  for (let i = 0; i < 10; i++) adapter.events.requestHuman(s, 'HUMAN_REQUIRED', p);
  a.equal(s.state, 'waiting');
  a.equal(s.epoch, 2);
  a.equal(adapter.calls.filter((c) => c === 'pause').length, 1);
  await a.rejects(page.click('#anything'), { code: 'CONTROL_LOST' });
  broker.manual(s);
  row.value = 'human edit';
  adapter.events.requestHuman(s, 'HUMAN_REQUIRED', p);
  a.equal(s.state, 'manual');
  await a.rejects(broker.resume(s), { code: 'HUMAN_REQUIRED' });
  row.sensitive = false;
  await broker.resume(s);
  await a.rejects(page.fill('#input', 'bad'), { code: 'CONTROL_LOST' });
  await task.waitForControl();
  a.deepEqual(await page.snapshot(), { value: 'human edit' });
  a.equal(s.active, p.id);
});
test('T05 / takeover aborts a queued write before it reaches an adapter', async (t) => {
  const { adapter, broker, s, page, row } = await setup(t);
  let begin;
  const begun = new Promise((r) => {
    begin = r;
  });
  adapter.before = async ({ signal }) => {
    begin();
    await sleep(1000, signal);
  };
  const first = page.fill('#field', 'queued');
  const second = page.fill('#field', 'must not run');
  await begun;
  broker.manual(s);
  row.value = 'manual';
  const results = await Promise.allSettled([first, second]);
  a.deepEqual(
    results.map((r) => r.status),
    ['rejected', 'rejected']
  );
  a.equal(row.value, 'manual');
  a.equal(adapter.calls.includes('fill'), false);
  a.equal(s.state, 'manual');
});
test('T06 / task, client, token, capability and origin scope cannot be widened by a handle', async (t) => {
  const { broker, s, p, page } = await setup(t, { capabilities: ['read'] });
  const q = { op: 'snapshot', spaceId: s.id, token: s.token, page: p.id, epoch: s.epoch };
  await a.rejects(broker.call('other', q), { code: 'ACCESS_DENIED' });
  await a.rejects(broker.call('agent', { ...q, token: id() }), { code: 'ACCESS_DENIED' });
  await a.rejects(page.click('#field'), { code: 'CAPABILITY_DENIED' });
  await a.rejects(page.screenshot(), { code: 'CAPABILITY_DENIED' });
  a.throws(() => page.cdp(), { code: 'RAW_PROTOCOL_DISABLED' });
  a.throws(() => page.evaluate(() => true), { code: 'UNSUPPORTED_EXTRACTOR' });
});
test('T06 / unsafe navigation, script and unnamed CDP requests rejected', async (t) => {
  const { page, task } = await setup(t);
  await a.rejects(page.goto('https://different.example'), { code: 'ORIGIN_DENIED' });
  await a.rejects(page.goto('file:///C:/private'), { code: 'UNSAFE_URL' });
  await a.rejects(page.invoke('cdp'), { code: 'RAW_PROTOCOL_DISABLED' });
  await a.rejects(page.invoke('executeJavaScript'), { code: 'UNSUPPORTED_OPERATION' });
  a.throws(() => task.cdp(), { code: 'RAW_PROTOCOL_DISABLED' });
});
test('T06 / successful write idempotence, payload conflict and cross-request isolation', async (t) => {
  const { page, row } = await setup(t);
  const request = id();
  a.equal(await page.invoke('click', { target: 'ordinary' }, request), 1);
  a.equal(await page.invoke('click', { target: 'ordinary' }, request), 1);
  await a.rejects(page.invoke('click', { target: 'other' }, request), { code: 'REQUEST_ID_CONFLICT' });
  a.equal(row.clicks, 1);
});
test('T07 / finish protects user and unknown pages, stable reply and no hidden recreation', async (t) => {
  const { s, broker, task, page, agent } = await setup(t);
  const user = await broker.newPage(s, { openedBy: 'user', url });
  const unknown = await broker.newPage(s, { openedBy: 'unknown', url });
  const popup = await broker.newPage(s, { openedBy: 'popup', url, opener: 'p1' });
  await a.rejects(task.page(user.label).info(), { code: 'PAGE_NOT_FOUND' });
  await a.rejects(task.page(unknown.label).info(), { code: 'PAGE_NOT_FOUND' });
  a.deepEqual(
    (await task.pages()).map((x) => x.label),
    ['p1', popup.label]
  );
  await a.rejects(task.finish({ keep: [user.label] }), { code: 'PAGE_NOT_FOUND' });
  a.equal(s.state, 'running');
  broker.manual(s);
  broker.shareUserPage(s, user, { epoch: s.epoch, document: user.doc, approve: true, confirm: true });
  await broker.resume(s);
  await task.waitForControl();
  await a.rejects(task.page(user.label).close(), { code: 'USER_PAGE_PROTECTED' });
  a.deepEqual(
    (await task.pages()).map((x) => x.label),
    ['p1', user.label, popup.label]
  );
  const first = await task.finish({ keep: [page] });
  a.deepEqual(first.closed, [popup.label]);
  a.deepEqual(first.kept, ['p1', user.label]);
  a.ok(s.pages.has(unknown.id));
  a.deepEqual(await task.finish(), first);
  await a.rejects(page.snapshot(), { code: 'CONTROL_LOST' });
  await a.rejects(agent.useTaskSpace({ spaceId: 'missing', token: id() }), { code: 'SPACE_NOT_FOUND' });
});
test('T07 / a claim requires consent and invalidates the old client exactly once', async (t) => {
  const { broker, s, page } = await setup(t);
  const { ticket } = await broker.call('second', {
    op: 'claimTaskSpace',
    spaceId: s.id,
    name: 'claim',
    allowed: [url],
    capabilities: ['read'],
  });
  a.equal(s.owner, 'agent');
  a.equal((await broker.call('second', { op: 'ticket', ticket })).pending, true);
  await broker.decide(ticket, true);
  const grant = await broker.call('second', { op: 'ticket', ticket });
  a.equal(s.owner, 'second');
  a.equal(grant.spaceId, s.id);
  await a.rejects(page.info(), { code: 'ACCESS_DENIED' });
  await a.rejects(broker.call('second', { op: 'ticket', ticket }), { code: 'TICKET_EXPIRED' });
});
test('T07 / deny, conflict and unapproved client cannot enumerate user profiles', async (t) => {
  const { s, broker, agent } = await setup(t);
  a.deepEqual(await agent.profiles(), []);
  a.throws(() => broker.addSpace({ name: s.name, personal: false, allowed: [url] }), { code: 'NAME_CONFLICT' });
  const { ticket } = await broker.call('agent', { op: 'createTaskSpace', name: 'deny', allowed: [url] });
  await broker.decide(ticket, false);
  await a.rejects(broker.call('agent', { op: 'ticket', ticket }), { code: 'APPROVAL_DENIED' });
  a.equal(broker.spaces.size, 1);
});
test('T08 / each page is FIFO; a separate page makes progress in parallel', async (t) => {
  const { page, task, adapter } = await setup(t);
  const other = await task.newPage(url);
  let release;
  let started;
  const wait = new Promise((r) => (release = r));
  const begin = new Promise((r) => (started = r));
  adapter.before = async ({ args }) => {
    if (args.value === 'first') {
      started();
      await wait;
    }
  };
  const a1 = page.fill('#field', 'first');
  const a2 = page.fill('#field', 'second');
  await begin;
  await other.fill('#field', 'parallel');
  a.equal(adapter.seen.at(-1).value, 'parallel');
  release();
  await Promise.all([a1, a2]);
  a.deepEqual(
    adapter.seen.slice(-2).map((x) => x.value),
    ['first', 'second']
  );
});
test('T12 / timeouts, cancellation and completed event clean up all listeners', async (t) => {
  const { page, p, s, broker } = await setup(t);
  await a.rejects(page.waitForEvent('missing', { timeout: 15 }), { code: 'TIMEOUT' });
  a.equal(p.events.pending.size, 0);
  const subscribed = page.waitForEvent('example', { timeout: 1000 });
  p.events.emit('example', { value: 42 });
  a.equal((await subscribed).value, 42);
  const cancelled = page.waitForEvent('never', { timeout: 1000 });
  broker.manual(s);
  await a.rejects(cancelled, { code: 'CONTROL_LOST' });
  a.equal(p.events.pending.size, 0);
});
test('T15 / unknown click receipt is never replayed, even after explicit handback', async (t) => {
  const { page, s, row, task, broker } = await setup(t);
  const key = id();
  const args = { target: 'ordinary', lose: true };
  await a.rejects(page.invoke('click', args, key), { code: 'OUTCOME_UNKNOWN' });
  a.equal(row.clicks, 1);
  a.equal(s.reason, 'OUTCOME_UNKNOWN');
  broker.manual(s);
  await broker.resume(s);
  await task.waitForControl();
  await a.rejects(page.invoke('click', args, key), { code: 'OUTCOME_UNKNOWN' });
  a.equal(row.clicks, 1);
  await a.rejects(page.invoke('click', args, id()), { code: 'OUTCOME_UNKNOWN' });
  a.equal(row.clicks, 1);
});
test('T16 / one-shot approval is tied to form contents and document', async (t) => {
  const { page, s, task, row, broker, adapter } = await setup(t);
  await a.rejects(page.click('submit'), { code: 'APPROVAL_REQUIRED' });
  a.equal(s.state, 'review');
  a.equal(row.clicks, undefined);
  broker.approveAction(s, true);
  await task.waitForControl();
  row.formHash = 'edited';
  await a.rejects(page.click('submit'), { code: 'APPROVAL_REQUIRED' });
  a.equal(row.clicks, undefined);
  broker.approveAction(s, true);
  await task.waitForControl();
  await page.click('submit');
  a.equal(row.clicks, 1);
  a.equal(adapter.seen.at(-1).approved, true);
  await a.rejects(page.click('submit'), { code: 'APPROVAL_REQUIRED' });
});
test('T16 / identity mismatch pauses without yielding page contents', async (t) => {
  const { page, s, row, broker } = await setup(t, { identity: 'team-a' });
  row.identity = 'team-b';
  await a.rejects(page.snapshot(), { code: 'IDENTITY_MISMATCH' });
  a.equal(s.state, 'waiting');
  a.equal(s.reason, 'IDENTITY_MISMATCH');
  await a.rejects(broker.resume(s), { code: 'IDENTITY_MISMATCH' });
});
test('T16 / a network timeout is not a user verification challenge', async (t) => {
  const { page, s } = await setup(t);
  await a.rejects(page.goto(url + '/timeout'), { code: 'LOAD_TIMEOUT' });
  a.equal(s.state, 'running');
  a.equal(s.epoch, 1);
  a.equal(s.reason, '');
});
test('scope expiration and cleanup do not collect pinned or manually held spaces', async (t) => {
  const { s, broker, page } = await setup(t);
  s.until = Date.now() - 100;
  a.equal(s.state, 'running');
  await a.rejects(page.snapshot(), { code: 'LEASE_EXPIRED' });
  a.equal(s.state, 'cancelled');
  s.pinned = true;
  s.updated = 0;
  broker.sweep();
  a.ok(broker.spaces.has(s.id));
});

test('T25 / resource ceiling stops new background pages first; user tabs continue', async (t) => {
  const { broker, s } = await setup(t);
  for (let i = 1; i < 12; i++) await broker.newPage(s, { url });
  await a.rejects(broker.newPage(s, { url }), { code: 'TASK_TAB_LIMIT' });
  for (let i = 1; i < 8; i++) broker.addSpace({ name: 'Background ' + i, personal: false, allowed: [url] });
  a.throws(() => broker.addSpace({ name: 'Extra', personal: false, allowed: [url] }), { code: 'TASK_LIMIT' });
  const primary = broker.addSpace({ name: 'User' });
  await broker.newPage(primary, { url, openedBy: 'user' });
  a.equal(primary.pages.size, 1);
});
test('T05 / a committed confirmation URL is not a complete document; no automatic handback, prompt or second input', async (t) => {
  const { broker, s, p, adapter, page, task } = await setup(t);
  broker.manual(s);
  const old = s.epoch;
  p.url = url + '/verified';
  p.doc++;
  p.loading = true;
  p.loaded = false;
  await a.rejects(broker.resume(s), { code: 'PAGE_NOT_LOADED' });
  a.equal(s.epoch, old);
  a.equal(s.state, 'manual');
  p.loading = false;
  await a.rejects(broker.resume(s), { code: 'PAGE_NOT_LOADED' });
  p.loaded = true;
  await a.rejects(page.snapshot(), { code: 'CONTROL_LOST' });
  a.equal(s.state, 'manual');
  a.equal(adapter.calls.filter((c) => c === 'resume').length, 0);
  a.equal(p.events.history.filter((e) => e.state === 'waiting').length, 0);
  await broker.resume(s);
  await task.waitForControl();
  a.equal(s.state, 'running');
  a.equal(s.active, p.id);
  a.equal(adapter.calls.filter((c) => c === 'resume').length, 1);
  a.equal(adapter.calls.includes('click'), false);
});
test('T05 / incomplete load blocks return, and claims with outstanding verification remain paused', async (t) => {
  const { broker, s, p, row } = await setup(t);
  broker.manual(s);
  p.loading = true;
  await a.rejects(broker.resume(s), { code: 'PAGE_NOT_LOADED' });
  p.loading = false;
  p.loaded = true;
  row.sensitive = true;
  const { ticket } = await broker.call('second', {
    op: 'claimTaskSpace',
    spaceId: s.id,
    name: 'claim',
    allowed: [url],
  });
  await broker.decide(ticket, true);
  const grant = await broker.call('second', { op: 'ticket', ticket });
  a.equal(grant.state, 'waiting');
  a.equal(s.reason, 'HUMAN_REQUIRED');
  a.equal(grant.ownership.controlled, false);
});

test('T05 / pending tab construction cannot navigate after handoff, even if the person hands back immediately', async (t) => {
  const { broker, adapter, task, s } = await setup(t);
  const original = adapter.openTab.bind(adapter);
  let unblock;
  let entered;
  const started = new Promise((resolve) => (entered = resolve));
  const held = new Promise((resolve) => (unblock = resolve));
  adapter.openTab = async (...args) => {
    await original(...args);
    entered();
    await held;
  };
  const before = adapter.calls.filter((x) => x === 'navigate').length;
  const request = task.newPage(url + '/delayed');
  request.catch(() => {});
  await started;
  broker.manual(s);
  await broker.resume(s);
  unblock();
  await a.rejects(request, { code: 'CONTROL_LOST' });
  a.equal(adapter.calls.filter((x) => x === 'navigate').length, before);
  a.equal(s.pages.size, 1);
});
test('T12 / only an already visible informational alert may unblock a busy page lane', async (t) => {
  const { broker, adapter, p, page } = await setup(t);
  let unblock;
  let entered;
  const started = new Promise((resolve) => (entered = resolve));
  const held = new Promise((resolve) => (unblock = resolve));
  adapter.before = async ({ op }) => {
    if (op === 'click') {
      p.dialog = { type: 'alert', message: 'fixture', origin: url };
      entered();
      await held;
    }
    if (op === 'acceptDialog') {
      p.dialog = null;
      unblock();
    }
  };
  const click = page.click('#info');
  await started;
  const follow = page.fill('#after', 'later');
  const accepted = page.acceptDialog();
  const outcome = await Promise.race([accepted.then(() => true), sleep(500).then(() => false)]);
  unblock();
  await Promise.all([accepted, click, follow]);
  a.equal(outcome, true);
  a.deepEqual(
    adapter.seen.filter((x) => x.kind).map((x) => x.kind),
    ['acceptDialog', 'click', 'fill']
  );
  a.equal(broker.queues.count, 0);
  await a.rejects(page.dismissDialog(), { code: 'NO_DIALOG' });
  p.dialog = { type: 'confirm', message: 'requires person', origin: url };
  await a.rejects(page.acceptDialog(), { code: 'HUMAN_REQUIRED' });
});
test('T12 / a replaced prompt cannot receive the queued response intended for its predecessor', async (t) => {
  const { adapter, p, page } = await setup(t);
  p.dialog = { type: 'alert', message: 'first', origin: url };
  const original = adapter.inspect.bind(adapter);
  adapter.inspect = async (...args) => {
    const result = await original(...args);
    p.dialog = { type: 'alert', message: 'new', origin: url };
    return result;
  };
  await a.rejects(page.acceptDialog(), { code: 'NO_DIALOG' });
  a.equal(adapter.calls.includes('acceptDialog'), false);
  a.equal(p.dialog.message, 'new');
});
test('T17 / reuse accepts only the task id and token; a handle cannot redefine the requested operation', async () => {
  const requests = [];
  const client = new Client(async (row) => {
    requests.push(row);
    return { ...row, name: 'fixture', ownership: { epoch: 1 } };
  });
  const task = await client.useTaskSpace({ spaceId: 'test', token: 'local-only', op: 'cancel', requestId: 'bad' });
  a.deepEqual(requests, [{ op: 'useTaskSpace', spaceId: 'test', token: 'local-only' }]);
  a.equal(task.spaceId, 'test');
  await a.rejects(client.useTaskSpace({ spaceId: 'test' }), { code: 'BAD_HANDLE' });
  a.equal(requests.length, 1);
});
test('T08 / eight long independent queues drain without starvation, including one rejection per lane', async () => {
  const { Queues } = require('../packages/broker/queue.cjs');
  const q = new Queues();
  const n = 8;
  const depth = 96;
  const order = Array.from({ length: n }, () => []);
  const busy = new Set();
  const results = [];
  let maxBusy = 0;
  let free;
  const gate = new Promise((resolve) => (free = resolve));
  for (let i = 0; i < depth; i++)
    for (let lane = 0; lane < n; lane++) {
      const task = q.schedule('lane:' + lane, async () => {
        a.equal(busy.has(lane), false);
        busy.add(lane);
        maxBusy = Math.max(maxBusy, busy.size);
        try {
          order[lane].push(i);
          if (i === 0) await gate;
          if (i % 15 === 0) await new Promise((resolve) => setImmediate(resolve));
          if (i === 35) throw Error('fixture rejection');
          return i;
        } finally {
          busy.delete(lane);
        }
      });
      results.push(
        task.then(
          (value) => ({ value }),
          (e) => ({ error: e.message })
        )
      );
    }
  await new Promise((resolve) => setImmediate(resolve));
  a.equal(q.count, 8);
  a.equal(busy.size, 8);
  free();
  const done = await Promise.all(results);
  a.equal(maxBusy, n);
  a.equal(busy.size, 0);
  a.equal(q.count, 0);
  a.equal(done.filter((x) => x.error === 'fixture rejection').length, n);
  a.equal(done.filter((x) => x.value !== undefined).length, n * (depth - 1));
  for (const values of order)
    a.deepEqual(
      values,
      Array.from({ length: depth }, (_, i) => i)
    );
});
