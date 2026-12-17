'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Store, settings, seal, unseal, SCHEMA_VERSION } = require('../packages/storage/index.cjs');
const { inventory, verifyFolder, verifySigned, switchVersion } = require('../packages/storage/releases.cjs');
const { LocalPipe, sign } = require('../packages/broker/pipe.cjs');
const { Files } = require('../packages/broker/files.cjs');
const {
  web,
  origin,
  origins,
  scopes,
  controlFor,
  policyFor,
  cleanUrl,
  redact,
  safeName,
  digest,
  id,
} = require('../packages/policy/index.cjs');
const { expectedSubmission, matchesSubmission } = require('../packages/policy/approval.cjs');
const { manage } = require('../tools/skills.cjs');

const url = 'https://owned.example';

function temp(t) {
  const root = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, 'open-ego-unit-'));
  t.after(() => {
    a.equal(path.dirname(dir), root);
    a.ok(/^open-ego-unit-[\w-]+$/.test(path.basename(dir)));
    a.equal(fs.lstatSync(dir).isSymbolicLink(), false);
    a.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(root));
    function dispose(folder) {
      for (const name of fs.readdirSync(folder)) {
        const f = path.join(folder, name);
        if (path.dirname(f) !== folder || fs.lstatSync(f).isSymbolicLink()) {
          throw new Error('Unexpected link in test data');
        }
        if (fs.lstatSync(f).isDirectory()) dispose(f);
        else fs.unlinkSync(f);
      }
      fs.rmdirSync(folder);
    }
    dispose(dir);
  });
  return dir;
}

test('T06 · URL parser rejects credential, filesystem, protocol, control and origin confusion', () => {
  for (const x of [
    'file:///a',
    'data:text/plain,b',
    'about:blank',
    'javascript:1',
    'https://demo:demo@owned.example',
    'https://owned.example\\@other.example',
    'http://a/\u001f',
  ]) {
    a.throws(() => web(x));
  }
  a.throws(() => web(url + '.bad.example', [url]), { code: 'ORIGIN_DENIED' });
  a.throws(() => origins([url + '/view']), { code: 'ORIGIN_ONLY' });
  a.equal(origin('unsafe'), '');
  a.deepEqual(origins([url, url + ':443']), [url]);
  a.deepEqual(scopes(['capture', 'capture']), ['read', 'capture']);
  a.throws(() => scopes(['all']), { code: 'BAD_CAPABILITY' });
  for (const [op, scope] of Object.entries({
    'fileChooser.setFiles': 'files',
    screenshot: 'capture',
    'keyboard.down': 'interact',
    goto: 'navigate',
    snapshot: 'read',
  })) {
    a.equal(controlFor(op), scope);
  }
  a.equal(policyFor({ label: 'confirm' }, 'click'), 'approval');
  a.equal(policyFor({ label: 'password' }, 'fill'), 'manual');
});

test('T06 · local protocol signs the full body, rejects replay, expiry, forged scope, revoked client', async () => {
  const calls = [];
  const gate = {
    profile: () => true,
    clients: new Map(),
    spaces: new Map(),
    emit() {},
    call: async (_key, request) => calls.push(request.op),
  };
  const pipe = new LocalPipe(gate, 'test-only');
  const pin = pipe.issue('second');
  const session = pipe.pair(pin.code, 'test');
  a.throws(() => pipe.pair(pin.code, 'test'), { code: 'INVALID_PAIRING' });
  function row(request = { op: 'profiles' }, timestamp = Date.now()) {
    const body = { timestamp, nonce: id(), request };
    return { body, client: session.client, auth: sign(session.secret, body) };
  }
  const ok = row();
  a.equal(await pipe.accept(ok), 1);
  await a.rejects(pipe.accept(ok), { code: 'REPLAY' });
  const forged = row();
  forged.body.request.op = 'listTaskSpaces';
  await a.rejects(pipe.accept(forged), { code: 'INVALID_SIGNATURE' });
  await a.rejects(pipe.accept(row({}, Date.now() - 90000)), { code: 'STALE_REQUEST' });
  await a.rejects(pipe.accept(row({ op: 'createTaskSpace', profile: 'default' })), {
    code: 'PROFILE_NOT_APPROVED',
  });
  pipe.revoke(session.client);
  await a.rejects(pipe.accept(row()), { code: 'NOT_PAIRED' });
  a.deepEqual(calls, ['profiles']);
});

