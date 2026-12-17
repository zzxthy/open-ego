'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { proxyAddress, classifyHost, LOOPBACK_BYPASS } = require('../packages/policy/proxy.cjs');
const { LocalPipe, sign, pipeAddress, isValidEndpoint } = require('../packages/broker/pipe.cjs');
const { Files } = require('../packages/broker/files.cjs');
const { Broker } = require('../packages/broker/index.cjs');
const { Store } = require('../packages/storage/index.cjs');
const { Logger } = require('../packages/storage/logger.cjs');
const { writeSecretJson, readSecretJson } = require('../packages/storage/dpapi.cjs');
const { probe } = require('../packages/observe/probe.cjs');
const { id } = require('../packages/policy/index.cjs');
const { FakeBrowser } = require('./fake-browser.cjs');

function mktemp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-ego-sec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Security F-06: proxyAddress blocks cloud metadata/0.0.0.0 always and private/loopback for agents', () => {
  // Always forbidden even when allowPrivate: true
  for (const addr of [
    '169.254.169.254:80',
    'http://169.254.169.254:8080',
    '0.0.0.0:8080',
    'socks5://[::]:1080',
    'http://[fe80::1]:8080',
    'http://metadata.google.internal:80',
    'http://[::ffff:a9fe:a9fe]:80',
  ]) {
    a.throws(() => proxyAddress(addr), { code: 'PROXY_PRIVATE_DENIED' });
    a.throws(() => proxyAddress(addr, { allowPrivate: true }), { code: 'PROXY_PRIVATE_DENIED' });
  }
  a.throws(() => proxyAddress('http://[::ffff:169.254.169.254]:80'), { code: 'INVALID_PROXY' });

  // Private/loopback blocked by default (agent requests)
  for (const addr of [
    '127.0.0.1:11434',
    'http://127.0.0.2:8080',
    'socks5://[::1]:1080',
    'http://[::ffff:7f00:1]:8080',
    'http://localhost:7890',
    'http://api.localhost:8080',
    'http://10.0.0.1:8080',
    'http://172.16.0.1:8080',
    'http://192.168.1.1:8080',
    'http://[fd00::1]:8080',
  ]) {
    a.throws(() => proxyAddress(addr), { code: 'PROXY_PRIVATE_DENIED' });
    a.ok(proxyAddress(addr, { allowPrivate: true }).includes(':'));
  }

  // Public RFC 5737 / routable proxies are accepted
  a.equal(proxyAddress('192.0.2.10:8080'), 'http://192.0.2.10:8080');
  a.equal(proxyAddress('socks5://198.51.100.5:1080'), 'socks5://198.51.100.5:1080');
  a.equal(classifyHost('127.0.0.1'), 'private');
  a.equal(classifyHost('169.254.169.254'), 'forbidden');
  a.equal(classifyHost('192.0.2.10'), 'public');
  a.match(LOOPBACK_BYPASS, /127\.0\.0\.0\/8/);
  a.match(LOOPBACK_BYPASS, /\*\.localhost/);
});

test('Security F-06: Broker.request denies agent SSRF proxy by default', (t) => {
  const store = new Store();
  const broker = new Broker(store, new FakeBrowser());
  t.after(() => {
    broker.shutdown();
    store.close();
  });
  a.throws(
    () =>
      broker.request('agent1', {
        name: 'SSRF attempt',
        allowed: ['https://example.org'],
        proxy: 'http://127.0.0.1:11434',
      }),
    { code: 'PROXY_PRIVATE_DENIED' }
  );
  const ok = broker.request('agent1', {
    name: 'Public proxy',
    allowed: ['https://example.org'],
    proxy: 'http://192.0.2.10:8080',
  });
  a.ok(ok.ticket.startsWith('rq_'));
});

test('Security F-03: explicitHandoff never bypasses confirm dialog gate, resume protected check, or wait protected check', async (t) => {
  const adapter = new FakeBrowser();
  adapter.explicitHandoff = true;
  const store = new Store();
  const broker = new Broker(store, adapter);
  t.after(() => {
    broker.shutdown();
    store.close();
  });
  const s = broker.addSpace({
    name: 'ExplicitTask',
    owner: 'agent',
    personal: false,
    allowed: ['https://owned.example'],
    capabilities: ['read', 'interact'],
  });
  const p = await broker.newPage(s, { url: 'https://owned.example' });

  // confirm dialog must still be blocked for acceptDialog even in explicitHandoff mode
  p.dialog = { type: 'confirm', message: 'Delete everything?', origin: 'https://owned.example' };
  await a.rejects(
    broker.call('agent', {
      spaceId: s.id,
      token: s.token,
      epoch: s.epoch,
      op: 'acceptDialog',
      page: p.label,
      requestId: id('req_'),
    }),
    { code: 'HUMAN_REQUIRED' }
  );
  p.dialog = null;

  // Protected page must still block waitForSelector and resume even under explicitHandoff
  adapter.data.get(p.id).protected = true;
  await a.rejects(
    broker.call('agent', {
      spaceId: s.id,
      token: s.token,
      epoch: s.epoch,
      op: 'waitForSelector',
      page: p.label,
      args: { target: '#ok', timeout: 200 },
    }),
    { code: 'HUMAN_REQUIRED' }
  );
  broker.manual(s);
  await a.rejects(broker.resume(s), { code: 'HUMAN_REQUIRED' });
});

