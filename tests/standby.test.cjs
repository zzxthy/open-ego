'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Standby } = require('../engines/camoucat/standby.cjs');
function fake() {
  let closed = false;
  const browser = new EventEmitter();
  browser.isConnected = () => !closed;
  browser.close = async () => {
    closed = true;
    browser.emit('disconnected');
  };
  return browser;
}
test('low physical or commit headroom frees only the spare, with hysteresis', async () => {
  const events = [];
  const pool = new Standby(
    (s) => events.push(s),
    () => true,
    true
  );
  let launches = 0;
  pool.launch = async () => {
    launches++;
    return fake();
  };
  pool.memory(12000, 1600);
  a.equal(pool.state, 'limited');
  a.equal(launches, 0);
  pool.memory(3500, 6000);
  const spare = await pool.slot.ready;
  pool.memory(3500, 6000);
  a.equal(launches, 1);
  pool.memory(1400, 6000);
  await pool.releasing;
  a.equal(spare.isConnected(), false);
  a.equal(pool.state, 'limited');
  pool.memory(2300, 4000);
  a.equal(launches, 1);
  pool.memory(8000, 9000);
  const second = await pool.slot.ready;
  pool.memory(8000, 2800);
  await pool.releasing;
  a.equal(second.isConnected(), false);
  a.equal(launches, 2);
  pool.enabled = false;
  pool.memory(10000, 12000);
  a.equal(pool.state, 'off');
  a.equal(pool.slot, null);
  await pool.close();
  a.equal(launches, 2);
});
test('running tasks own distinct browsers and survive low-memory signals', async () => {
  let idle = true;
  const pool = new Standby(
    () => {},
    () => idle,
    true
  );
  pool.launch = async () => fake();
  pool.memory(8000, 12000);
  const spare = await pool.slot.ready;
  idle = false;
  const [first, second] = await Promise.all([pool.take(), pool.take()]);
  a.equal(first, spare);
  a.notEqual(first, second);
  a.equal(pool.slot, null);
  pool.memory(12, 200);
  await pool.close();
  a.ok(first.isConnected() && second.isConnected());
  await first.close();
  await second.close();
});
test('exit or memory pressure during launch disposes the late browser exactly once', async () => {
  const launch = Promise.withResolvers();
  const pool = new Standby(
    () => {},
    () => true,
    true
  );
  pool.launch = () => launch.promise;
  pool.memory(9000, 9000);
  const browser = fake();
  let count = 0;
  browser.on('disconnected', () => count++);
  pool.memory(400, 400);
  const closing = pool.close();
  launch.resolve(browser);
  await closing;
  a.equal(count, 1);
  a.equal(pool.slot, null);
});
