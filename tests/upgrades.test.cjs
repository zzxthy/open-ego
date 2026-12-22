'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { probe } = require('../packages/observe/probe.cjs');
const { Broker } = require('../packages/broker/index.cjs');
const { Store } = require('../packages/storage/index.cjs');
const {
  listImportableBrowsers,
  importBookmarks,
  countImportedBookmarks,
} = require('../packages/storage/browser-import.cjs');
const { upgradeStatus, applyRelease, rollbackRelease } = require('../packages/storage/updater.cjs');
const { inventory } = require('../packages/storage/releases.cjs');
const { defaultFolder, validateServerName } = require('../packages/sdk/index.cjs');
const { runInSession, listSessions, stopSession, validateSessionId } = require('../packages/sdk/session.cjs');
const { DatabaseSync } = require('node:sqlite');
const { id, controlFor } = require('../packages/policy/index.cjs');
const { guide } = require('../tools/skills.cjs');
const { FakeBrowser } = require('./fake-browser.cjs');

function mktemp(t, prefix = 'open-ego-upg-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function withDomStub(elements, fn) {
  const orig = {
    document: globalThis.document,
    innerHeight: globalThis.innerHeight,
    innerWidth: globalThis.innerWidth,
    getComputedStyle: globalThis.getComputedStyle,
    Event: globalThis.Event,
    InputEvent: globalThis.InputEvent,
  };
  try {
    globalThis.innerHeight = 800;
    globalThis.innerWidth = 1200;
    globalThis.getComputedStyle = () => ({
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      overflowX: 'visible',
      overflowY: 'visible',
    });
    const doc = {
      readyState: 'complete',
      activeElement: null,
      body: { innerText: 'page body', appendChild() {}, contains: () => false },
      documentElement: { scrollHeight: 800 },
      querySelector: () => null,
      querySelectorAll(sel) {
        if (sel === '*') return elements;
        return elements.filter((el) => el._matches(sel));
      },
      elementFromPoint: () => elements[0] || null,
    };
    globalThis.document = doc;
    if (typeof globalThis.Event !== 'function') {
      globalThis.Event = class Event {
        constructor(type, opts = {}) {
          this.type = type;
          Object.assign(this, opts);
        }
      };
    }
    if (typeof globalThis.InputEvent !== 'function') {
      globalThis.InputEvent = class InputEvent extends globalThis.Event {};
    }
    return fn(doc);
  } finally {
    globalThis.document = orig.document;
    globalThis.innerHeight = orig.innerHeight;
    globalThis.innerWidth = orig.innerWidth;
    globalThis.getComputedStyle = orig.getComputedStyle;
    globalThis.Event = orig.Event;
    globalThis.InputEvent = orig.InputEvent;
  }
}

function makeEl(tag, { text = '', roleAttr = '', ariaLabel = '', options = null, multiple = false } = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    isConnected: true,
    innerText: text,
    textContent: text,
    value: '',
    multiple,
    options: options || [],
    isContentEditable: false,
    readOnly: false,
    disabled: false,
    form: null,
    shadowRoot: null,
    parentElement: null,
    getAttribute: (k) => (k === 'role' ? roleAttr : k === 'aria-label' ? ariaLabel : null),
    hasAttribute: () => false,
    hasAttributes: () => Boolean(roleAttr || ariaLabel),
    closest: () => null,
    matches: (sel) => sel === 'select' && tag.toUpperCase() === 'SELECT',
    _matches: (sel) => {
      if (sel.includes('button') && tag.toUpperCase() === 'BUTTON') return true;
      if (sel.includes('select') && tag.toUpperCase() === 'SELECT') return true;
      return false;
    },
    getBoundingClientRect: () => ({ x: 10, y: 10, left: 10, top: 10, right: 120, bottom: 40, width: 110, height: 30 }),
    getRootNode: () => globalThis.document,
    contains: (other) => other === el,
    focus() {},
    scrollIntoView() {},
    dispatchEvent() {
      return true;
    },
  };
  return el;
}

