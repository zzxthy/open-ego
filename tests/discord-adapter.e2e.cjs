'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const a = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { createHost } = require('../engines/camoucat/host.cjs');
const { connect } = require('../packages/sdk/index.cjs');

const ADAPTER_REPO = path.resolve(__dirname, '../../ego-site-adapter');
const ADAPTER_MODULE = path.join(ADAPTER_REPO, 'skills/ego-site-adapter/runtime/index.mjs');
const RUNNER_MODULE = path.join(ADAPTER_REPO, 'skills/ego-discord/scripts/discord-runner.mjs');

function listen(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function buildDiscordMockHtml(cdnOrigin, blockedOrigin) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Discord | #general | Open Ego Guild</title></head>
<body>
<nav aria-label="Servers sidebar">
  <a data-list-item-id="guildsnav___home" href="/channels/@me" aria-label="Direct Messages">Home</a>
  <div data-list-item-id="guildsnav___111111111111111111" role="treeitem" aria-label="Open Ego Guild">Open Ego Guild</div>
</nav>
<nav aria-label="Private channels">
  <a href="/channels/@me/333333333333333333" aria-label="Alice (direct message)">Alice</a>
</nav>
<nav aria-label="Open Ego Guild (server)">
  <a data-list-item-id="channels___222222222222222222" href="/channels/111111111111111111/222222222222222222" aria-label="general (text channel)">general</a>
</nav>
<main aria-label="general (channel)">
  <h1>general</h1>
  <ol data-list-id="chat-messages">
    <li id="chat-messages-222222222222222222-444444444444444441" role="listitem">
      <div role="article">
        <h3><span>Alice</span><time datetime="2026-12-16T10:00:00.000Z">Today at 10:00 AM</time></h3>
        <div id="message-content-444444444444444441">Welcome to Open Ego Discord E2E</div>
      </div>
    </li>
  </ol>
  <form>
    <div id="attachments"></div>
    <input id="upload-input" type="file" multiple />
    <div role="textbox" data-slate-editor="true" contenteditable="true" aria-label="Message #general"></div>
  </form>
</main>
<section aria-label="User status and settings">
  <div aria-label="Set Status">ego_tester</div>
  <button aria-label="Mute" aria-checked="false" role="switch">Mute</button>
  <button aria-label="Deafen" aria-checked="false" role="switch">Deafen</button>
  <button aria-label="User Settings">User Settings</button>
</section>
<div id="modal-root"></div>
<button id="trigger-mfa-btn" type="button" style="position:fixed;bottom:4px;right:4px">Trigger MFA</button>
<script src="${cdnOrigin}/cdn-ok.js"></script>
<script>
  document.documentElement.dataset.blockedLoaded = '0';
  document.documentElement.dataset.trustedInputs = '0';
  fetch(${JSON.stringify(blockedOrigin + '/evil.json')})
    .then(() => { document.documentElement.dataset.blockedLoaded = '1'; })
    .catch(() => { document.documentElement.dataset.blockedLoaded = '0'; });

  const box = document.querySelector('div[role="textbox"][data-slate-editor="true"]');
  const list = document.querySelector('ol[data-list-id="chat-messages"]');
  const attachments = document.getElementById('attachments');
  const uploadInput = document.getElementById('upload-input');
  let msgSeq = 444444444444444442n;

  box.addEventListener('input', (ev) => {
    if (ev.isTrusted) {
      document.documentElement.dataset.trustedInputs = String(Number(document.documentElement.dataset.trustedInputs || '0') + 1);
    }
  });

  uploadInput.addEventListener('change', () => {
    for (const file of uploadInput.files) {
      const chip = document.createElement('div');
      chip.className = 'staged-attachment';
      chip.innerHTML = '<span>' + file.name + '</span><button type="button" aria-label="Remove Attachment">x</button>';
      chip.querySelector('button').onclick = () => chip.remove();
      attachments.appendChild(chip);
    }
  });

  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const text = (box.innerText || '').trim();
      const staged = [...attachments.querySelectorAll('.staged-attachment span')].map((s) => s.textContent);
      if (!text && !staged.length) return;
      const id = String(msgSeq++);
      const li = document.createElement('li');
      li.id = 'chat-messages-222222222222222222-' + id;
      li.setAttribute('role', 'listitem');
      li.innerHTML = '<div role="article"><h3><span>ego_tester</span><time datetime="' + new Date().toISOString() + '">Now</time></h3>' +
        '<div id="message-content-' + id + '"></div>' +
        staged.map((f) => '<a href="/attachments/' + encodeURIComponent(f) + '">' + f + '</a>').join('') +
        '</div>';
      li.querySelector('#message-content-' + id).textContent = text;
      list.appendChild(li);
      box.innerText = '';
      attachments.innerHTML = '';
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const root = document.getElementById('modal-root');
      root.innerHTML = '<div role="dialog" aria-label="Quick Switcher"><input aria-label="Quick Switcher" placeholder="Where would you like to go?" /><div role="listbox"><div role="option" data-target="/channels/@me/333333333333333333">Alice</div></div></div>';
      const qInput = root.querySelector('input');
      qInput.focus();
      const qOpt = root.querySelector('[role="option"]');
      qOpt.addEventListener('click', () => {
        history.pushState({}, '', qOpt.dataset.target);
        root.innerHTML = '';
      });
      qInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          history.pushState({}, '', '/channels/@me/333333333333333333');
          root.innerHTML = '';
        }
        if (ev.key === 'Escape') root.innerHTML = '';
      });
    }
    if (e.key === 'Escape') {
      document.getElementById('modal-root').innerHTML = '';
    }
  });

  document.getElementById('trigger-mfa-btn').addEventListener('click', () => {
    document.getElementById('modal-root').innerHTML =
      '<div role="dialog" aria-modal="true"><h2>Enter Discord Auth/Backup Code</h2><p>Two-Factor Authentication required</p><input placeholder="6-digit authentication code" autocomplete="one-time-code" /></div>';
  });