test('T13 · Windows filenames, empty/partial downloads and replacement are rejected', async (t) => {
  const dir = temp(t);
  const files = new Files(dir);
  const space = { id: 'space' };
  const page = { id: 'p', label: 'p1' };
  for (const raw of ['..', 'NUL', 'com1.csv', 'Aux.', 'prn']) {
    a.throws(() => safeName(raw), { code: 'INVALID_NAME' });
  }
  const e = files.allocate(space, page, 'safe.txt', url + '/f?secret=example');
  a.equal(files.public(e).path, undefined);
  a.equal(files.public(e).url, url + '/f');
  fs.writeFileSync(e.path, '');
  await a.rejects(files.complete(e), { code: 'INCOMPLETE_DOWNLOAD' });
  e.expected = 4;
  fs.writeFileSync(e.path, 'abc');
  await a.rejects(files.complete(e), { code: 'INCOMPLETE_DOWNLOAD' });
  fs.writeFileSync(e.path, 'abcd');
  const result = await files.complete(e);
  a.equal(result.sha256, digest('abcd'));
  fs.writeFileSync(e.path, 'abcd!');
  await a.rejects(files.save(e, path.join(dir, 'result.txt')), { code: 'FILE_CHANGED' });
  a.equal(fs.existsSync(path.join(dir, 'result.txt')), false);
  files.delete(e);
  a.ok(!files.entries.size);
});

test('T14 · grant rejected after change, navigation, handoff or expiry; no path returned', async (t) => {
  const dir = temp(t);
  const files = new Files(dir);
  const space = { id: 'space', epoch: 2 };
  const page = { id: 'p' };
  const file = path.join(dir, 'approved.txt');
  fs.writeFileSync(file, 'original');
  const [grant] = await files.approve([file], space, page, url);
  a.deepEqual(Object.keys(grant).sort(), ['name', 'size', 'token']);
  const resolve = (s = space, p = page, u = url) => files.resolve([grant.token], s, p, u, false);
  await a.rejects(resolve({ ...space, epoch: 3 }), { code: 'FILE_DENIED' });
  await a.rejects(resolve(space, { id: 'p2' }), { code: 'FILE_DENIED' });
  await a.rejects(resolve(space, page, url + '/other'), { code: 'FILE_DENIED' });
  fs.writeFileSync(file, 'modified');
  await a.rejects(resolve(), { code: 'FILE_CHANGED' });
  files.grants.get(grant.token).until = 0;
  await a.rejects(resolve(), { code: 'FILE_DENIED' });
});

test('T18 · redaction removes email, query, long identifiers and secrets', () => {
  const removed = redact(
    'Email test@example.org; Authorization: Bearer secret-token; 1234567890123456; password=hidden; ' + 'a'.repeat(42)
  );
  a.doesNotMatch(removed, /test@|secret-token|7890123|hidden|aaaaaa/);
  a.equal(cleanUrl(url + '/path/12345678?a=secret#private'), url + '/path/[redacted]');
  a.equal(cleanUrl(url + '/path', false), url);
});

test('T19 · file-backed journal crash recovery, schema version, and corrupt DB self-healing', (t) => {
  const folder = temp(t);
  const db = new Store(folder);
  a.equal(db.schemaVersion(), SCHEMA_VERSION);
  a.equal(db.integrityCheck(), true);
  db.set('version', 1);
  a.throws(() =>
    db.transaction(() => {
      db.set('version', 9);
      throw new Error('stop');
    })
  );
  a.equal(db.get('version'), 1);
  db.mark('pending', 'h', 'PENDING');
  db.mark('success', 'done', 'SUCCEEDED');
  db.close();
  const other = new Store(folder);
  a.equal(other.receipt('pending').status, 'OUTCOME_UNKNOWN');
  a.equal(other.uncertain('h'), true);
  a.equal(other.uncertain('done'), false);
  other.close();

  // Corrupt database file should be backed up and recreated cleanly
  fs.writeFileSync(path.join(folder, 'workspace.sqlite'), 'not a valid sqlite database');
  let recovered = null;
  const healed = new Store(folder, { onRecover: (info) => (recovered = info) });
  a.ok(recovered?.backup && fs.existsSync(recovered.backup));
  a.equal(healed.integrityCheck(), true);
  healed.close();
});