test('Semantic selectors support text=, loc=role:[name*=], >> nth=-1 while preserving CSS F-05 guards', () => {
  const b1 = makeEl('button', { text: 'Save Draft', ariaLabel: 'Save Draft' });
  const b2 = makeEl('button', { text: 'Save Changes', ariaLabel: 'Save Changes' });
  const b3 = makeEl('button', { text: 'Cancel', ariaLabel: 'Cancel' });
  const elements = [b1, b2, b3];

  withDomStub(elements, () => {
    const exact = probe({ op: 'wait', target: 'text="Save Changes"', condition: 'visible', explicitHandoff: true });
    a.deepEqual(exact, { ok: true, value: true });

    const sub = probe({ op: 'wait', target: 'text=save', condition: 'visible', minimum: 2, explicitHandoff: true });
    a.deepEqual(sub, { ok: true, value: true });

    const roleExact = probe({
      op: 'wait',
      target: 'loc=role:button[name="Cancel"]',
      condition: 'visible',
      explicitHandoff: true,
    });
    a.deepEqual(roleExact, { ok: true, value: true });

    const roleSub = probe({
      op: 'wait',
      target: 'loc=role:button[name*="save"] >> nth=-1',
      condition: 'visible',
      explicitHandoff: true,
    });
    a.deepEqual(roleSub, { ok: true, value: true });

    const objSub = probe({
      op: 'wait',
      target: { role: 'button', nameContains: 'draft' },
      condition: 'visible',
      explicitHandoff: true,
    });
    a.deepEqual(objSub, { ok: true, value: true });

    // CSS F-05 blind-exfiltration guards must remain strictly blocked even with css= prefix
    for (const badCss of ['css=a[href^="https://secret"]', 'css=div:has(input)', 'css=input[value*="tok"]']) {
      const res = probe({ op: 'wait', target: badCss, condition: 'visible', explicitHandoff: true });
      a.equal(res.ok, false);
      a.equal(res.error, 'INVALID_SELECTOR');
    }
  });
});

test('selectOption supports value, label, index, multi-select array, and null clear', () => {
  const opts = [
    { value: 'us', label: 'United States', disabled: false, selected: false },
    { value: 'cn', label: 'China', disabled: false, selected: false },
    { value: 'jp', label: 'Japan', disabled: false, selected: false },
  ];
  const single = makeEl('select', { options: opts, multiple: false });
  const multiOpts = opts.map((o) => ({ ...o }));
  const multi = makeEl('select', { options: multiOpts, multiple: true });

  withDomStub([single], () => {
    const byIdx = probe({
      op: 'act',
      action: 'selectOption',
      target: 'select',
      value: { index: 1 },
      issuedAt: Date.now(),
      explicitHandoff: true,
    });
    a.deepEqual(byIdx, { ok: true, value: { selected: 1 } });
    a.equal(opts[1].selected, true);

    const byLabel = probe({
      op: 'act',
      action: 'selectOption',
      target: 'select',
      value: 'Japan',
      issuedAt: Date.now(),
      explicitHandoff: true,
    });
    a.deepEqual(byLabel, { ok: true, value: { selected: 1 } });
    a.equal(opts[2].selected, true);

    const denyNullSingle = probe({
      op: 'act',
      action: 'selectOption',
      target: 'select',
      value: null,
      issuedAt: Date.now(),
      explicitHandoff: true,
    });
    a.equal(denyNullSingle.ok, false);
    a.equal(denyNullSingle.error, 'NOT_SELECTABLE');
  });

  withDomStub([multi], () => {
    const many = probe({
      op: 'act',
      action: 'selectOption',
      target: 'select',
      value: [{ index: 0 }, { label: 'Japan' }],
      issuedAt: Date.now(),
      explicitHandoff: true,
    });
    a.deepEqual(many, { ok: true, value: { selected: 2 } });
    a.equal(multiOpts[0].selected, true);
    a.equal(multiOpts[2].selected, true);

    const cleared = probe({
      op: 'act',
      action: 'selectOption',
      target: 'select',
      value: null,
      issuedAt: Date.now(),
      explicitHandoff: true,
    });
    a.deepEqual(cleared, { ok: true, value: { selected: 0 } });
    a.equal(
      multiOpts.every((o) => !o.selected),
      true
    );
  });
});

