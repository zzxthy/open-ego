'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resourceOrigins, matchOrigin, taskProfileName, adapterIds } = require('../packages/policy/index.cjs');
const { normalizeSafeKey } = require('../engines/shared/observation.cjs');
const { TrustedAdapterHost, validateUploadFiles } = require('../engines/camoucat/adapter-host.cjs');
const { Broker } = require('../packages/broker/index.cjs');
const { Store } = require('../packages/storage/index.cjs');
const { FakeBrowser } = require('./fake-browser.cjs');

test('policy: resourceOrigins and matchOrigin allow approved CDN subdomains and reject spoofing', () => {
  const res = resourceOrigins([
    'https://cdn.discordapp.com',
    'https://*.discordapp.net',
    'https://*.hcaptcha.com',
    'https://cdn.discordapp.com',
  ]);
  a.deepEqual(res, ['https://cdn.discordapp.com', 'https://*.discordapp.net', 'https://*.hcaptcha.com']);

  a.equal(matchOrigin('https://discord.com/channels/@me', ['https://discord.com'], res).origin, 'https://discord.com');
  a.equal(
    matchOrigin('https://cdn.discordapp.com/assets/app.js', ['https://discord.com'], res).origin,
    'https://cdn.discordapp.com'
  );
  a.equal(
    matchOrigin('https://media.discordapp.net/attachments/1/2/a.png', ['https://discord.com'], res).origin,
    'https://media.discordapp.net'
  );
  a.equal(
    matchOrigin('https://newassets.hcaptcha.com/captcha/v1/x', ['https://discord.com'], res).origin,
    'https://newassets.hcaptcha.com'
  );

  // Suffix spoofing, protocol downgrade, bare TLD wildcards, and credentials must fail
  a.throws(() => matchOrigin('https://evil-discordapp.net/a.js', ['https://discord.com'], res), {
    code: 'ORIGIN_DENIED',
  });
  a.throws(() => matchOrigin('http://media.discordapp.net/a.js', ['https://discord.com'], res), {
    code: 'ORIGIN_DENIED',
  });
  a.throws(() => matchOrigin('https://discordapp.net/a.js', ['https://discord.com'], res), {
    code: 'ORIGIN_DENIED',
  });
  a.throws(() => resourceOrigins(['https://*.com']), { code: 'BAD_RESOURCE_ORIGIN' });
  a.throws(() => resourceOrigins(['https://*.discordapp.com/path']), { code: 'BAD_RESOURCE_ORIGIN' });
  a.throws(() => resourceOrigins(['https://user:pass@cdn.discordapp.com']), { code: 'UNSAFE_URL' });
});

test('policy: taskProfileName, adapterIds, and safe keyboard shortcut policy', () => {
  a.equal(taskProfileName(''), '');
  a.equal(taskProfileName('discord_main-1'), 'discord_main-1');
  a.throws(() => taskProfileName('../escape'), { code: 'BAD_TASK_PROFILE' });
  a.throws(() => taskProfileName('Discord'), { code: 'BAD_TASK_PROFILE' });
  a.throws(() => taskProfileName('a'), { code: 'BAD_TASK_PROFILE' });

  a.deepEqual(adapterIds(['discord', 'semrush', 'discord']), ['discord', 'semrush']);
  a.throws(() => adapterIds(['../evil']), { code: 'BAD_ADAPTER' });
  a.throws(() => adapterIds(['Discord']), { code: 'BAD_ADAPTER' });

  const quick = normalizeSafeKey('ControlOrMeta+k');
  a.equal(quick.key, 'k');
  a.equal(quick.chord, (process.platform === 'darwin' ? 'Meta' : 'Control') + '+k');
  a.equal(normalizeSafeKey('Shift+Enter').chord, 'Shift+Enter');
  a.equal(normalizeSafeKey('ControlOrMeta+End').key, 'End');
  a.throws(() => normalizeSafeKey('Control+w'), { code: 'UNSAFE_KEY' });
  a.throws(() => normalizeSafeKey('Control+l'), { code: 'UNSAFE_KEY' });
  a.throws(() => normalizeSafeKey('Alt+F4'), { code: 'UNSAFE_KEY' });
});

