'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const { Client, TaskSpace } = require('../packages/sdk/index.cjs');
const { Store } = require('../packages/storage/index.cjs');
const { Broker } = require('../packages/broker/index.cjs');
const { FakeBrowser } = require('./fake-browser.cjs');
const { fault } = require('../packages/policy/index.cjs');

test('Same-page addressed actions and round-end status are independent of the foreground and do not expose tokens', async (t) => {
  const adapter = new FakeBrowser();
  const store = new Store();
  const broker = new Broker(store, adapter);
  t.after(() => {
    broker.shutdown();
    store.close();
  });
  const user = broker.addSpace({ name: 'Foreground' });
  const space = broker.addSpace({
    name: 'A',
    owner: 'unit',
    personal: false,
    allowed: ['https://owned.example'],
    capabilities: ['navigate'],
  });
  const client = new Client((r) => broker.call('unit', r));
  const task = await client.useTaskSpace({ spaceId: space.id, token: space.token });
  const pages = [];
  for (let i = 1; i <= 5; i++) pages.push(await task.newPage('https://owned.example'));
  a.equal(pages[3].advice, undefined);
  a.equal(pages[4].advice, 'REUSE_OPEN_PAGES');
  const page = await client.page(task.handle(), 'p4');
  a.equal(page.label, 'p4');
  a.equal(page.targetId, pages[3].targetId);
  await a.rejects(client.page(task.handle(), 'p0'), { code: 'PAGE_NOT_FOUND' });
  a.equal(broker.active, user.id);
  a.equal(space.active, pages[0].targetId);
  const statuses = [];
  await task.round(
    async () => page.title(),
    (s) => statuses.push(s)
  );
  await task.handOff();
  await a.rejects(
    task.round(
      async () => page.title(),
      (s) => statuses.push(s)
    ),
    { code: 'CONTROL_LOST' }
  );
  a.deepEqual(
    statuses.map((x) => x.state),
    ['running', 'waiting']
  );
  a.equal(JSON.stringify(statuses).includes(space.token), false);
  await broker.resume(space);
  await task.waitForControl();
  await task.finish();
  a.equal((await task.roundStatus()).state, 'finished');
});

test('An unreachable scheduler, alien status or expired token never masquerades as completion', async () => {
  for (const rpc of [
    () => new Promise(() => {}),
    () => Promise.reject(fault('ACCESS_DENIED')),
    async () => ({ spaceId: 'other', state: 'finished' }),
  ]) {
    const task = new TaskSpace(new Client(rpc), {
      spaceId: 's1',
      token: 'synthetic',
      ownership: { epoch: 4 },
    });
    const st = await task.roundStatus(10);
    a.equal(st.spaceId, 's1');
    a.equal(st.state, 'unknown');
  }
});

test('Read timeout has one bounded retry, rechecks identity, and cannot restart on revoked control', async (t) => {
  const adapter = new FakeBrowser();
  const store = new Store();
  const broker = new Broker(store, adapter);
  t.after(() => {
    broker.shutdown();
    store.close();
  });
  const s = broker.addSpace({
    name: 'T',
    owner: 'fake',
    identity: 'team-a',
    personal: false,
    allowed: ['https://owned.example'],
  });
  const p = await broker.newPage(s, { url: 'https://owned.example' });
  const client = new Client((r) => broker.call('fake', r));
  const task = await client.useTaskSpace({ spaceId: s.id, token: s.token });
  let reads = 0;
  adapter.snapshot = async () => {
    reads++;
    adapter.data.get(p.id).identity = 'team-b';
    throw Object.assign(fault('UNOBSERVABLE'), { observationTimedOut: true });
  };
  await a.rejects(task.page().snapshot(), { code: 'IDENTITY_MISMATCH' });
  a.equal(reads, 1);
  a.equal(s.state, 'waiting');
  a.equal(p.events.history.filter((x) => x.type === 'observation.retry').length, 1);
});