test('Broker attaches inline popups and dialog receipts only when triggered, and waitForURL supports prefix', async (t) => {
  const adapter = new FakeBrowser();
  const store = new Store();
  const broker = new Broker(store, adapter);
  t.after(() => {
    broker.shutdown();
    store.close();
  });
  const s = broker.addSpace({
    name: 'Receipts',
    owner: 'agent',
    personal: false,
    allowed: ['https://owned.example'],
    capabilities: ['read', 'interact', 'navigate'],
  });
  const p = await broker.newPage(s, { url: 'https://owned.example/start' });

  // Normal action without popup/dialog must NOT gain extra keys
  const plain = await broker.call('agent', {
    spaceId: s.id,
    token: s.token,
    epoch: s.epoch,
    op: 'click',
    page: p.label,
    args: { target: '#plain' },
    requestId: id('req_'),
  });
  a.equal(plain, 1);

  // Action that triggers popup + dialog returns inline receipt
  const origExec = adapter.execute.bind(adapter);
  adapter.execute = async (space, page, op, args, guard, signal, approval) => {
    if (args?.target === '#trigger') {
      page.events.emit('popup', { label: 'p2', targetId: 'tab_2' });
      page.dialog = { type: 'alert', message: 'Saved!', origin: 'https://owned.example' };
      return { clicked: 1 };
    }
    return origExec(space, page, op, args, guard, signal, approval);
  };
  const withReceipt = await broker.call('agent', {
    spaceId: s.id,
    token: s.token,
    epoch: s.epoch,
    op: 'click',
    page: p.label,
    args: { target: '#trigger' },
    requestId: id('req_'),
  });
  a.deepEqual(withReceipt.popups, [{ label: 'p2', targetId: 'tab_2' }]);
  a.deepEqual(withReceipt.dialog, { type: 'alert', message: 'Saved!', origin: 'https://owned.example' });
  p.dialog = null;

  // waitForURL prefix matching stays origin-scoped
  p.url = 'https://owned.example/dashboard/settings';
  const matched = await broker.call('agent', {
    spaceId: s.id,
    token: s.token,
    epoch: s.epoch,
    op: 'waitForURL',
    page: p.label,
    args: { url: 'https://owned.example/dashboard', match: 'prefix', timeout: 200 },
  });
  a.equal(matched, 'https://owned.example/dashboard/settings');

  await a.rejects(
    broker.call('agent', {
      spaceId: s.id,
      token: s.token,
      epoch: s.epoch,
      op: 'waitForURL',
      page: p.label,
      args: { url: 'https://evil.example/dashboard', match: 'prefix', timeout: 200 },
    }),
    { code: 'ORIGIN_DENIED' }
  );
});

test('browser-import discovers Chromium/Gecko profiles read-only and imports safe bookmarks only', (t) => {
  const fakeLocal = mktemp(t, 'oe-local-');
  const fakeRoaming = mktemp(t, 'oe-roam-');
  const outDir = mktemp(t, 'oe-out-');

  const chromeUserData = path.join(fakeLocal, 'Google', 'Chrome', 'User Data');
  const defDir = path.join(chromeUserData, 'Default');
  fs.mkdirSync(defDir, { recursive: true });
  fs.writeFileSync(
    path.join(chromeUserData, 'Local State'),
    JSON.stringify({ profile: { info_cache: { Default: { name: 'Work Profile' } } } })
  );
  fs.writeFileSync(
    path.join(defDir, 'Bookmarks'),
    JSON.stringify({
      roots: {
        bookmark_bar: {
          type: 'folder',
          name: 'Bar',
          children: [
            { type: 'url', name: 'Docs', url: 'https://example.org/docs?token=secret123#frag' },
            { type: 'url', name: 'Evil JS', url: 'javascript:alert(1)' },
            { type: 'url', name: 'Cred URL', url: 'https://user:pass@example.org/admin' },
          ],
        },
      },
    })
  );
  // Ensure credential files are ignored
  fs.writeFileSync(path.join(defDir, 'Login Data'), 'must-never-be-read');
  fs.writeFileSync(path.join(defDir, 'Cookies'), 'must-never-be-read');

  const ffRoot = path.join(fakeRoaming, 'Mozilla', 'Firefox');
  fs.mkdirSync(path.join(ffRoot, 'Profiles', 'abc.default'), { recursive: true });
  fs.writeFileSync(path.join(ffRoot, 'Profiles', 'abc.default', 'places.sqlite'), '');
  fs.writeFileSync(
    path.join(ffRoot, 'profiles.ini'),
    '[Profile0]\nName=default\nIsRelative=1\nPath=Profiles/abc.default\n'
  );

  const env = { LOCALAPPDATA: fakeLocal, APPDATA: fakeRoaming };
  const list = listImportableBrowsers({ env, platform: 'win32', home: outDir });
  a.equal(
    list.some((b) => b.browser === 'chrome' && b.profiles[0].name === 'Work Profile'),
    true
  );
  a.equal(
    list.some((b) => b.browser === 'firefox' && b.profiles[0].credentialsSkipped === true),
    true
  );

  const res = importBookmarks({ browser: 'chrome', profile: 'Default', outputDir: outDir, env, platform: 'win32' });
  a.equal(res.credentialsSkipped, true);
  a.equal(res.count, 1);
  a.equal(res.bookmarks[0].url, 'https://example.org/docs');
  a.equal(fs.existsSync(res.savedTo), true);
});

