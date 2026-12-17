'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const a = require('node:assert/strict');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { fixture } = require('../fixtures/site.cjs');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const { launch } = require(path.join(root, 'tools/launch.cjs'));
const { connect } = require(path.join(root, 'packages/sdk/index.cjs'));
const { sleep } = require(path.join(root, 'packages/policy/index.cjs'));
const { verify } = require(path.join(root, 'tools/inputs.cjs'));
const ps = async (script) =>
  (
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 25000,
    })
  ).stdout.trim();

async function wait(test, name, ms = 45000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw Error('Timeout: ' + name);
    await sleep(60);
  }
}

async function waitEqual(read, expected, name, ms = 5000) {
  const end = Date.now() + ms;
  let actual;
  for (;;) {
    actual = await read();
    try {
      a.deepEqual(actual, expected);
      return actual;
    } catch (err) {
      if (Date.now() > end) throw new Error(`${name}: ${err.message}`);
      await sleep(120);
    }
  }
}
async function run() {
  const room = async () => {
    const bytes = os.freemem();
    const kib = Number(await ps('(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'));
    const minRam = process.env.CI ? 1.5 * 1024 ** 3 : 2 * 1024 ** 3;
    a.ok(bytes >= minRam && kib >= 3 * 1024 ** 2, 'Skip browser test: insufficient free memory');
  };
  await room();
  const revision = verify().inputs.sha256;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'open-ego-tray-'));
  const old = process.env.LOCALAPPDATA;
  const report = { revision, started: new Date().toISOString(), tasks: [] };
  const site = await fixture();
  let host;
  let app;
  let main;
  try {
    process.env.LOCALAPPDATA = temp;
    const ready = Promise.withResolvers();
    main = launch(['--tray'], (_status, context) => ready.resolve(context));
    main.catch(ready.reject);
    ({ host, app } = await ready.promise);
    const warm = () => host.engine.standby.state === 'warm';
    await wait(warm, 'initial standby');
    a.equal(host.personal.live.size, 0);
    const api = await connect({ folder: host.pipe.folder, code: host.pipe.issue().code, label: 'Tray QA' });
    report.trayPid = app.pid;
    const standby = await host.engine.standby.slot.ready;
    a.equal(standby.contexts().length, 0);
    await room();
    console.log('Ready in background, no tabs or task contexts');
    const reopen = async (key = 'home') => {
      const again = Promise.withResolvers();
      const second = launch([], (status) => again.resolve(status));
      second.catch(again.reject);
      a.equal(await again.promise, 'existing');
      await second;
      await wait(() => host.personal.live.has(key), 'open ' + key, 5000);
    };
    await reopen();
    const findWindow = async (entry) => {
      const find = await ps(
        "$p='" +
          entry.profile.replaceAll("'", "''") +
          "';for($i=0;$i -lt 45;$i++){" +
          ' $rows=Get-CimInstance Win32_Process -Filter "Name=\'camoucat.exe\'" | Where-Object {$_.CommandLine.Contains($p) -and $_.CommandLine.Contains("-profile ")};' +
          ' foreach ($row in $rows) {$w=Get-Process -Id $row.ProcessId -ErrorAction SilentlyContinue; if($w.MainWindowHandle -ne 0 -and $w.MainWindowTitle -like "*Open Ego*"){Write-Output "$($row.ProcessId) $($w.MainWindowHandle)";exit}};Start-Sleep -Milliseconds 250}'
      );
      a.match(find, /^\d+ \d+$/);
      const title = await ps('(Get-Process -Id ' + find.split(' ')[0] + ').MainWindowTitle');
      a.match(title, /Open Ego/);
      a.doesNotMatch(title, /Camoucat/i);
      report.brandedWindow = true;
      return find.split(' ');
    };
    const home = host.personal.live.get('home');
    const [pid, hwnd] = await findWindow(home);
    const checkWindow = async (command) =>
      ps(
        "Add-Type -Namespace OE -Name Window -MemberDefinition '" +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr w);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindowAsync(System.IntPtr w,int op);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsZoomed(System.IntPtr w);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowEnabled(System.IntPtr w);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr w,uint message,System.IntPtr a,System.IntPtr b);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr w,int x,int y,int width,int height,bool repaint);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr w,[System.Runtime.InteropServices.Out] int[] rect);' +
          '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr w,out uint p);' +
          "'; $w=[IntPtr]" +
          hwnd +
          '; [uint32]$number=0;[void][OE.Window]::GetWindowThreadProcessId($w,[ref]$number);if($number -ne ' +
          pid +
          "){throw 'Unexpected HWND'};" +
          command
      );
    await host.action({ op: 'minimize', key: 'home' });
    await waitEqual(() => checkWindow('[OE.Window]::IsWindowVisible($w)'), 'False', 'hide home');
    await reopen();
    await waitEqual(() => checkWindow('[OE.Window]::IsWindowVisible($w)'), 'True', 'reopen home');
    a.equal(
      await checkWindow(
        '[void][OE.Window]::ShowWindowAsync($w,6);Start-Sleep -Milliseconds 650;[OE.Window]::IsWindowVisible($w)'
      ),
      'False'
    );
    await app.open();
    await waitEqual(() => checkWindow('[OE.Window]::IsWindowVisible($w)'), 'True', 'app.open home');
    a.equal(host.personal.live.get('home'), home);
    report.sameWindow = true;
    console.log('Hide, native minimize and duplicate launches restore the same HWND');
    await room();
    const bounds =
      'function Read-Bounds($handle){$rect=New-Object int[] 4;[void][OE.Window]::GetWindowRect($handle,$rect);$rect -join ","};';
    const normal = await checkWindow(
      bounds +
        '[void][OE.Window]::ShowWindowAsync($w,9);Start-Sleep -Milliseconds 300;[void][OE.Window]::MoveWindow($w,65,70,980,650,$true);Start-Sleep -Milliseconds 400;Read-Bounds $w'
    );
    a.match(normal, /^\d+,\d+,\d+,\d+$/);
    const secondKey = await host.action({ op: 'create', value: { name: 'QA second' } });
    const other = host.personal.live.get(secondKey);
    const [, secondHandle] = await findWindow(other);
    const both = (command) => checkWindow('$b=[IntPtr]' + secondHandle + ';' + command);
    const visible = () =>
      both('[OE.Window]::IsWindowVisible($w);[OE.Window]::IsWindowVisible($b)').then((s) => s.split(/\s+/));
    await waitEqual(visible, ['False', 'True'], 'only second visible');
    a.equal(await both(bounds + 'Read-Bounds $b'), normal);
    await host.action({ op: 'minimize', key: secondKey });
    await waitEqual(visible, ['False', 'False'], 'minimize second');
    await reopen(secondKey);
    await waitEqual(visible, ['False', 'True'], 'reopen second');
    a.equal(
      await both('[void][OE.Window]::ShowWindowAsync($b,3);Start-Sleep -Milliseconds 500;[OE.Window]::IsZoomed($b)'),
      'True'
    );
    const switchTo = (key) => host.action({ op: 'openPersonal', key });
    await switchTo('home');
    await waitEqual(visible, ['True', 'False'], 'switch to home');
    await waitEqual(() => checkWindow('[OE.Window]::IsZoomed($w)'), 'True', 'home zoomed');
    await switchTo(secondKey);
    await switchTo('home');
    await switchTo(secondKey);
    await waitEqual(visible, ['False', 'True'], 'switch back to second');
    a.equal(host.personal.live.get('home'), home);
    a.equal(host.personal.live.get(secondKey), other);
    a.equal(host.personal.live.size, 2);
    await switchTo('home');
    await waitEqual(visible, ['True', 'False'], 'switch home before closing second');
    app.send('close ' + other.pid);
    await wait(() => !host.personal.live.has(secondKey), 'close background space', 12000);
    await waitEqual(() => checkWindow('[OE.Window]::IsWindowVisible($w)'), 'True', 'home still visible');
    report.personalSwitch = {
      normal,
      maximized: true,
      onlySelectedVisible: true,
      restoreLast: true,
      reusedWindows: true,
    };
    console.log('Only the selected personal space is visible. Placement and both HWNDs retained.');
    const task = async (name) => {
      await room();
      const s = host.broker.addSpace({
        name,
        owner: api.credentials.client,
        personal: false,
        allowed: site.origins,
        capabilities: ['read', 'navigate', 'interact'],
      });
      const spare = await host.engine.standby.slot.ready;
      const t = performance.now();
      await host.broker.newPage(s, { url: site.base + '/' });
      const elapsed = Math.round(performance.now() - t);
      const entry = await host.engine.sessions.get(s.id);
      a.equal(entry.browser, spare);
      a.equal(entry.warm, true);
      a.equal(entry.shield.state.mode, 'running');
      const client = await api.useTaskSpace({ spaceId: s.id, token: s.token });
      const page = client.page();
      await page.click('#inc');
      a.equal(await page.evaluate('text', { target: '#counter' }), '1');
      report.tasks.push({ pid: entry.shield.state.pid, warm: entry.warm, readyMs: elapsed });
      return { client, page, entry, tab: entry.context.pages()[0] };
    };
    const first = await task('Tray QA 1');
    await first.tab.evaluate(() => {
      localStorage.setItem('qa-marker', 'first');
      document.cookie = 'qa=isolated;path=/';
    });
    // Close the exact frame checked above, even when the task owns foreground.
    a.equal(
      await checkWindow(
        '[OE.Window]::IsWindowVisible($w) -and [OE.Window]::IsWindowEnabled($w) -and [OE.Window]::PostMessage($w,16,[IntPtr]::Zero,[IntPtr]::Zero)'
      ),
      'True'
    );
    await wait(() => host.personal.live.size === 0, 'home exits');
    await first.page.click('#inc');
    a.equal(await first.page.evaluate('text', { target: '#counter' }), '2');
    a.equal((await api.listTaskSpaces()).length, 1);
    report.taskAfterClose = true;
    console.log('Personal window closed. Same paired client and in-flight task still usable.');
    await first.client.cancel();
    await wait(warm, 'replacement standby');
    a.equal(first.entry.browser.isConnected(), false);
    const second = await task('Tray QA 2');
    a.notEqual(first.entry.shield.state.pid, second.entry.shield.state.pid);
    a.equal(
      await second.tab.evaluate(() => !localStorage.getItem('qa-marker') && !document.cookie.includes('qa=isolated')),
      true
    );
    report.cleanProfile = true;
    await second.client.finish({ keep: [] });
    await wait(warm, 'final standby');
    const spare = await host.engine.standby.slot.ready;
    await room();
    await reopen();
    await sleep(1500);
    await app.quit();
    await main;
    a.equal(spare.isConnected(), false);
    a.equal(host.personal.live.size, 0);
    a.equal(host.engine.sessions.size, 0);
    a.ok(!fs.existsSync(host.pipe.descriptor));
    report.cleanExit = true;
    report.completed = new Date().toISOString();
    fs.mkdirSync('out', { recursive: true });
    fs.writeFileSync('out/tray-e2e.json', JSON.stringify(report, null, 2));
    console.log('PASS', report);
  } finally {
    if (app) {
      await app.quit();
      await main;
    }
    site.close();
    process.env.LOCALAPPDATA = old;
    if (
      !host?.personal.live.size &&
      path.dirname(temp) === os.tmpdir() &&
      /^open-ego-tray-[\w-]+$/.test(path.basename(temp))
    )
      await fs.promises.rm(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