test('T21 · individual profile deletion clears only that profile, latest preferences obey bounds', () => {
  const db = new Store();
  const created = db.profile('add', { name: 'Temporary', color: 'bad' }).at(-1);
  a.equal(created.color, '#5578d6');
  for (const p of ['default', created.id]) {
    db.remember('history', p, url + '/example', 'history');
    db.set('permissions:' + p, [1]);
  }
  db.set('restore', [{ profile: created.id }, { profile: 'default' }]);
  a.throws(() => db.profile('remove', { id: created.id, confirm: 'other' }), { code: 'CONFIRM_PROFILE' });
  db.profile('remove', { id: created.id, confirm: created.name });
  a.deepEqual(db.get('restore'), [{ profile: 'default' }]);
  a.equal(db.list('history', created.id).length, 0);
  a.equal(db.list('history', 'default').length, 1);
  db.updatePrefs({ history: false });
  a.equal(db.remember('history', 'default', url + '/no', 'no'), false);
  const prefs = settings({ zoom: 100, theme: 'broken', retainDays: 900, other: 4 });
  a.equal(prefs.zoom, 2);
  a.equal(prefs.theme, 'system');
  a.equal(prefs.retainDays, 90);
  a.equal(prefs.other, undefined);
  db.close();
});

test('T22 · Ed25519 manifest rejects wrong test key, changed bytes and injected files', (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'a.bin'), 'QA only');
  const files = inventory(dir);
  a.ok(verifyFolder(dir, { files }));
  const text = JSON.stringify({ version: '0.2.0', files });
  const pair = crypto.generateKeyPairSync('ed25519');
  const other = crypto.generateKeyPairSync('ed25519');
  const signature = crypto.sign(null, Buffer.from(text), pair.privateKey).toString('base64');
  a.ok(verifySigned(dir, text, signature, pair.publicKey));
  a.throws(() => verifySigned(dir, text, signature, other.publicKey), { code: 'SIGNATURE_REJECTED' });
  fs.writeFileSync(path.join(dir, 'a.bin'), 'Changed');
  a.throws(() => verifySigned(dir, text, signature, pair.publicKey), { code: 'ARTIFACT_CHANGED' });
  fs.writeFileSync(path.join(dir, 'b.bin'), 'Extra');
  a.throws(() => verifyFolder(dir, { files }), { code: 'ARTIFACT_COUNT_CHANGED' });
});

test('T22 · bad release does not change selection and verified rollback retains previous version', (t) => {
  const dir = temp(t);
  for (const v of ['0.1.0', '0.2.0']) fs.mkdirSync(path.join(dir, v));
  a.deepEqual(
    switchVersion(dir, '0.1.0', () => true),
    { current: '0.1.0', previous: null }
  );
  a.throws(() => switchVersion(dir, '0.2.0', () => false), { code: 'VERIFICATION_FAILED' });
  a.equal(JSON.parse(fs.readFileSync(path.join(dir, 'current.json'), 'utf8')).current, '0.1.0');
  a.throws(() => switchVersion(dir, '../1.2.3', () => true), { code: 'BAD_RELEASE_VERSION' });
  a.equal(switchVersion(dir, '0.2.0', () => true).previous, '0.1.0');
  a.equal(switchVersion(dir, '0.1.0', () => true).previous, '0.2.0');
});

test('T17/T23 · seven isolated host templates install and remove, refuse to overwrite edits', (t) => {
  const sandbox = temp(t);
  const list = manage('list', null, sandbox);
  a.equal(list.length, 7);
  a.ok(list.every((r) => !r.installed && !r.hostVerified));
  for (const { host } of list) {
    a.ok(manage('install', host, sandbox).ok);
    a.ok(manage('install', host, sandbox).ok);
    a.ok(manage('remove', host, sandbox).ok);
  }
  manage('install', 'codex', sandbox);
  fs.appendFileSync(path.join(sandbox, '.codex/skills/open-ego/SKILL.md'), 'LOCAL EDIT');
  for (const op of ['install', 'remove']) {
    a.throws(() => manage(op, 'codex', sandbox), { code: 'EXISTING_SKILL_CHANGED' });
  }
});