</script>
</body>
</html>`;
}

async function approve(host, ticket) {
  await host.action({ op: 'accept', key: ticket });
}

async function run() {
  a.ok(fs.existsSync(ADAPTER_MODULE), `Missing ego-site-adapter runtime: ${ADAPTER_MODULE}`);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'open-ego-discord-e2e-'));
  const uploadDir = path.join(temp, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const sampleFile = path.join(uploadDir, 'report.txt');
  fs.writeFileSync(sampleFile, 'Open Ego Discord attachment payload\n', 'utf8');

  let cdnHits = 0;
  let blockedHits = 0;
  const cdnServer = await listen((_req, res) => {
    cdnHits += 1;
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    res.end("document.documentElement.dataset.cdnLoaded = '1';\n");
  });
  const blockedServer = await listen((_req, res) => {
    blockedHits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"evil":true}');
  });
  const cdnOrigin = 'http://127.0.0.1:' + cdnServer.address().port;
  const blockedOrigin = 'http://127.0.0.1:' + blockedServer.address().port;
  const html = buildDiscordMockHtml(cdnOrigin, blockedOrigin);

  const appServer = await listen((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  const appOrigin = 'http://127.0.0.1:' + appServer.address().port;

  // Configure host-trusted adapter registry pointing to real ego-site-adapter
  fs.writeFileSync(
    path.join(temp, 'adapters.json'),
    JSON.stringify({ module: ADAPTER_MODULE, enabled: ['discord'], uploadRoots: [uploadDir] }, null, 2),
    'utf8'
  );

  const host = await createHost({ folder: temp });
  try {
    const api = await connect({ folder: host.pipe.folder, code: host.pipe.issue().code, label: 'Discord E2E' });

    // 1. Create persistent Discord TaskSpace with resources + trusted discord adapter
    const pendingCreate = api.createTaskSpace({
      name: 'Discord E2E',
      url: appOrigin + '/channels/111111111111111111/222222222222222222',
      allowed: [appOrigin],
      resources: [cdnOrigin],
      taskProfile: 'discord_e2e',
      adapters: ['discord'],
      capabilities: ['read', 'navigate', 'interact', 'capture', 'files'],
      ttl: 600000,
    });
    let ticket;
    for (let i = 0; i < 40 && !ticket; i++) {
      ticket = [...host.broker.pending.keys()][0];
      if (!ticket) await new Promise((r) => setTimeout(r, 50));
    }
    a.ok(ticket, 'Task creation ticket not received');
    const pendingReq = host.broker.pending.get(ticket);
    a.equal(pendingReq.taskProfile, 'discord_e2e');
    a.deepEqual(pendingReq.adapters, ['discord']);
    a.deepEqual(pendingReq.resources, [cdnOrigin]);
    await approve(host, ticket);
    const task = await pendingCreate;
    const page = task.page('p1');

    // 2. Verify all 42 Discord actions are registered via Open Ego TrustedAdapterHost
    const caps = await page.adapterCapabilities('discord');
    const actionNames = Object.keys(caps.actions);
    a.ok(actionNames.length >= 42, `Expected >= 42 actions, got ${actionNames.length}`);
    for (const must of [
      'getSessionState',
      'listGuilds',
      'listDirectMessages',
      'readRecentMessages',
      'draftMessage',
      'clearDraft',
      'attachFiles',
      'removeAttachments',
      'sendMessage',
      'sendMedia',
      'quickSwitch',
      'markChannelRead',
    ]) {
      a.ok(caps.actions[must], `Missing Discord action ${must}`);
    }

    // 3. Verify read-only resource allowlist loaded CDN script while blocking unapproved origin
    const entry = await host.engine.sessions.get(task.spaceId);
    const rawPage = entry.context.pages()[0];
    await rawPage.waitForFunction(() => document.documentElement.dataset.cdnLoaded === '1', undefined, {
      timeout: 10000,
    });
    a.ok(cdnHits >= 1, 'Expected CDN subresource to load');
    a.equal(blockedHits, 0, 'Unapproved third origin must be blocked');
    a.equal(await rawPage.evaluate(() => document.documentElement.dataset.blockedLoaded), '0');

    // 4. Verify standard Open Ego SDK native keyboard input into Slate contenteditable box
    await page.click('div[role="textbox"]');
    await page.keyboard.insertText('native-sdk-works');
    const boxText = await rawPage.evaluate(() => document.querySelector('div[role="textbox"]').innerText.trim());
    a.equal(boxText, 'native-sdk-works');
    a.ok(
      Number(await rawPage.evaluate(() => document.documentElement.dataset.trustedInputs)) >= 1,
      'Expected browser-trusted keyboard input'
    );

    // 5. Run real ego-site-adapter discord actions through Open Ego TrustedAdapterHost + createOpenEgoDiscordClient
    const { createOpenEgoDiscordClient } = await import(pathToFileURL(RUNNER_MODULE).href);
    let feishuAlert = null;
    const discord = createOpenEgoDiscordClient({
      task,
      page,
      focusWindow: false,
      runCli: async (args, { stdinText } = {}) => {
        if (args[0] === 'auth') {
          return { ok: true, exitCode: 0, parsed: { ok: true, identities: { user: { openId: 'ou_e2e' } } } };
        }
        feishuAlert = stdinText;
        return { ok: true, exitCode: 0, parsed: { ok: true, data: { message_id: 'om_e2e_1' } } };
      },
    });

    const session = await discord.execute('getSessionState', {});
    a.equal(session.ok, true);
    a.equal(session.data.ready, true);
    a.equal(session.data.loginRequired, false);
    a.equal(session.data.channel.guildId, '111111111111111111');
    a.equal(session.data.channel.channelId, '222222222222222222');

    const guilds = await discord.execute('listGuilds', {});
    a.equal(guilds.ok, true);
    a.ok(guilds.data.guilds.some((g) => g.guildId === '111111111111111111'));

    const dms = await discord.execute('listDirectMessages', {});
    a.equal(dms.ok, true);
    a.ok(dms.data.conversations.some((d) => d.channelId === '333333333333333333'));

    const msgs1 = await discord.execute('readRecentMessages', { limit: 10 });
    a.equal(msgs1.ok, true);
    a.ok(msgs1.data.messages.some((m) => m.content.includes('Welcome to Open Ego Discord E2E')));

    const drafted = await discord.execute('draftMessage', { text: 'Hello from Open Ego', replace: true });
    a.equal(drafted.ok, true);
    a.equal(drafted.data.verified, true);

    const cleared = await discord.execute('clearDraft', {});
    a.equal(cleared.ok, true);
    a.equal(cleared.data.verified, true);

    const attached = await discord.execute('attachFiles', { files: [sampleFile] });
    a.equal(attached.ok, true);
    a.equal(attached.data.attached, true);
    a.equal(attached.data.count, 1);

    const removed = await discord.execute('removeAttachments', {});
    a.equal(removed.ok, true);
    a.equal(removed.data.removed, 1);
    a.equal(removed.data.remaining, 0);

    const sent = await discord.execute('sendMessage', { text: 'Sent via Open Ego Camoucat!', confirm: true });
    a.equal(sent.ok, true);
    const msgs2 = await discord.execute('readRecentMessages', { limit: 10 });
    a.ok(msgs2.data.messages.some((m) => m.content.includes('Sent via Open Ego Camoucat!')));

    const media = await discord.execute('sendMedia', {
      files: [sampleFile],
      caption: 'Attachment via Open Ego',
      confirm: true,
    });
    a.equal(media.ok, true);
    const msgs3 = await discord.execute('readRecentMessages', { limit: 10 });
    a.ok(msgs3.data.messages.some((m) => m.content.includes('Attachment via Open Ego')));

    // 6. Test quickSwitch (ControlOrMeta+k)
    const sw = await discord.execute('quickSwitch', { query: 'Alice', select: true });
    a.equal(sw.ok, true);
    a.match(await rawPage.url(), /\/channels\/@me\/333333333333333333/);

    // 7. Write localStorage marker to verify persistent taskProfile survives finish + reopen
    await rawPage.evaluate(() => {
      localStorage.setItem('open_ego_discord_persist', 'kept-across-restart');
    });

    // 8. Trigger MFA modal and verify checkChallenge -> task.handOff() + waiting + Feishu alert
    await rawPage.click('#trigger-mfa-btn');
    const challenge = await discord.checkChallenge();
    a.equal(challenge.ok, false);
    a.equal(challenge.handoff, true);
    a.equal(challenge.code, 'MFA_REQUIRED');
    a.equal(challenge.browser.handedOff, true);
    a.equal(challenge.feishu.ok, true);
    a.match(feishuAlert, /Open Ego/);
    const stWaiting = await task.status();
    a.equal(stWaiting.state, 'waiting');

    // Close first task space cleanly
    await task.cancel();
    await new Promise((r) => setTimeout(r, 600));

    // 9. Reopen a second TaskSpace with the same persistent taskProfile and verify localStorage survived!
    const pendingReopen = api.createTaskSpace({
      name: 'Discord E2E Reopen',
      url: appOrigin + '/channels/@me',
      allowed: [appOrigin],
      resources: [cdnOrigin],
      taskProfile: 'discord_e2e',
      adapters: ['discord'],
      capabilities: ['read', 'navigate'],
    });
    let ticket2;
    for (let i = 0; i < 40 && !ticket2; i++) {
      ticket2 = [...host.broker.pending.keys()][0];
      if (!ticket2) await new Promise((r) => setTimeout(r, 50));
    }
    a.ok(ticket2, 'Second ticket not received');
    await approve(host, ticket2);
    const task2 = await pendingReopen;
    const entry2 = await host.engine.sessions.get(task2.spaceId);
    const persisted = await entry2.context.pages()[0].evaluate(() => localStorage.getItem('open_ego_discord_persist'));
    a.equal(persisted, 'kept-across-restart');
    await task2.cancel();

    console.log('PASS discord-adapter.e2e', {
      actionsRegistered: actionNames.length,
      cdnHits,
      blockedHits,
      persistentProfileVerified: true,
      handoffAndFeishuVerified: true,
    });
  } finally {
    await host.close();
    appServer.close();
    cdnServer.close();
    blockedServer.close();
    await fs.promises.rm(temp, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