test('updater verifies hashes & Ed25519 signatures, switches atomically, and rolls back safely', (t) => {
  const root = mktemp(t, 'oe-rel-');
  const pair = crypto.generateKeyPairSync('ed25519');
  const pubFile = path.join(root, 'pub.pem');
  fs.writeFileSync(pubFile, pair.publicKey.export({ type: 'spki', format: 'pem' }));

  for (const ver of ['1.0.0', '1.1.0']) {
    const dir = path.join(root, ver);
    const appDir = path.join(dir, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(appDir, 'index.js'), `module.exports = "${ver}";\n`);
    const manifestRaw = JSON.stringify({ version: ver, files: inventory(appDir) });
    fs.writeFileSync(path.join(dir, 'manifest.json'), manifestRaw);
    const sig = crypto.sign(null, Buffer.from(manifestRaw), pair.privateKey).toString('base64');
    fs.writeFileSync(path.join(dir, 'manifest.sig'), sig);
  }

  a.deepEqual(
    applyRelease(root, '1.0.0', { signatureFile: path.join(root, '1.0.0', 'manifest.sig'), publicKeyFile: pubFile }),
    {
      current: '1.0.0',
      previous: null,
    }
  );
  a.deepEqual(
    applyRelease(root, '1.1.0', { signatureFile: path.join(root, '1.1.0', 'manifest.sig'), publicKeyFile: pubFile }),
    {
      current: '1.1.0',
      previous: '1.0.0',
    }
  );
  a.equal(upgradeStatus(root).current, '1.1.0');
  a.deepEqual(rollbackRelease(root), { current: '1.0.0', previous: '1.1.0' });

  // Tamper check
  fs.writeFileSync(path.join(root, '1.1.0', 'app', 'index.js'), 'tampered');
  a.throws(() => applyRelease(root, '1.1.0'), { code: 'ARTIFACT_CHANGED' });
});

