'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../packages/storage/index.cjs');
const { PersonalSpaces } = require('../engines/camoucat/spaces.cjs');
const { brandWindowIcons } = require('../engines/camoucat/branding.cjs');
const { createHost } = require('../engines/camoucat/host.cjs');

test('PersonalSpaces tracks real browser PIDs and supports opt-in chromeless consoleMode', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-spaces-pid-'));
  const store = new Store(':memory:');
  try {
    const standard = new PersonalSpaces(store, dir, false);
    a.equal(standard.consoleMode, false);
    standard.live.set('home', { pid: 1001, browserPid: 0, profile: dir });
    a.equal(standard.primaryBrowserPid, 1001);
    standard.rememberBrowserPid(1001, 2048);
    a.equal(standard.primaryBrowserPid, 2048);

    const appShell = new PersonalSpaces(store, dir, false, { consoleMode: true });
    a.equal(appShell.consoleMode, true);
    const guestShell = new PersonalSpaces(store, dir, true, { consoleMode: true });
    a.equal(guestShell.consoleMode, false);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('brandWindowIcons copies Open Ego icon into Camoucat default chrome icon slots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-brand-ico-'));
  try {
    brandWindowIcons(dir);
    for (const name of ['main-window.ico', 'default.ico']) {
      const dest = path.join(dir, 'browser', 'chrome', 'icons', 'default', name);
      a.equal(fs.existsSync(dest), true);
      a.ok(fs.statSync(dest).size > 1000);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createHost exposes arrangeWindows, spaceStatus, and privacy-safe captureSpacePreview', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-host-platform-'));
  const host = await createHost({ folder: dir, guest: true });
  t.after(async () => {
    await host.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  a.equal(await host.spaceStatus('missing_space'), null);
  a.equal(await host.captureSpacePreview('missing_space'), null);

  const arranged = await host.arrangeWindows('split');
  a.deepEqual(arranged, { ok: true, mode: 'split', arranged: 0 });
  const fallbackMode = await host.arrangeWindows('invalid_mode');
  a.deepEqual(fallbackMode, { ok: true, mode: 'split', arranged: 0 });
});
