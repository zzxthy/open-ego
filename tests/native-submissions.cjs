'use strict';
// Send only fixed, synthetic forms to two random loopback origins. No form
// handlers on the test page and no changes to the browser's submit behavior.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { once } = require('node:events');
const a = require('node:assert/strict');
const build = require('../tools/inputs.cjs').verify().inputs.sha256;
const pkg = require('../package.json');
const releasesDir = path.join(process.env.LOCALAPPDATA, 'OpenEgoDev', 'releases');
const found =
  fs.existsSync(releasesDir) &&
  fs
    .readdirSync(releasesDir)
    .find(
      (d) => d.startsWith('Open-Ego-win-x64-' + pkg.version + '-') || d === 'Open-Ego-Camoucat-' + build.slice(0, 12)
    );
const root = found ? path.join(releasesDir, found, 'Open Ego') : path.resolve(__dirname, '..');
const dep = (f) => require(path.join(root, f));
a.equal(dep('tools/inputs.cjs').verify().inputs.sha256, build);
const receipts = [];
const rows = [];
let forms;
async function listen() {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const url = new URL(req.url, 'http://127.0.0.1:' + req.socket.localPort);
    if (req.headers.host !== url.host) {
      res.writeHead(400);
      res.end();
      return;
    }
    if (url.pathname === '/form') {
      const i = Number(url.searchParams.get('i'));
      const item = forms[i];
      res.end(
        '<!doctype html><title>Test ' +
          i +
          '</title><form action="/receive/' +
          i +
          '" ' +
          item.attrs +
          '><input type="search" id="q" name="q">' +
          (item.extra || '') +
          '<button id="submit" ' +
          (item.over || '') +
          '>' +
          (item.label || '搜索') +
          '</button></form>'
      );
    } else if (url.pathname.startsWith('/receive/')) {
      let data = '';
      for await (const chunk of req) data += chunk;
      const params = req.method === 'POST' ? new URLSearchParams(data) : url.searchParams;
      receipts.push({ path: url.pathname, origin: url.origin, method: req.method, fields: [...params] });
      res.end('<!doctype html><title>Received</title><h1 id="done">Received ' + receipts.length + '</h1>');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
async function run() {
  const servers = await Promise.all([listen(), listen()]);
  const origins = servers.map((s) => 'http://127.0.0.1:' + s.address().port);
  const [home, other] = origins;
  forms = [
    { name: 'POST 表单', attrs: 'method="post"', method: 'POST' },
    { name: '非搜索目标', attrs: '', over: 'formaction="/receive/operation" ', dest: 'operation' },
    { name: '跨已授权来源', attrs: '', over: 'formaction="' + other + '/receive/2"', peer: true },
    { name: '按钮改写方法', attrs: '', over: 'formmethod="post"', method: 'POST' },
    { name: '按钮改写目标', attrs: '', over: 'formaction="/receive/change"', dest: 'change' },
    { name: '隐藏字段', attrs: '', extra: '<input type="hidden" name="intent" value="write">' },
    { name: '操作按钮', attrs: '', label: '删除', click: true },
    { name: '新标签表单', attrs: 'target="_blank"' },
  ];
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-form-check-'));
  const site = {
    origins,
    base: home,
    close: () =>
      servers.forEach((s) => {
        s.closeAllConnections();
        s.close();
      }),
  };
  const host = await dep('engines/camoucat/host.cjs').createHost({ folder: temp, site });
  try {
    const api = await dep('packages/sdk/index.cjs').connect({
      folder: host.pipe.folder,
      code: host.pipe.issue().code,
      label: 'Test owner',
    });
    const s = host.broker.addSpace({
      name: '表单核对',
      owner: api.credentials.client,
      personal: false,
      allowed: origins,
      capabilities: ['read', 'interact', 'navigate'],
    });
    await host.broker.newPage(s, { url: home + '/form?i=0' });
    const task = await api.useTaskSpace({ spaceId: s.id, token: s.token });
    const page = task.page();
    const epoch = s.epoch;
    for (const [i, item] of forms.entries()) {
      if (i) await page.goto(home + '/form?i=' + i);
      await page.fill('#q', 'Test-' + i);
      const popup = i === 7 ? page.waitForEvent('popup', { timeout: 4000 }) : null;
      popup?.catch(() => {});
      if (item.click) await page.click('#submit');
      else await page.press('#q', 'Enter');
      const target = popup ? await popup : page;
      await target.waitForSelector('#done', { timeout: 5000 });
      a.equal(receipts.length, i + 1);
      const actual = receipts[i];
      a.equal(actual.path, '/receive/' + (item.dest || i));
      a.equal(actual.origin, item.peer ? other : home);
      a.equal(actual.method, item.method || 'GET');
      a.deepEqual(actual.fields, [['q', 'Test-' + i], ...(i === 5 ? [['intent', 'write']] : [])]);
      a.equal(s.state, 'running');
      a.equal(s.epoch, epoch);
      rows.push({ case: item.name, ...actual, state: s.state, epoch: s.epoch });
      console.log('PASS', item.name, actual.method, actual.path);
      if (popup) await target.close();
    }
    a.equal(receipts.length, 8);
    await task.finish({ keep: [] });
    fs.mkdirSync('out/submissions', { recursive: true });
    fs.writeFileSync('out/submissions/forms.json', JSON.stringify({ build, origins, rows }, null, 2));
  } finally {
    await host.close();
    if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('oe-form-check-'))
      await fs.promises.rm(temp, { force: true, recursive: true, maxRetries: 5 });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
