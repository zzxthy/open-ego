'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const a = require('node:assert/strict');
const { createHost } = require('../engines/camoucat/host.cjs');
const { fixture } = require('../fixtures/site.cjs');
const { connect } = require('../packages/sdk/index.cjs');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { sleep } = require('../packages/policy/index.cjs');
const runtime = require('../engines/camoucat/runtime.cjs');
function verifyNative(pid, enabled) {
  a.ok(Number.isInteger(pid));
  const script = `
Add-Type -Namespace Native -Name InputState -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowEnabled(System.IntPtr hwnd);'
$w=(Get-Process -Id ${pid}).MainWindowHandle
if($w -eq [IntPtr]::Zero){throw 'No native browser window'}
[Native.InputState]::IsWindowEnabled($w)
`;
  const state = require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
    windowsHide: true,
    encoding: 'utf8',
  });
  a.equal(state.trim(), enabled ? 'True' : 'False');
}

async function run() {
  runtime.ready();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'Open Ego 原版-'));
  const folder = path.join(temp, 'OpenEgoCamoucat');
  const site = await fixture();
  const host = await createHost({ folder, site });
  const ipc = path.join(folder, 'ipc');
  const mcp = spawn(process.execPath, [path.resolve(__dirname, '../tools/host-browser.cjs')], {
    env: { ...process.env, LOCALAPPDATA: temp },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const replies = createInterface({ input: mcp.stdout })[Symbol.asyncIterator]();
  let serial = 1;
  async function rpc(method, params = {}, notify = false) {
    const id = notify ? undefined : serial++;
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id }) + '\n');
    if (notify) return;
    const reply = JSON.parse((await replies.next()).value);
    a.equal(reply.id, id);
    return reply;
  }
  const invoke = async (op, args, error) => {
    const reply = await rpc('tools/call', { name: 'open_ego_' + op, arguments: args });
    const result = reply.result;
    a.ok(result, JSON.stringify(reply.error));
    const data = JSON.parse(result.content[0].text);
    if (error) {
      a.equal(data.code, error);
      return data;
    }
    a.ok(!result.isError, op + ' ' + JSON.stringify(data));
    if (op === 'screenshot') a.equal(Buffer.from(result.content[1].data, 'base64').toString('hex', 0, 4), '89504e47');
    return data;
  };
  let panel;
  try {
    const bootUrl = host.url;
    a.ok(!bootUrl.includes('#') && bootUrl.includes('/bootstrap/bt_'));
    const address = new URL(bootUrl);
    const attack = await fetch(address.origin + '/command', { method: 'POST', body: '{}' });
    a.equal(attack.status, 403);
    panel = await require(runtime.driver).firefox.launch({ executablePath: runtime.exe, headless: true });
    const ui = await panel.newPage();
    ui.setDefaultTimeout(8000);
    await ui.goto(bootUrl);
    const replayBoot = await fetch(bootUrl, { redirect: 'manual' });
    a.equal(replayBoot.status, 403);
    await ui.locator('#connections').click();
    await ui.locator('#pair').click();
    await ui.waitForFunction(() => document.querySelector('#code').textContent.length > 0);
    const code = await ui.locator('#code').textContent();
    const api = await connect({ folder: ipc, code, label: 'Test MCP' });
    await ui.locator('#close').click();
    await ui.locator('#spaces').click();
    await ui.getByRole('button', { name: /New Personal Space|新建个人空间/ }).click();
    await ui.locator('#spaceName').fill('研发');
    await ui.locator('#proxy').fill('127.0.0.1:99999');
    await ui.locator('#saveNetwork').click();
    await ui.locator('#networkError').waitFor();
    a.equal(host.state().personal.length, 1);
    await ui.locator('#proxy').fill('192.0.2.11:8080');
    await ui.locator('#saveNetwork').click();
    await ui.locator('#network').waitFor({ state: 'hidden' });
    const key = host.state().personal.find((p) => p.name === '研发').id;
    await ui.getByText(/(?:Proxy|IP 代理) · http:\/\/192\.0\.2\.11:8080/).click();
    await ui.locator('#proxy').fill('socks5://192.0.2.12:1080');
    await ui.screenshot({ path: path.resolve('out/space-proxy-panel.png') });
    await ui.locator('#saveNetwork').click();
    await ui.locator('#network').waitFor({ state: 'hidden' });
    a.equal(host.state().personal.find((p) => p.id === key).proxy, 'socks5://192.0.2.12:1080');
    a.equal(host.state().personal.find((p) => p.id === 'home').proxy, '');
    await host.action({ op: 'pin', key });
    await host.action({ op: 'rename', key, value: '研发资料' });
    await ui.getByRole('button', { name: /(?:Open |打开 )研发资料/ }).waitFor();
    a.equal(host.state().personal[0].id, key);
    await ui.locator('#back').click();
    fs.writeFileSync(path.join(ipc, 'client.json'), JSON.stringify({ credentials: api.credentials }));
    await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'qa' } });
    await rpc('notifications/initialized', {}, true);
    const list = (await rpc('tools/list')).result.tools;
    a.ok(list.length > 40);
    console.log('Panel, pairing, MCP tools:', list.length);
    const request = invoke('createTaskSpace', {
      name: '本地测试',
      url: site.base + '/',
      allowed: site.origins,
      proxy: 'http://192.0.2.13:8888',
      capabilities: ['read', 'interact', 'navigate', 'capture', 'files'],
    });
    request.catch(() => {});
    await ui.locator('#pending').click();
    a.equal(await ui.locator('#requests input').inputValue(), 'http://192.0.2.13:8888');
    await ui.locator('#requests input').fill('');
    await ui.getByText(/^(?:Allow|允许)$/).click();
    const { spaceId } = await request;
    const call = (op, args, err) => invoke(op, { spaceId, ...args }, err);
    const space = host.broker.getSpace(spaceId);
    const entry = await host.engine.sessions.get(spaceId);
    a.equal(space.proxy, '');
    const shield = entry.shield;
    const pg = entry.context.pages()[0];
    a.equal(shield.state.mode, 'running');
    verifyNative(shield.state.pid, false);
    console.log('Native task', shield.state);
    const snap = await call('snapshot', { scope: 'full_page' });
    const ref = snap.frames[0].items.find((x) => x.name === '计数').ref;
    const batch = await call('batch', {
      steps: [
        { op: 'click', args: { target: ref } },
        { op: 'evaluate', args: { target: '#counter', extractor: 'text' } },
      ],
    });
    a.equal(batch[1], '1');
    await call('fill', { target: '#query', value: 'Atlas' });
    a.equal(await pg.locator('#query').inputValue(), 'Atlas');
    await call('screenshot');
    await call('goto', { url: 'https://example.invalid/' }, 'ORIGIN_DENIED');
    await call('handOff');
    await shield.chain;
    a.equal(shield.state.mode, 'waiting');
    await ui.getByText(/^(?:Waiting|等待用户)$/).waitFor();
    await ui.getByText(/^(?:Take Over|接管)$/).click();
    await wait(() => shield.state.mode === 'manual');
    verifyNative(shield.state.pid, true);
    await call('snapshot', {}, 'CONTROL_LOST');
    await pg.locator('#inc').click();
    const personal = await entry.context.newPage();
    await personal.goto(site.base + '/grid');
    await ui.getByText(/^(?:Share Read-Only|只读共享此页)$/).click();
    await ui.getByText(/^(?:Revoke Share|撤销共享)$/).waitFor();
    await ui.getByText(/^(?:Hand Back|交还并继续)$/).click();
    await call('waitForControl', { timeout: 9000 });
    a.equal(shield.state.mode, 'running');
    verifyNative(shield.state.pid, false);
    const adopted = await call('adopt', { page: 'p2' });
    a.equal(adopted.openedBy, 'user');
    await call('snapshot', { page: 'p2' });
    await call('click', { page: 'p2', target: '#next' }, 'USER_PAGE_READ_ONLY');
    await call('release', { page: 'p2' });
    await call('snapshot', { page: 'p2' }, 'PAGE_NOT_FOUND');
    a.equal(personal.isClosed(), false);
    await call('click', { target: ref }, 'STALE_REFERENCE');
    a.equal(await call('evaluate', { target: '#counter', extractor: 'text' }), '2');
    console.log('Handback, epoch, same document and stale ref OK');
    const child = await call('newPage', { url: site.base + '/grid' });
    a.equal((await call('tabs')).length, 2);
    await call('close', { page: child.label });
    await call('goto', { url: site.base + '/lab' });
    await call('waitForSelector', { target: '#text' });
    const frames = await call('snapshot', { scope: 'full_page' });
    a.equal(frames.frames.length, 2);
    const fixtureFile = path.join(folder, 'sample.txt');
    fs.writeFileSync(fixtureFile, 'sample');
    host.engine.chooseFile = async (mode) => {
      a.equal(mode, 'pick');
      return fixtureFile;
    };
    const chooser = await call('click', { target: '#upload' });
    a.equal((await call('waitForFileChooser', { after: 0 })).id, chooser.id);
    await call('fileChooser_setFiles', { chooser: chooser.id });
    a.equal(await pg.locator('#upload').evaluate((input) => input.files[0].size), 6);
    console.log('File selection with synthetic picker OK');
    await call('click', { target: { css: 'a[download]', nth: 0 } });
    const file = await call('waitForEvent', { type: 'download', after: 0, timeout: 3500 });
    a.ok((await call('download_path', { id: file.id })).startsWith('open-ego://artifact/'));
    await call('download_delete', { id: file.id });
    await call('click', { target: '#send' });
    await call('waitForURL', { url: site.base + '/write', timeout: 4500 });
    a.equal(site.stats.writes, 1);
    a.equal(space.state, 'running');
    await call('goto', { url: site.base + '/verify' });
    const verify = await call('snapshot');
    a.ok(JSON.stringify(verify).includes('验证码演练'));
    await call('screenshot', {}, 'CAPTURE_DENIED');
    a.equal(space.state, 'running');
    await call('handOff');
    a.equal(space.state, 'waiting');
    await call('cancel');
    await wait(() => !host.engine.sessions.size);
    console.log('Tabs, frames, one POST, explicit Agent handoff and cancellation OK');
    await host.action({ op: 'revoke', key: api.credentials.client });
    await invoke('listTaskSpaces', {}, 'NOT_PAIRED');
    console.log('Revocation OK');
  } finally {
    mcp.stdin.end();
    await panel?.close();
    await host.close();
    if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('Open Ego 原版-'))
      await fs.promises.rm(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}
async function wait(fn) {
  for (let i = 0; i < 120; i++) {
    if (fn()) return;
    await sleep(100);
  }
  throw Error('Timed out');
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