test('Security F-07: LocalPipe locks out brute-force pairing attempts and rejects non-integer timestamps', async () => {
  const gate = {
    profile: () => true,
    clients: new Map(),
    spaces: new Map(),
    emit() {},
    call: async () => 'ok',
  };
  const pipe = new LocalPipe(gate, 'unit-test');
  const pin = pipe.issue('default');
  for (let i = 0; i < 4; i++) {
    a.throws(() => pipe.pair('oe_wrong_code_0000' + i, 'attacker'), { code: 'INVALID_PAIRING' });
  }
  // 5th failure triggers lockout and invalidates active pins
  a.throws(() => pipe.pair('oe_wrong_code_00005', 'attacker'), { code: 'PAIRING_LOCKED' });
  a.throws(() => pipe.pair(pin.code, 'legit'), { code: 'PAIRING_LOCKED' });

  // Reset lockout and test non-integer timestamp rejection
  pipe.pairLockedUntil = 0;
  const fresh = pipe.issue('default');
  const session = pipe.pair(fresh.code, 'legit');
  const badBody = { timestamp: String(Date.now()), nonce: id(), request: { op: 'profiles' } };
  await a.rejects(pipe.accept({ client: session.client, auth: sign(session.secret, badBody), body: badBody }), {
    code: 'STALE_REQUEST',
  });
});

test('Security F-07: claimTaskSpace clears prior event history and isolates files by owner; release hides unshared user pages', async (t) => {
  const dir = mktemp(t);
  const files = new Files(dir);
  const store = new Store();
  const adapter = new FakeBrowser();
  const broker = new Broker(store, adapter);
  t.after(() => {
    broker.shutdown();
    store.close();
  });

  const s = broker.addSpace({
    name: 'Shared',
    owner: 'agentA',
    personal: false,
    allowed: ['https://owned.example'],
    capabilities: ['read', 'files'],
  });
  const p = await broker.newPage(s, { url: 'https://owned.example' });
  p.events.emit('download', { id: 'file_secret' });
  const artifact = files.allocate(s, p, 'secret.txt', 'https://owned.example/secret');
  fs.writeFileSync(artifact.path, 'top secret');
  await files.complete(artifact);
  a.equal(files.get(artifact.id, s, p).id, artifact.id);

  // User opens an unshared tab during manual control
  broker.manual(s);
  const userTab = await broker.newPage(s, { url: 'https://owned.example/private', openedBy: 'user' });
  await broker.resume(s);

  // release on unshared user page must return PAGE_NOT_FOUND (same as nonexistent page, no existence oracle)
  await a.rejects(
    broker.call('agentA', { spaceId: s.id, token: s.token, epoch: s.epoch, op: 'release', page: userTab.label }),
    { code: 'PAGE_NOT_FOUND' }
  );

  // Agent B claims the task
  const { ticket } = broker.request('agentB', {
    name: 'Shared',
    allowed: ['https://owned.example'],
    capabilities: ['read', 'files'],
    claim: s.id,
  });
  await broker.decide(ticket, true);
  const grantB = broker.ticket('agentB', ticket);
  const eventsB = await broker.call('agentB', {
    spaceId: grantB.spaceId,
    token: grantB.token,
    epoch: grantB.ownership.epoch,
    op: 'events',
    page: p.label,
    args: { after: 0 },
  });
  // Agent A's prior download event must not leak to Agent B
  a.equal(
    eventsB.some((e) => e.type === 'download'),
    false
  );
  // Agent A's artifact is no longer accessible to Agent B
  a.throws(() => files.get(artifact.id, s, p), { code: 'FILE_DENIED' });
});