test('skill guide prints versioned footer and CLI enforces --server-name isolation', (t) => {
  const pkg = require('../package.json');
  const g = guide();
  a.ok(g.includes(`[open-ego:skill] end of guide v${pkg.version}`));

  const dir = mktemp(t, 'oe-inst-');
  a.equal(validateServerName('work-1.local'), 'work-1.local');
  a.throws(() => validateServerName('../evil'), { code: 'BAD_SERVER_NAME' });
  const instFolder = defaultFolder({ OPEN_EGO_HOME: dir }, 'win32', 'teamA');
  a.equal(instFolder, path.join(dir, 'instances', 'teamA', 'ipc'));

  const entry = path.resolve(__dirname, '../apps/cli/index.cjs');
  const skillRes = spawnSync(process.execPath, [entry, 'skill'], { encoding: 'utf8', windowsHide: true });
  a.equal(skillRes.status, 0);
  a.ok(skillRes.stdout.includes(`[open-ego:skill] end of guide v${pkg.version}`));

  const badInst = spawnSync(process.execPath, [entry, '--server-name=../bad', 'version'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  a.equal(badInst.status, 2);
  a.equal(JSON.parse(badInst.stdout).code, 'BAD_SERVER_NAME');
});

test('Firefox places.sqlite bookmark import skips credentials/unsafe URLs and updates imported count', (t) => {
  const fakeRoaming = mktemp(t, 'oe-ff-roam-');
  const outDir = mktemp(t, 'oe-ff-out-');
  const ffRoot = path.join(fakeRoaming, 'Mozilla', 'Firefox');
  const profDir = path.join(ffRoot, 'Profiles', 'work.default');
  fs.mkdirSync(profDir, { recursive: true });
  fs.writeFileSync(
    path.join(ffRoot, 'profiles.ini'),
    '[Profile0]\nName=Work\nIsRelative=1\nPath=Profiles/work.default\n'
  );
  const db = new DatabaseSync(path.join(profDir, 'places.sqlite'));
  db.exec(
    'CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, title TEXT);'
  );
  db.exec(
    "INSERT INTO moz_places VALUES (1,'https://example.org/guide?secret=1'), (2,'javascript:alert(1)'), (3,'https://u:p@example.org/x'); " +
      "INSERT INTO moz_bookmarks VALUES (10,2,NULL,NULL,'Toolbar'), (11,1,1,10,'Guide'), (12,1,2,10,'BadJS'), (13,1,3,10,'Cred');"
  );
  db.close();
  fs.writeFileSync(path.join(profDir, 'logins.json'), 'must-not-read');
  const res = importBookmarks({
    browser: 'firefox',
    profile: 'Default',
    outputDir: outDir,
    env: { APPDATA: fakeRoaming, LOCALAPPDATA: fakeRoaming },
    platform: 'win32',
  });
  a.equal(res.credentialsSkipped, true);
  a.equal(res.count, 1);
  a.equal(res.bookmarks[0].url, 'https://example.org/guide');
  a.equal(countImportedBookmarks(outDir), 1);
});

test('cursorHud preference persists and origin storage/permission ops require interact capability', async (t) => {
  const dir = mktemp(t, 'oe-prefs-');
  const store = new Store(dir);
  a.equal(store.prefs.cursorHud, true);
  store.updatePrefs({ cursorHud: false });
  store.close();
  const reopened = new Store(dir);
  a.equal(reopened.prefs.cursorHud, false);

  a.equal(controlFor('clearOriginData'), 'interact');
  a.equal(controlFor('deleteCookie'), 'interact');
  a.equal(controlFor('setPermission'), 'interact');

  const adapter = new FakeBrowser();
  const broker = new Broker(reopened, adapter);
  try {
    const roSpace = broker.addSpace({
      name: 'ReadOnly',
      owner: 'agent',
      personal: false,
      allowed: ['https://owned.example'],
      capabilities: ['read'],
    });
    await broker.newPage(roSpace, { url: 'https://owned.example/' });
    for (const [op, args] of [
      ['clearOriginData', {}],
      ['deleteCookie', { name: 'sid' }],
      ['setPermission', { permission: 'geolocation', setting: 'granted' }],
    ]) {
      await a.rejects(
        broker.call('agent', {
          spaceId: roSpace.id,
          token: roSpace.token,
          epoch: roSpace.epoch,
          op,
          args,
          requestId: id('req_'),
        }),
        { code: 'CAPABILITY_DENIED' }
      );
    }
  } finally {
    broker.shutdown();
    reopened.close();
  }
});

test('stateful open-ego session keeps state across rounds, lists, enforces validation, and stops cleanly', async (t) => {
  const dir = mktemp(t, 'oe-sess-');
  a.throws(() => validateSessionId('../bad'), { code: 'BAD_SESSION_ID' });
  const r1 = await runInSession(dir, 'unit-1', 'state.count = 40; console.log("hi"); return state.count;');
  a.equal(r1.ok, true);
  a.equal(r1.stdout, 'hi\n');
  a.equal(r1.result, '40');
  const r2 = await runInSession(dir, 'unit-1', 'state.count += 2; return state.count;');
  a.equal(r2.ok, true);
  a.equal(r2.result, '42');
  const list = await listSessions(dir);
  a.equal(
    list.some((s) => s.sessionId === 'unit-1'),
    true
  );
  const stopped = await stopSession(dir, 'unit-1');
  a.equal(stopped.stopped, true);
});
