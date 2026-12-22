'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const runtime = require('../engines/camoucat/runtime.cjs');
const { Camoucat } = require('../engines/camoucat/index.cjs');
const { Broker } = require('../packages/broker/index.cjs');
const { Store } = require('../packages/storage/index.cjs');
const { id } = require('../packages/policy/index.cjs');
const { inventory } = require('../packages/storage/releases.cjs');

const repo = path.resolve(__dirname, '..');

async function startFixtureServer() {
  const hits = { cacheReqs: [] };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/frame') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><body><button id="fb" onclick="this.textContent=\'clicked\'">FrameBtn</button></body></html>'
      );
      return;
    }
    if (u.pathname === '/cache-test') {
      hits.cacheReqs.push({
        cc: req.headers['cache-control'] || '',
        pragma: req.headers.pragma || '',
      });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Set-Cookie': ['oe_http=secret1; HttpOnly; Path=/', 'oe_js=hello; Path=/'],
      });
      res.end(
        `<!doctype html><html><title>Cache ${hits.cacheReqs.length}</title><body><div id="hit">${hits.cacheReqs.length}</div></body></html>`
      );
      return;
    }
    if (u.pathname === '/popup') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><title>Popup Page</title><body><p>Opened popup</p></body></html>');
      return;
    }
    if (u.pathname === '/dashboard/settings') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><title>Settings</title><body><h1>Dashboard Settings</h1></body></html>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>Parity E2E</title></head>
<body style="font-family:Segoe UI;padding:24px;">
  <h1>Open Ego Parity E2E</h1>
  <div id="log">none</div>
  <button id="b1" onclick="document.getElementById('log').textContent='draft'">Save Draft</button>
  <button id="b2" onclick="document.getElementById('log').textContent='changes'">Save Changes</button>
  <button id="b3" onclick="document.getElementById('log').textContent='cancel'">Cancel</button>
  <button id="pop" onclick="window.open('/popup','_blank')">Open Popup</button>
  <button id="dlg" onclick="alert('Saved OK!')">Show Alert</button>
  <button id="nav" onclick="setTimeout(()=>location.href='/dashboard/settings',120)">Go Settings</button>
  <div style="margin-top:16px">
    <select id="single">
      <option value="us">United States</option>
      <option value="cn">China</option>
      <option value="jp">Japan</option>
    </select>
    <select id="multi" multiple size="3">
      <option value="a">Alpha</option>
      <option value="b">Beta</option>
      <option value="c">Gamma</option>
    </select>
  </div>
  <div id="rich" contenteditable="true" style="margin-top:16px;border:1px solid #888;min-height:60px;padding:8px;"></div>
  <iframe id="sub" src="/frame" style="margin-top:16px;width:240px;height:60px;border:1px solid #aaa;"></iframe>
  <div style="height:1200px"></div>