test('T17 · CLI help, JSON parsing and status codes work in a private user directory', (t) => {
  const sandbox = temp(t);
  const entry = path.resolve(__dirname, '../apps/cli/index.cjs');
  const invoke = (op, input = '') =>
    spawnSync(process.execPath, [entry, op], {
      input,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, LOCALAPPDATA: sandbox, OPEN_EGO_HOME: '' },
    });
  const version = invoke('version');
  a.equal(version.status, 0);
  a.equal(JSON.parse(version.stdout).protocol, 1);
  a.match(invoke('help').stdout, /open-ego run/);
  a.equal(invoke('status').status, 3);
  a.equal(JSON.parse(invoke('pair', 'bad').stdout).code, 'BAD_JSON');
  a.equal(invoke('pair', '{}').status, 2);
});

test('T30 · authenticated offline backup blocks tamper and wrong passphrase', () => {
  const data = [{ title: 'example', url }];
  const password = 'fictional-example-value';
  a.throws(() => seal(data, 'short'), { code: 'WEAK_PASSPHRASE' });
  const first = seal(data, password);
  a.notEqual(first, seal(data, password));
  a.deepEqual(unseal(first, password), data);
  a.throws(() => unseal(first, 'other'), { code: 'BAD_BACKUP' });
  const fields = first.split('.');
  const body = Buffer.from(fields[4], 'base64');
  body[0] ^= 1;
  fields[4] = body.toString('base64');
  a.throws(() => unseal(fields.join('.'), password), { code: 'BAD_BACKUP' });
});

test('T15 · approval proof binds document, epoch, same-origin endpoint, resource type and exact body', () => {
  const info = { method: 'POST', url: url + '/write', fields: [['name', 'review record']] };
  const plan = expectedSubmission(info, url);
  a.deepEqual(plan.preview, info.fields);
  a.equal(expectedSubmission({ ...info, url: url + '.other/write' }, url), null);
  const approval = { origin: url, doc: 2, epoch: 3, until: Date.now() + 1000, plan };
  const state = { epoch: 3, doc: 2 };
  const req = {
    url: info.url,
    method: 'POST',
    resourceType: 'mainFrame',
    uploadData: [{ bytes: Buffer.from('name=review+record') }],
  };
  a.equal(matchesSubmission(approval, req, state), true);
  for (const change of [
    { url: url + '/different' },
    { method: 'PUT' },
    { resourceType: 'xhr' },
    { uploadData: [{ bytes: Buffer.from('name=modified+body') }] },
    { uploadData: [{ file: 'blocked' }] },
  ]) {
    a.equal(matchesSubmission(approval, { ...req, ...change }, state), false);
  }
  for (const change of [{ epoch: 4 }, { doc: 3 }]) {
    a.equal(matchesSubmission(approval, req, { ...state, ...change }), false);
  }
  a.equal(matchesSubmission({ ...approval, until: 1 }, req, state), false);
});

test('T18 · observed reads flush on review and shutdown; mutation and audit are one durable transaction', (t) => {
  const folder = temp(t);
  const db = new Store(folder);
  db.audit('scope', 'snapshot', 'OK', 'brief', true);
  a.equal(db.records()[0].op, 'snapshot');
  db.mark('one', 'proof', 'PENDING');
  db.completeAction('one', 'proof', 'scope', 'click', 'OK');
  a.equal(db.receipt('one').status, 'OK');
  db.audit('scope', 'evaluate', 'OK', 'brief', true);
  db.close();
  const reopen = new Store(folder);
  a.deepEqual(
    reopen
      .records()
      .map((e) => e.op)
      .sort(),
    ['click', 'evaluate', 'snapshot']
  );
  a.equal(reopen.receipt('one').status, 'OK');
  reopen.close();
});
