'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const runtime = require(path.join(root, 'engines/camoucat/runtime.cjs'));
const { createHost } = require(path.join(root, 'engines/camoucat/host.cjs'));
const { resident } = require(path.join(root, 'engines/camoucat/resident.cjs'));
const { fixture } = require(path.join(root, 'fixtures/site.cjs'));
const { sleep } = require(path.join(root, 'packages/policy/index.cjs'));

async function run() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-panel-'));
  const host = await createHost({ folder });
  let browser;
  let app;
  let site;
  try {
    // Dispatch is tested here in isolation. tray.e2e.cjs checks real HWNDs.
    const selected = [];
    const open = host.personal.open.bind(host.personal);
    host.personal.open = async (key) => {
      selected.push(key);
      return true;
    };
    const other = host.personal.change('create', null, { name: '工作空间' });
    browser = await require(runtime.driver).firefox.launch({ executablePath: runtime.exe, headless: true });
    const page = await browser.newPage({ viewport: { width: 1160, height: 760 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(host.url + '.home');
    await page.waitForSelector('#current:enabled');
    assert.equal(await page.locator('#current').inputValue(), 'home');
    assert.doesNotMatch(await page.locator('body').innerText(), /Camoucat/i);
    await page.selectOption('#current', other);
    await page.waitForSelector('#current:enabled');
    assert.deepEqual(selected, [other]);
    await page.click('#overview');
    await page.locator('.thumb[aria-label="Open 工作空间"], .thumb[aria-label="打开 工作空间"]').waitFor();
    assert.equal(await page.locator('.start-preview').count(), 2);
    assert.doesNotMatch(await page.locator('body').innerText(), /Camoucat|打开独立窗口/i);
    await page.screenshot({ path: 'out/space-switch.png' });
    await page.locator('.thumb[aria-label="Open 工作空间"], .thumb[aria-label="打开 工作空间"]').click();
    await page.waitForSelector('#home');
    assert.deepEqual(selected, [other, other]);
    assert.equal(page.context().pages().length, 1);
    host.personal.open = open;
    host.store.set('preheat', false);
    site = await fixture();
    app = await resident(host, { hidden: true });
    for (const [key, url] of [
      ['home', '/'],
      [other, '/verify'],
    ]) {
      host.personal.url = site.base + url + '#fixture';
      await open(key);
      for (let i = 0; i < 120 && !host.personal.previews.has(key); i++) await sleep(125);
      const row = host.state().personal.find((s) => s.id === key);
      assert.ok(row.preview, 'no native preview for ' + key);
      assert.ok(!JSON.stringify(host.state()).includes('data:image'));
      await assert.rejects(host.action({ op: 'personalPreview', key, value: 'expired' }), {
        code: 'PREVIEW_UNAVAILABLE',
      });
      console.log('Preview available', key);
    }
    await page.click('#overview');
    await page.waitForFunction(() => document.querySelectorAll('.personal .thumb img').length === 2);
    const src = await page.locator('.personal .thumb img').evaluateAll((nodes) => nodes.map((x) => x.src));
    assert.notEqual(src[0], src[1]);
    assert.equal(src[0], host.personal.previews.get('home').src);
    assert.equal(src[1], host.personal.previews.get(other).src);
    await page.screenshot({ path: 'out/space-previews.png' });
    assert.deepEqual(errors, []);
    console.log('PASS personal picker, overview, home and branding');
  } finally {
    await browser?.close();
    await app?.quit();
    await app?.stop();
    site?.close();
    await host.close();
    if (path.dirname(folder) === os.tmpdir() && path.basename(folder).startsWith('oe-panel-'))
      await fs.promises.rm(folder, { force: true, recursive: true, maxRetries: 5 });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