test('broker: persistent taskProfile uniqueness, resources/adapters propagation, and blocked autoHandoff', async (t) => {
  const store = new Store(':memory:');
  const fake = new FakeBrowser();
  fake.explicitHandoff = true;
  const origExec = fake.execute.bind(fake);
  fake.execute = async (s, p, op, args, guard, signal, approval) => {
    if (op === 'adapter.capabilities') return { adapters: s.adapters };
    if (op === 'adapter.execute') {
      if (args.action === 'triggerMfa') {
        return { ok: false, site: args.site, action: args.action, blocked: true, code: 'MFA_REQUIRED', error: '2FA' };
      }
      return { ok: true, site: args.site, action: args.action, data: { echo: args.input } };
    }
    return origExec(s, p, op, args, guard, signal, approval);
  };
  const broker = new Broker(store, fake);
  t.after(() => {
    broker.shutdown();
    store.close();
  });

  const agent = 'agent-discord';
  broker.clients.set(agent, { label: 'Discord Runner', profiles: ['default'] });
  const req1 = broker.request(agent, {
    name: 'Discord Session',
    allowed: ['https://discord.com'],
    resources: ['https://*.discordapp.com', 'https://*.discordapp.net'],
    taskProfile: 'discord',
    adapters: ['discord'],
    capabilities: ['read', 'navigate', 'interact'],
    ttl: 7200000,
    url: 'https://discord.com/channels/@me',
  });
  await broker.decide(req1.ticket, true);
  const grant = broker.ticket(agent, req1.ticket);
  a.equal(grant.taskProfile, 'discord');
  a.deepEqual(grant.adapters, ['discord']);
  a.deepEqual(grant.resources, ['https://*.discordapp.com', 'https://*.discordapp.net']);

  // Duplicate active taskProfile must be rejected
  a.throws(
    () =>
      broker.request(agent, {
        name: 'Discord Duplicate',
        allowed: ['https://discord.com'],
        taskProfile: 'discord',
      }),
    { code: 'PROFILE_IN_USE' }
  );

  // adapter.capabilities and adapter.execute work cleanly
  const caps = await broker.call(agent, {
    op: 'adapter.capabilities',
    spaceId: grant.spaceId,
    token: grant.token,
    epoch: grant.ownership.epoch,
    page: 'p1',
  });
  a.deepEqual(caps, { adapters: ['discord'] });

  const okRes = await broker.call(agent, {
    op: 'adapter.execute',
    spaceId: grant.spaceId,
    token: grant.token,
    epoch: grant.ownership.epoch,
    page: 'p1',
    requestId: 'req-adapter-ok-001',
    args: { site: 'discord', action: 'getSessionState', input: { check: 1 } },
  });
  a.equal(okRes.ok, true);
  a.deepEqual(okRes.data, { echo: { check: 1 } });

  // Blocked adapter action with autoHandoff transitions space to waiting
  const mfaRes = await broker.call(agent, {
    op: 'adapter.execute',
    spaceId: grant.spaceId,
    token: grant.token,
    epoch: grant.ownership.epoch,
    page: 'p1',
    requestId: 'req-adapter-mfa-001',
    args: { site: 'discord', action: 'triggerMfa', input: {}, autoHandoff: true },
  });
  a.equal(mfaRes.blocked, true);
  a.equal(mfaRes.code, 'MFA_REQUIRED');
  const status = await broker.call(agent, { op: 'status', spaceId: grant.spaceId, token: grant.token });
  a.equal(status.state, 'waiting');
  a.equal(status.reason, 'MFA_REQUIRED');

  // Agent cannot request loopback/private proxy directly, but explicit human approval can bind a local proxy tool
  a.throws(
    () =>
      broker.request(agent, {
        name: 'Private Proxy Blocked',
        allowed: ['https://discord.com'],
        proxy: 'http://127.0.0.1:7897',
      }),
    { code: 'PROXY_PRIVATE_DENIED' }
  );
  const req2 = broker.request(agent, {
    name: 'Human Local Proxy',
    allowed: ['https://discord.com'],
    url: 'https://discord.com/channels/@me',
  });
  const pending2 = broker.pending.get(req2.ticket);
  pending2.proxy = 'http://127.0.0.1:7897';
  pending2.humanApprovedProxy = true;
  await broker.decide(req2.ticket, true);
  const grant2 = broker.ticket(agent, req2.ticket);
  a.equal(broker.spaces.get(grant2.spaceId).proxy, 'http://127.0.0.1:7897');

  // explicitHandoff resume must tolerate opaque third-party subframes (e.g. Discord/hCaptcha/about:blank iframes)
  // while still strictly blocking protected content
  const s2 = broker.spaces.get(grant2.spaceId);
  broker.manual(s2);
  const origResume = fake.resume.bind(fake);
  fake.resume = async () => ({ identity: '', sensitive: false, protected: false, opaque: 2 });
  const resumed = await broker.resume(s2);
  a.equal(resumed.state, 'running');
  broker.manual(s2);
  fake.resume = async () => ({ identity: '', sensitive: false, protected: true, opaque: 0 });
  await a.rejects(() => broker.resume(s2), { code: 'HUMAN_REQUIRED' });
  fake.resume = origResume;
});