</body>
</html>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}`, hits };
}

async function testMcpStdio() {
  const proc = spawn(process.execPath, [path.join(repo, 'tools/host-browser.cjs')], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const lines = [];
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    const parts = buf.split('\n');
    buf = parts.pop();
    for (const line of parts) if (line.trim()) lines.push(JSON.parse(line));
  });
  const waitReply = async (reqId) => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      const hit = lines.find((x) => x.id === reqId);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('MCP timeout for id ' + reqId);
  };
  const send = (obj) => proc.stdin.write(JSON.stringify(obj) + '\n');
  send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'parity-e2e' } },
  });
  await waitReply(1);
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const list = await waitReply(2);
  assert.equal(list.result.tools.length, 72);
  assert.match(list.result.tools.find((t) => t.name === 'open_ego_fetch').description, /does NOT send HTTP/i);
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'open_ego_runtime', arguments: {} } });
  const rt = await waitReply(3);
  assert.equal(JSON.parse(rt.result.content[0].text).tools, 72);
  proc.kill();
  console.log('[PASS] MCP stdio round-trip (72 tools)');
}

async function testCliParity() {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-parity-cli-'));
  const cli = path.join(repo, 'apps/cli/index.cjs');
  const env = { ...process.env, OPEN_EGO_HOME: tmpHome };
  try {
    // Stateful open-ego session multi-round test
    const s1 = spawnSync(process.execPath, [cli, 'session', '--id=p-test', '-e', 'state.n = 40; return state.n;'], {
      encoding: 'utf8',
      env,
      windowsHide: true,
    });
    assert.equal(s1.status, 0, s1.stdout + s1.stderr);
    assert.equal(s1.stdout.trim(), '40');
    const s2 = spawnSync(process.execPath, [cli, 'session', '--id=p-test', '-e', 'state.n += 2; return state.n;'], {
      encoding: 'utf8',
      env,
      windowsHide: true,
    });
    assert.equal(s2.status, 0, s2.stdout + s2.stderr);
    assert.equal(s2.stdout.trim(), '42');
    const stop = spawnSync(process.execPath, [cli, 'session', 'stop', 'p-test'], {
      encoding: 'utf8',
      env,
      windowsHide: true,
    });
    assert.equal(stop.status, 0, stop.stdout + stop.stderr);
    console.log('[PASS] Stateful open-ego session multi-round persistence');

    // Firefox places.sqlite read-only bookmark import
    const fakeRoaming = path.join(tmpHome, 'roaming');
    const ffProfile = path.join(fakeRoaming, 'Mozilla', 'Firefox', 'Profiles', 'demo.default');
    fs.mkdirSync(ffProfile, { recursive: true });
    fs.writeFileSync(
      path.join(fakeRoaming, 'Mozilla', 'Firefox', 'profiles.ini'),
      '[Profile0]\nName=default\nIsRelative=1\nPath=Profiles/demo.default\n'
    );
    const db = new DatabaseSync(path.join(ffProfile, 'places.sqlite'));
    db.exec(
      'CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, title TEXT);'
    );
    db.exec(
      "INSERT INTO moz_places VALUES (1,'https://example.org/ff?tok=secret'), (2,'javascript:alert(1)'); INSERT INTO moz_bookmarks VALUES (10,2,NULL,NULL,'Toolbar'), (11,1,1,10,'FF Doc'), (12,1,2,10,'Bad');"
    );
    db.close();
    const imp = spawnSync(process.execPath, [cli, 'import', '--browser', 'firefox', '--profile', 'Default'], {
      encoding: 'utf8',
      env: { ...env, APPDATA: fakeRoaming },
      windowsHide: true,
    });
    assert.equal(imp.status, 0, imp.stdout + imp.stderr);
    const impData = JSON.parse(imp.stdout);
    assert.equal(impData.count, 1);
    assert.equal(impData.bookmarks[0].url, 'https://example.org/ff');
    console.log('[PASS] Firefox places.sqlite read-only bookmark import');

    // Signed release apply & rollback
    const relRoot = path.join(tmpHome, 'releases');
    const pair = crypto.generateKeyPairSync('ed25519');
    const pubFile = path.join(tmpHome, 'pub.pem');
    fs.writeFileSync(pubFile, pair.publicKey.export({ type: 'spki', format: 'pem' }));
    for (const ver of ['1.0.0', '1.1.0']) {
      const appDir = path.join(relRoot, ver, 'app');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(path.join(appDir, 'main.js'), `// ${ver}\n`);
      const m = JSON.stringify({ version: ver, files: inventory(appDir) });
      fs.writeFileSync(path.join(relRoot, ver, 'manifest.json'), m);
      fs.writeFileSync(
        path.join(relRoot, ver, 'manifest.sig'),
        crypto.sign(null, Buffer.from(m), pair.privateKey).toString('base64')
      );
    }
    assert.equal(
      spawnSync(
        process.execPath,
        [cli, 'upgrade', 'apply', '1.0.0', '--sig', path.join(relRoot, '1.0.0', 'manifest.sig'), '--pubkey', pubFile],
        { encoding: 'utf8', env, windowsHide: true }
      ).status,
      0
    );
    assert.equal(
      spawnSync(
        process.execPath,
        [cli, 'upgrade', 'apply', '1.1.0', '--sig', path.join(relRoot, '1.1.0', 'manifest.sig'), '--pubkey', pubFile],
        { encoding: 'utf8', env, windowsHide: true }
      ).status,
      0
    );
    const rb = spawnSync(process.execPath, [cli, 'upgrade', 'rollback'], { encoding: 'utf8', env, windowsHide: true });
    assert.deepEqual(JSON.parse(rb.stdout), { current: '1.0.0', previous: '1.1.0' });
    console.log('[PASS] Signed updater apply & rollback');
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
}

