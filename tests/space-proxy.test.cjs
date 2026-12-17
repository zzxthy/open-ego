'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { proxyAddress } = require('../packages/policy/proxy.cjs');
const { writeProfileProxy } = require('../engines/camoucat/proxy.cjs');
const { PersonalSpaces } = require('../engines/camoucat/spaces.cjs');
const { Store } = require('../packages/storage/index.cjs');
const { Broker } = require('../packages/broker/index.cjs');
const { FakeBrowser } = require('./fake-browser.cjs');

test('Proxy endpoint normalization, unsupported inputs, SSRF protection, and credentials', () => {
  a.equal(proxyAddress(' 192.0.2.10:8080 '), 'http://192.0.2.10:8080');
  a.equal(proxyAddress('SOCKS5://[::1]:9090/', { allowPrivate: true }), 'socks5://[::1]:9090');
  a.equal(proxyAddress('HTTP://A.test:80'), 'http://a.test:80');
  a.equal(proxyAddress(''), '');
  for (const value of [
    null,
    {},
    'x',
    'http://foo',
    'example.net:0',
    'host:65536',
    'host:1#fragment',
    'http://name:secret@foo:1',
    'host:8080/path',
    'http://bad:8080\nuser_pref("x",true)',
    'file://a:1',
    '999.10.2.1:80',
    'socks5://[wrong]:80',
  ]) {
    a.throws(() => proxyAddress(value), { code: 'INVALID_PROXY' });
  }
});

test('Proxy writes affect one profile and preserve unrelated preferences', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-settings-'));
  const file = path.join(dir, 'user.js');
  t.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  const original = 'user_pref("browser.startup.page", 1);\n';
  fs.writeFileSync(file, original);
  writeProfileProxy(dir, '');
  a.equal(fs.readFileSync(file, 'utf8'), original);
  for (const proxy of ['127.0.0.1:8080', 'socks5://proxy.test:3300', '']) {
    writeProfileProxy(dir, proxy);
    const data = fs.readFileSync(file, 'utf8');
    writeProfileProxy(dir, proxy);
    a.equal(fs.readFileSync(file, 'utf8'), data);
    a.ok(data.startsWith(original));
    a.equal(data.match(/network.proxy.type/g).length, 1);
    if (!proxy) {
      a.doesNotMatch(data, /proxy\.test|8080|3300/);
      a.match(data, /proxy.type", 5/);
    }
  }
});

test('Per-space persistence survives rename, coexisting spaces and a broker claim', async (t) => {
  const store = new Store();
  const b = new Broker(store, new FakeBrowser(), { allowPrivateProxy: true });
  t.after(() => {
    b.shutdown();
    store.close();
  });
  const personal = new PersonalSpaces(store, '', false);
  const key = personal.change('create', null, { name: 'Team A', proxy: '127.0.0.1:8000' });
  personal.change('proxy', 'home', 'socks5://127.0.0.1:8001');
  personal.change('rename', key, 'Team B');
  const rows = new PersonalSpaces(store, '', false).list();
  a.equal(rows.find((r) => r.id === key).proxy, 'http://127.0.0.1:8000');
  a.equal(rows.find((r) => r.id === 'home').proxy, 'socks5://127.0.0.1:8001');
  const req = { name: 'Task', allowed: ['http://space.test'], proxy: '127.0.0.1:8181' };
  const { ticket } = b.request('A', req);
  await b.decide(ticket, true);
  const grant = b.ticket('A', ticket);
  a.equal(b.getSpace(grant.spaceId).proxy, 'http://127.0.0.1:8181');
  a.throws(() => b.request('B', { ...req, claim: grant.spaceId, proxy: '127.0.0.1:3000' }), { code: 'PROXY_LOCKED' });
  a.ok(!JSON.stringify(grant).includes('8181'));
});