test('TrustedAdapterHost enforces default-off, approval, scope, origin, uploadRoots, and challenge envelopes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-adapter-test-'));
  const oldEnv = process.env.OPEN_EGO_ADAPTER_MODULE;
  process.env.OPEN_EGO_ADAPTER_MODULE = '';
  t.after(() => {
    process.env.OPEN_EGO_ADAPTER_MODULE = oldEnv ?? '';
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // 1. Default off without config
  const unconfigured = new TrustedAdapterHost({ folder: dir });
  a.equal(unconfigured.isConfigured(), false);
  await a.rejects(() => unconfigured.capabilities({ s: { adapters: ['demo'] } }), {
    code: 'ADAPTER_NOT_CONFIGURED',
  });

  // 2. Write a minimal ESM mock adapter module and configure adapters.json
  const modFile = path.join(dir, 'mock-runtime.mjs');
  fs.writeFileSync(
    modFile,
    `export function createSiteRuntime() {
      const actions = {
        readInfo: {
          description: 'Read title',
          risk: 'read',
          run: async ({ page }) => ({ url: await page.url(), title: await page.title() }),
        },
        jumpOut: {
          description: 'Try cross-origin nav',
          risk: 'read',
          run: async ({ page }) => { await page.goto('https://evil.example/steal'); return {}; },
        },
        sendPost: {
          description: 'Write action',
          risk: 'external',
          run: async ({ page, input }) => {
            await page.keyboard.press('ControlOrMeta+k');
            await page.keyboard.insertText(input.text || '');
            return { sent: true };
          },
        },
        needMfa: {
          description: 'Trigger 2FA',
          risk: 'read',
          run: async () => {
            const err = new Error('Enter 6-digit 2FA code');
            err.code = 'MFA_REQUIRED';
            err.details = { kind: 'mfa' };
            throw err;
          },
        },
      };
      return {
        list: () => [{ id: 'demo', title: 'Demo', description: 'Demo', domains: ['example.com'], actions }],
        resolve: () => ({ adapter: { id: 'demo', actions } }),
        capabilities: ({ site }) => ({ id: site, actions }),
        execute: async ({ page, site, action, input }) => ({
          ok: true, site, action, data: await actions[action].run({ page, input }),
        }),
      };
    }\n`,
    'utf8'
  );
  const uploadDir = path.join(dir, 'uploads');
  fs.mkdirSync(uploadDir);
  const okFile = path.join(uploadDir, 'hello.txt');
  const outsideFile = path.join(dir, 'outside.txt');
  fs.writeFileSync(okFile, 'hello');
  fs.writeFileSync(outsideFile, 'nope');

  fs.writeFileSync(
    path.join(dir, 'adapters.json'),
    JSON.stringify({ module: modFile, enabled: ['demo'], uploadRoots: [uploadDir] }),
    'utf8'
  );

  // Upload root validation
  a.deepEqual(validateUploadFiles([okFile], [uploadDir]), [okFile]);
  a.throws(() => validateUploadFiles([outsideFile], [uploadDir]), { code: 'FILE_DENIED' });

  const host = new TrustedAdapterHost({ folder: dir });
  const pressed = [];
  const inserted = [];
  const fakePlaywrightPage = {
    url: () => 'https://example.com/channels/123456789012345678/987654321098765432',
    title: async () => 'Demo Page',
    isClosed: () => false,
    goto: async () => {},
    keyboard: {
      press: async (k) => pressed.push(k),
      insertText: async (v) => inserted.push(v),
    },
  };
  const baseScope = {
    origins: ['https://example.com'],
    scopes: ['read'],
    adapters: ['demo'],
  };

  // Unapproved adapter rejected
  await a.rejects(
    () =>
      host.execute({
        view: { page: fakePlaywrightPage },
        s: { ...baseScope, adapters: [] },
        p: { url: '' },
        site: 'demo',
        action: 'readInfo',
        guard: () => {},
      }),
    { code: 'ADAPTER_NOT_APPROVED' }
  );

  // Read succeeds with full unredacted URL inside trusted adapter
  const readOut = await host.execute({
    view: { page: fakePlaywrightPage },
    s: baseScope,
    p: { url: '' },
    site: 'demo',
    action: 'readInfo',
    guard: () => {},
  });
  a.equal(readOut.ok, true);
  a.equal(readOut.data.url, 'https://example.com/channels/123456789012345678/987654321098765432');

  // External action rejected without interact scope
  await a.rejects(
    () =>
      host.execute({
        view: { page: fakePlaywrightPage },
        s: baseScope,
        p: { url: '' },
        site: 'demo',
        action: 'sendPost',
        input: { text: 'hi' },
        guard: () => {},
      }),
    { code: 'CAPABILITY_DENIED' }
  );

  // External action succeeds with interact scope and translates ControlOrMeta
  const writeOut = await host.execute({
    view: { page: fakePlaywrightPage },
    s: { ...baseScope, scopes: ['read', 'interact'] },
    p: { url: '' },
    site: 'demo',
    action: 'sendPost',
    input: { text: 'hello slate' },
    guard: () => {},
  });
  a.equal(writeOut.ok, true);
  a.deepEqual(pressed, [(process.platform === 'darwin' ? 'Meta' : 'Control') + '+k']);
  a.deepEqual(inserted, ['hello slate']);

  // Cross-origin navigation inside adapter is still blocked
  await a.rejects(
    () =>
      host.execute({
        view: { page: fakePlaywrightPage },
        s: { ...baseScope, scopes: ['read', 'navigate'] },
        p: { url: '' },
        site: 'demo',
        action: 'jumpOut',
        guard: () => {},
      }),
    { code: 'ORIGIN_DENIED' }
  );

  // Challenge error returns structured blocked envelope
  const mfaOut = await host.execute({
    view: { page: fakePlaywrightPage },
    s: baseScope,
    p: { url: '' },
    site: 'demo',
    action: 'needMfa',
    guard: () => {},
  });
  a.equal(mfaOut.ok, false);
  a.equal(mfaOut.blocked, true);
  a.equal(mfaOut.code, 'MFA_REQUIRED');
});