async function testLiveCamoucat() {
  runtime.ready();
  const { server, base, hits } = await startFixtureServer();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-parity-cam-'));
  const store = new Store(':memory:');
  const shieldStderr = [];
  const engine = new Camoucat({
    folder,
    cursorEnabled: true,
    logger: {
      info() {},
      warn: (m, d) => {
        if (m === 'shield.stderr') shieldStderr.push(d);
      },
      error: (m, d) => console.error('ENGINE ERR:', m, d),
      child() {
        return this;
      },
    },
  });
  const broker = new Broker(store, engine);
  const call = (s, op, args = {}, page = 'p1') =>
    broker.call('parity-agent', {
      spaceId: s.id,
      token: s.token,
      epoch: s.epoch,
      page,
      op,
      args,
      requestId: id('req_'),
    });

  try {
    const s = broker.addSpace({
      name: 'Parity E2E',
      owner: 'parity-agent',
      personal: false,
      allowed: [base],
      capabilities: ['read', 'navigate', 'interact', 'capture', 'files'],
    });
    const p = await broker.newPage(s, { url: base + '/' });
    await call(s, 'waitForLoadState', { state: 'load' });
    const entry = await engine.sessions.get(s.id);
    const view = engine.views.get(p.id);

    // Semantic selectors + live cursor toggle
    await call(s, 'click', { target: 'loc=role:button[name*="save"] >> nth=-1', label: 'Click Save Changes' });
    assert.equal(await call(s, 'evaluate', { extractor: 'text', target: '#log' }), 'changes');
    engine.setCursorEnabled(false);
    await call(s, 'click', { target: 'text="Save Draft"', label: 'Hidden cursor click' });
    assert.equal(await call(s, 'evaluate', { extractor: 'text', target: '#log' }), 'draft');
    engine.setCursorEnabled(true);
    await call(s, 'click', { target: 'text=canc', label: 'Click Cancel' });
    assert.equal(await call(s, 'evaluate', { extractor: 'text', target: '#log' }), 'cancel');
    await assert.rejects(call(s, 'evaluate', { extractor: 'count', css: 'a[href^="http"]' }), {
      code: 'INVALID_SELECTOR',
    });

    // Iframe click with frame bounding offset cursor HUD
    await call(s, 'click', { target: '#fb', frame: 1, label: 'Click iframe btn' });
    assert.equal(await call(s, 'evaluate', { extractor: 'text', target: '#fb', frame: 1 }), 'clicked');

    // selectOption {index}, multi, null
    await call(s, 'selectOption', { target: '#single', value: { index: 2 } });
    assert.equal(await view.page.evaluate(() => document.getElementById('single').value), 'jp');
    await call(s, 'selectOption', { target: '#multi', value: [{ index: 0 }, { label: 'Gamma' }] });
    await call(s, 'selectOption', { target: '#multi', value: null });
    assert.deepEqual(
      await view.page.evaluate(() => [...document.getElementById('multi').selectedOptions].map((o) => o.value)),
      []
    );

    // Rich paste XSS sanitization
    await call(s, 'click', { target: '#rich', label: 'Focus rich editor' });
    const pasteRes = await call(s, 'keyboard.paste', {
      value: {
        text: 'Hello bold',
        html: '<p><b>Bold</b><script>window.__xss=1</script><img src="x" onerror="window.__xss=2"><a href="javascript:alert(1)">bad</a><a href="https://example.org/ok">good</a></p>',
      },
    });
    assert.equal(pasteRes.html, true);
    const rich = await view.page.evaluate(() => ({
      xss: window.__xss || null,
      scripts: document.querySelectorAll('#rich script').length,
      imgs: document.querySelectorAll('#rich img').length,
      hrefs: [...document.querySelectorAll('#rich a')].map((a) => a.getAttribute('href')),
    }));
    assert.deepEqual(rich, { xss: null, scripts: 0, imgs: 0, hrefs: [null, 'https://example.org/ok'] });

    // Inline alert dialog receipt + acceptDialog
    const dlgReceipt = await call(s, 'click', { target: '#dlg', label: 'Trigger alert' });
    assert.equal(dlgReceipt.dialog?.type, 'alert');
    await call(s, 'acceptDialog');

    // Async popup event
    await call(s, 'click', { target: '#pop', label: 'Open popup' });
    const popEvt = await call(s, 'waitForEvent', { type: 'popup', after: 0, timeout: 4000 });
    assert.equal(popEvt.type, 'popup');

    // waitForURL prefix match
    await call(s, 'click', { target: '#nav', label: 'Navigate settings' });
    assert.equal(
      await call(s, 'waitForURL', { url: base + '/dashboard', match: 'prefix', timeout: 5000 }),
      base + '/dashboard/settings'
    );

    // reload({ ignoreCache: true }) + deleteCookie + clearOriginData + setPermission
    await call(s, 'goto', { url: base + '/cache-test' });
    await call(s, 'waitForLoadState', { state: 'load' });
    const beforeHits = hits.cacheReqs.length;
    await call(s, 'reload', { ignoreCache: true });
    await call(s, 'waitForLoadState', { state: 'load' });
    assert.equal(hits.cacheReqs.length, beforeHits + 1);
    assert.match(hits.cacheReqs.at(-1).cc, /no-cache/i);

    await view.page.evaluate(() => {
      localStorage.setItem('oe_k', '1');
      sessionStorage.setItem('oe_s', '1');
    });
    const delRes = await call(s, 'deleteCookie', { name: 'oe_http' });
    assert.equal(delRes.deleted, 'oe_http');
    const cookiesAfterDel = await entry.context.cookies();
    assert.equal(
      cookiesAfterDel.some((c) => c.name === 'oe_http'),
      false
    );
    assert.equal(
      cookiesAfterDel.some((c) => c.name === 'oe_js'),
      true
    );

    const clrRes = await call(s, 'clearOriginData', { types: ['cookies', 'localStorage', 'sessionStorage'] });
    assert.deepEqual(clrRes.cleared.sort(), ['cookies', 'localStorage', 'sessionStorage']);
    assert.equal((await entry.context.cookies()).length, 0);
    assert.equal(await view.page.evaluate(() => localStorage.getItem('oe_k')), null);

    const permGrant = await call(s, 'setPermission', { permission: 'geolocation', setting: 'granted' });
    assert.equal(permGrant.effective, 'granted');
    const permClear = await call(s, 'setPermission', { permission: 'geolocation', setting: 'denied' });
    assert.equal(permClear.effective, 'cleared');

    // Out-of-origin guard on storage/permission APIs
    await assert.rejects(call(s, 'clearOriginData', { origin: 'https://evil.example' }), { code: 'ORIGIN_DENIED' });
    await assert.rejects(
      call(s, 'setPermission', { permission: 'geolocation', setting: 'granted', origin: 'https://evil.example' }),
      {
        code: 'ORIGIN_DENIED',
      }
    );

    assert.equal(entry.shield.dead, undefined);
    assert.equal(shieldStderr.length, 0, JSON.stringify(shieldStderr));
    console.log('[PASS] Live Camoucat + Win32 smooth AgentCursorHud + iframe + storage/cookie/permission E2E');
    await broker.finish(s, []);
  } finally {
    await engine.close().catch(() => {});
    broker.shutdown();
    store.close();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

(async () => {
  await testMcpStdio();
  await testCliParity();
  await testLiveCamoucat();
  console.log('\nPARITY E2E PASSED!');
})().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exitCode = 1;
});