test('Security F-05: probe CSS validator rejects blind attribute exfiltration selectors in evaluate(count)', () => {
  // Build a minimal DOM stub to verify probe's selector rejection directly in Node
  const origDoc = globalThis.document;
  const origInnerH = globalThis.innerHeight;
  const origInnerW = globalThis.innerWidth;
  const origStyle = globalThis.getComputedStyle;
  try {
    globalThis.innerHeight = 800;
    globalThis.innerWidth = 1200;
    globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
    globalThis.document = {
      readyState: 'complete',
      activeElement: null,
      body: { innerText: 'hello' },
      documentElement: { scrollHeight: 800 },
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    for (const malicious of [
      'a[href^="https://secret"]',
      'input[value*="csrf"]',
      'input[\\76 alue="a"]',
      'div:has(input[type=hidden])',
      'a[href="https://owned.example/?tok=1"]',
      '[data-token="abc"]',
      'a:visited',
    ]) {
      const res = probe({ op: 'extract', extractor: 'count', css: malicious, explicitHandoff: true });
      a.equal(res.ok, false, `Expected selector to be rejected: ${malicious}`);
      a.equal(res.error, 'INVALID_SELECTOR');
    }
    const safeRes = probe({ op: 'extract', extractor: 'count', css: 'table tr', explicitHandoff: true });
    a.equal(safeRes.ok, true);
    a.equal(safeRes.value, 0);
  } finally {
    globalThis.document = origDoc;
    globalThis.innerHeight = origInnerH;
    globalThis.innerWidth = origInnerW;
    globalThis.getComputedStyle = origStyle;
  }
});

test('Security F-10: Files enforces download size limit, artifact cap, and space disposal', async (t) => {
  const dir = mktemp(t);
  const files = new Files(dir, { maxDownloadBytes: 10, maxArtifactsPerSpace: 2 });
  const s = { id: 's1', owner: 'owner1' };
  const p = { id: 'p1', label: 'p1' };

  const big = files.allocate(s, p, 'big.bin');
  fs.writeFileSync(big.path, '0123456789ABCDEF');
  await a.rejects(files.complete(big), { code: 'DOWNLOAD_TOO_LARGE' });
  big.status = 'failed';
  files.delete(big);

  const e1 = files.allocate(s, p, 'a.txt');
  fs.writeFileSync(e1.path, 'ok');
  await files.complete(e1);
  const e2 = files.allocate(s, p, 'b.txt');
  fs.writeFileSync(e2.path, 'ok');
  await files.complete(e2);
  a.throws(() => files.allocate(s, p, 'c.txt'), { code: 'ARTIFACT_LIMIT' });

  const removed = files.disposeSpace('s1');
  a.equal(removed, 2);
  a.equal(files.entries.size, 0);
  a.equal(fs.readdirSync(dir).length, 0);
});

test('Security F-07 & Observability: DPAPI secret storage encrypts on Windows and Logger redacts + rotates', (t) => {
  const dir = mktemp(t);
  const secretFile = path.join(dir, 'client.json');
  const payload = { credentials: { client: 'c1', secret: 'super-secret-value-123456' }, handles: {} };
  writeSecretJson(secretFile, payload);
  const rawOnDisk = fs.readFileSync(secretFile, 'utf8');
  if (process.platform === 'win32') {
    a.match(rawOnDisk, /"format":"dpapi-v1"/);
    a.equal(rawOnDisk.includes('super-secret-value-123456'), false);
  }
  a.deepEqual(readSecretJson(secretFile), payload);

  const logger = new Logger(dir, { maxBytes: 256, maxRotations: 2, component: 'test' });
  for (let i = 0; i < 6; i++) {
    logger.info('event.' + i, { token: 'leaked-token', detail: 'user@example.org password=mysecret' });
  }
  const logFile = path.join(dir, 'logs', 'open-ego.jsonl');
  const content = fs.readFileSync(logFile, 'utf8');
  a.equal(content.includes('leaked-token'), false);
  a.equal(content.includes('user@example.org'), false);
  a.equal(content.includes('mysecret'), false);
  a.ok(fs.existsSync(logFile + '.1'));
});

test('Cross-platform IPC endpoint addressing supports both Windows Named Pipes and POSIX Unix sockets', () => {
  const winAddr = pipeAddress('AbCdEfGhIjKlMnOp', 'C:\\tmp', 'win32');
  a.equal(isValidEndpoint(winAddr, 'win32'), true);
  a.equal(isValidEndpoint('\\\\.\\pipe\\evil', 'win32'), false);

  const posixAddr = pipeAddress('AbCdEfGhIjKlMnOp', '/tmp/open-ego', 'linux');
  a.equal(isValidEndpoint(posixAddr, 'linux'), true);
  a.equal(isValidEndpoint('relative.sock', 'linux'), false);
});