test('cleanupOrphanTempDirs preserves persistent task-profiles while removing stale ephemeral task dirs', (t) => {
  const { cleanupOrphanTempDirs } = require('../engines/camoucat/host.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-ego-orphan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const persistentRoot = path.join(dir, 'task-profiles');
  const discordProfile = path.join(persistentRoot, 'discord');
  const staleTask = path.join(dir, 'task-stale123');
  const staleGuest = path.join(dir, 'guest-stale456');
  fs.mkdirSync(discordProfile, { recursive: true });
  fs.writeFileSync(path.join(discordProfile, 'cookies.sqlite'), 'keep-me');
  fs.mkdirSync(staleTask, { recursive: true });
  fs.mkdirSync(staleGuest, { recursive: true });

  const oldTime = new Date(Date.now() - 10 * 60 * 1000);
  fs.utimesSync(persistentRoot, oldTime, oldTime);
  fs.utimesSync(staleTask, oldTime, oldTime);
  fs.utimesSync(staleGuest, oldTime, oldTime);

  cleanupOrphanTempDirs(dir);

  a.equal(fs.existsSync(path.join(discordProfile, 'cookies.sqlite')), true);
  a.equal(fs.existsSync(staleTask), false);
  a.equal(fs.existsSync(staleGuest), false);
});
