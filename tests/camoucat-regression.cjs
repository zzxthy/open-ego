'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const a = require('node:assert/strict');
const { start } = require('../fixtures/regression-site.cjs');
const { createHost } = require('../engines/camoucat/host.cjs');
const { connect } = require('../packages/sdk/index.cjs');
const { sleep } = require('../packages/policy/index.cjs');
const { execFileSync } = require('node:child_process');

async function run() {
  const site = await start();
  site.origins = [site.base, site.peer];
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-regression-'));
  const host = await createHost({ folder, site });
  const { broker, engine } = host;
  const events = [];
  const starts = [];
  const check = (label) => {
    events.push(label);
    console.log('PASS', label);
  };
  try {
    const api = await connect({ folder: host.pipe.folder, code: host.pipe.issue().code, label: 'native regression' });
    const open = async (name, n = 1, caps = ['navigate', 'interact']) => {
      const s = broker.addSpace({
        name,
        owner: api.credentials.client,
        personal: false,
        allowed: site.origins,
        capabilities: caps,
      });
      const before = performance.now();
      const p = await broker.newPage(s, { url: site.base + '/' + n });
      const task = await api.useTaskSpace({ spaceId: s.id, token: s.token });
      const { shield, context } = await engine.sessions.get(s.id);
      a.equal(shield.state.mode, 'running');
      starts.push({ name, readyMs: Math.round(performance.now() - before), windows: shield.state.windows });
      return { task, s, p, page: task.page(), pg: context.pages()[0], context, shield };
    };
    const { task, s, page, pg, context, shield } = await open('核对团队资料');
    site.set('query', 1);
    await page.fill('#query', 'Atlas');
    await page.press('#query', 'Enter');
    await page.waitForSelector('#result[data-ok]', { timeout: 2500 });
    a.equal(site.receipts.length, 1);
    a.equal(site.receipts[0].value, 'ATLAS:2');
    a.equal(s.state, 'running');
    await page.goto(site.base + '/1');
    await page.fill('#query', 'Atlas');
    await page.click('button');
    await page.waitForSelector('#result[data-ok]', { timeout: 2500 });
    a.equal(site.receipts.length, 2);
    check('GET search by Enter and button, one receipt each');
    const original = '<form><input type="search" id="q" name="q"><button>搜索</button></form>';
    const forms = [
      original.replace('<form>', '<form method="post">'),
      original.replace('<form>', '<form action="/delete">'),
      original.replace('<form>', '<form action="' + site.peer + '/search">'),
      original.replace('<button>', '<button formmethod="post">'),
      original.replace('<button>', '<button formaction="/change">'),
      original.replace('<button>', '<input type="hidden" name="intent" value="write"><button>'),
      original.replace('搜索', '删除'),
      original.replace('<form>', '<form target="_blank">'),
    ];
    for (const form of forms) {
      await pg.evaluate((markup) => {
        document.querySelector('form').outerHTML = markup;
        window.submits = 0;
        document.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          window.submits++;
        };
      }, form);
      await page.press('#q', 'Enter');
      a.equal(await pg.evaluate(() => window.submits), 1, form);
      a.equal(s.state, 'running');
      a.equal(shield.state.mode, 'running');
    }
    check('All eight forms reach the page exactly once without browser intervention');
    const previews = path.resolve('out/toolbar');
    fs.mkdirSync(previews, { recursive: true });
    const toolbar = async (state, action) => {
      await shield.chain;
      a.equal(shield.state.mode, state);
      const file = path.join(previews, state + '.png');
      const args = ['-NoProfile', '-File', path.join(__dirname, 'toolbar.ps1'), String(shield.proc.pid), file];
      if (action) args.push(action);
      execFileSync('powershell.exe', args, { windowsHide: true, timeout: 15000 });
      a.ok(fs.statSync(file).size > 1200);
    };
    await toolbar('running');
    await task.handOff();
    await toolbar('waiting', '接管');
    for (let i = 0; i < 50 && s.state !== 'manual'; i++) await sleep(50);
    a.equal(s.state, 'manual');
    await toolbar('manual', '交还并继续');
    await task.waitForControl({ timeout: 4500 });
    check('Native toolbar buttons gave and returned control on the same page');
    await page.goto(site.base + '/9');
    const before = site.receipts.length;
    const link = (await page.snapshot()).frames[0].items.find((x) => x.role === 'link');
    const pending = page.waitForEvent('popup', { timeout: 3500 });
    pending.catch(() => {});
    await page.click(link.ref);
    const popup = await pending;
    await popup.waitForSelector('#result[data-ok]', { timeout: 2600 });
    a.equal((await task.pages()).length, 2);
    a.equal(context.pages().length, 2);
    a.equal(site.receipts.length, before + 1);
    a.equal(site.receipts.at(-1).value, 'ORDER:881');
    await popup.close();
    await pg.evaluate(() => (document.querySelector('#detail').href = 'https://example.invalid/'));
    await a.rejects(page.click('#detail'), { code: 'ORIGIN_DENIED' });
    a.equal(context.pages().length, 1);
    await pg.evaluate(() => {
      const anchor = document.querySelector('#detail');
      anchor.href = '/order/881';
      anchor.onclick = (e) => {
        e.preventDefault();
        window.prevented = true;
      };
    });
    await page.click('#detail');
    a.equal(await pg.evaluate(() => window.prevented), true);
    a.equal(context.pages().length, 1);
    a.equal(site.receipts.length, before + 1);
    check('One real popup, foreign origin denied, cancelled link not replayed');
    await task.cancel();
    for (let i = 0; i < 80 && engine.sessions.size; i++) await sleep(100);
    a.equal(engine.sessions.size, 0);
    a.equal(engine.views.size, 0);
    a.equal(s.pages.size, 0);
    check('Stopped task released session, views and tab records');
    const all = await Promise.allSettled([open('First', 9, ['interact']), open('Second', 9)]);
    for (const r of all) if (r.status === 'rejected') throw r.reason;
    const [left, right] = all.map((r) => r.value);
    a.notEqual(left.shield.state.pid, right.shield.state.pid);
    await a.rejects(left.page.click('#detail'), { code: 'CAPABILITY_DENIED' });
    await host.action({ op: 'take', key: left.s.id, epoch: left.s.epoch });
    const states = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        [
          "Add-Type -Namespace QA -Name Input -MemberDefinition '" +
            '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowEnabled(System.IntPtr hwnd);\'',
          ...[left, right].map(
            (x) => '[QA.Input]::IsWindowEnabled((Get-Process -Id ' + x.shield.state.pid + ').MainWindowHandle)'
          ),
        ].join('\n'),
      ],
      { windowsHide: true, encoding: 'utf8' }
    );
    a.deepEqual(states.trim().split(/\s+/), ['True', 'False']);
    a.equal(left.context.pages().length, 1);
    a.equal(right.context.pages().length, 1);
    check('Concurrent shields isolate user takeover and navigation permission');
    await left.task.cancel();
    await right.task.cancel();
    console.log('Window startup through first navigation', starts);
    fs.mkdirSync('out', { recursive: true });
    fs.writeFileSync(
      'out/camoucat-regression.json',
      JSON.stringify({ events, starts, completed: new Date().toISOString() }, null, 2)
    );
  } finally {
    await host.close();
    if (path.dirname(folder) === os.tmpdir() && path.basename(folder).startsWith('oe-regression-'))
      await fs.promises.rm(folder, { force: true, recursive: true, maxRetries: 5 });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
