'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const a = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { createHost } = require('../engines/camoucat/host.cjs');
const { connect } = require('../packages/sdk/index.cjs');

// Load directly from the installed Open Ego-adapted skills to verify real user skill paths
const INSTALLED_SKILLS = path.join(os.homedir(), '.agents', 'skills');
const ADAPTER_MODULE = path.join(INSTALLED_SKILLS, 'ego-site-adapter', 'runtime', 'index.mjs');
const RUNNER_MODULE = path.join(INSTALLED_SKILLS, 'ego-discord', 'scripts', 'discord-runner.mjs');
const GATEWAY_MODULE = path.join(INSTALLED_SKILLS, 'ego-site-adapter', 'gateway', 'server.mjs');
const CLIENT_MODULE = path.join(INSTALLED_SKILLS, 'ego-site-adapter', 'gateway', 'client.mjs');

function listen(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function buildFullDiscordSpaHtml(cdnOrigin, blockedOrigin) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Discord | #general | Open Ego Guild</title>
<style>
  body { font-family: Segoe UI, sans-serif; margin: 0; display: flex; height: 100vh; background: #1e1f22; color: #f2f3f5; font-size: 13px; }
  nav, main, aside, section { padding: 6px; box-sizing: border-box; overflow: auto; }
  nav[aria-label="Servers sidebar"] { width: 90px; background: #1e1f22; border-right: 1px solid #333; }
  #left-col { width: 200px; background: #2b2d31; border-right: 1px solid #333; display: flex; flex-direction: column; }
  main { flex: 1; background: #313338; display: flex; flex-direction: column; }
  #thread-pane { width: 260px; background: #2b2d31; border-left: 1px solid #333; }
  aside { width: 220px; background: #232428; border-left: 1px solid #333; }
  button, a, [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="treeitem"] { cursor: pointer; color: #f2f3f5; background: #3b3d44; border: 1px solid #4e5058; padding: 3px 6px; margin: 2px; border-radius: 4px; display: inline-block; text-decoration: none; }
  div[role="textbox"] { min-height: 28px; background: #383a40; border: 1px solid #555; padding: 6px; border-radius: 4px; color: #fff; }
  ol[data-list-id="chat-messages"] { list-style: none; padding: 0; margin: 4px 0; flex: 1; overflow-y: auto; }
  ol[data-list-id="chat-messages"] li { padding: 6px; border-bottom: 1px solid #3f4147; }
  [role="dialog"], [role="alertdialog"], [role="menu"] { position: fixed; top: 40px; left: 260px; z-index: 999; background: #111214; border: 2px solid #5865f2; padding: 12px; min-width: 300px; max-height: 80vh; overflow: auto; }
  .msg-actions { display: inline-flex; gap: 4px; margin-left: 8px; }
  .reaction-chip { background: #383a40; border: 1px solid #5865f2; padding: 2px 6px; margin: 2px; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<nav aria-label="Servers sidebar">
  <a data-list-item-id="guildsnav___home" href="/channels/@me" aria-label="Direct Messages">Home</a>
  <div data-list-item-id="guildsnav___111111111111111111" role="treeitem" aria-label="Open Ego Guild, 1 unread">Open Ego Guild</div>
  <div data-list-item-id="guildsnav___111111111111111112" role="treeitem" aria-label="Secondary Guild">Secondary Guild</div>
</nav>

<div id="left-col">
  <nav id="private-nav" aria-label="Private channels">
    <a href="/channels/@me" aria-label="Friends">Friends</a>
    <a href="/channels/@me/333333333333333333" aria-label="Alice (direct message), 1 unread">Alice</a>
    <a href="/channels/@me/333333333333333334" aria-label="Bob (direct message)">Bob</a>
  </nav>
  <nav id="server-nav" aria-label="Open Ego Guild (server)">
    <a data-list-item-id="channels___222222222222222222" href="/channels/111111111111111111/222222222222222222" aria-label="general (text channel), unread">general</a>
    <a data-list-item-id="channels___222222222222222223" href="/channels/111111111111111111/222222222222222223" aria-label="random (text channel)">random</a>
    <a data-list-item-id="channels___666666666666666661" href="/channels/111111111111111111/666666666666666661" aria-label="release-thread (thread)">release-thread</a>
  </nav>
  <section aria-label="User status and settings" style="margin-top:auto;border-top:1px solid #444;padding-top:6px;">
    <div class="accountPopoutButtonWrapper_1" id="avatar-btn" role="button" tabindex="0">
      <div class="panelTitleContainer_1">Ego Tester</div>
      <div class="panelSubtextContainer_1">
        <span class="hovered_1">ego_tester</span>
        <span class="default_1" id="status-label">Online</span>
      </div>
    </div>
    <button id="mute-btn" type="button" aria-label="Mute" aria-checked="false" role="switch">Mute</button>
    <button id="deafen-btn" type="button" aria-label="Deafen" aria-checked="false" role="switch">Deafen</button>
    <button id="settings-btn" type="button" aria-label="User Settings">Settings</button>
  </section>
</div>

<main id="main-area" aria-label="general (channel)"></main>
<div id="thread-pane" hidden></div>
<div id="search-pane" hidden></div>
<aside id="right-aside"></aside>
<div id="modal-root"></div>
<div id="menu-root"></div>

<button id="btn-push-incoming" type="button" style="position:fixed;bottom:2px;right:180px">Push Incoming</button>
<button id="btn-trigger-mfa" type="button" style="position:fixed;bottom:2px;right:90px">Trigger MFA</button>
<button id="btn-trigger-captcha" type="button" style="position:fixed;bottom:2px;right:2px">Trigger Captcha</button>

<script src="${cdnOrigin}/cdn-ok.js"></script>
<script>
  document.documentElement.dataset.blockedLoaded = '0';
  fetch(${JSON.stringify(blockedOrigin + '/evil.json')})
    .then(() => { document.documentElement.dataset.blockedLoaded = '1'; })
    .catch(() => { document.documentElement.dataset.blockedLoaded = '0'; });

  const state = {
    view: 'channel', // channel | friends
    friendsTab: 'Online',
    guildId: '111111111111111111',
    guildName: 'Open Ego Guild',
    channelId: '222222222222222222',
    channelName: 'general',
    unread: true,
    status: 'Online',
    muted: false,
    deafened: false,
    replyingTo: null,
    editingId: null,
    activeThread: null,
    showMembers: true,
    msgSeq: 444444444444444450n,
    messages: {
      '222222222222222222': [
        { id: '444444444444444440', author: 'Alice', time: '2026-12-16T09:00:00.000Z', content: 'Older channel history message', pinned: true, reactions: [{ emoji: 'thumbsup', label: 'thumbsup', count: 1, reacted: false }], attachments: [] },
        { id: '444444444444444441', author: 'ego_tester', time: '2026-12-16T10:00:00.000Z', content: 'Welcome to Open Ego All-42 Discord Test', pinned: false, reactions: [], attachments: [] },
      ],
      '222222222222222223': [
        { id: '444444444444444445', author: 'Bob', time: '2026-12-16T10:05:00.000Z', content: 'Random channel hello', pinned: false, reactions: [], attachments: [] },
      ],
      '333333333333333333': [
        { id: '444444444444444448', author: 'Alice', time: '2026-12-16T10:10:00.000Z', content: 'Hey from Alice DM!', pinned: false, reactions: [], attachments: [] },
      ],
      '333333333333333334': [
        { id: '444444444444444449', author: 'Bob', time: '2026-12-16T10:12:00.000Z', content: 'Hey from Bob DM!', pinned: false, reactions: [], attachments: [] },
      ],
      '666666666666666661': [
        { id: '444444444444444447', author: 'Alice', time: '2026-12-16T10:08:00.000Z', content: 'Initial release thread message', pinned: false, reactions: [], attachments: [] },
      ],
    },
    threads: [
      { id: '666666666666666661', name: 'release-thread', status: 'active' },
    ],
    friends: {
      Online: [{ username: 'alice_dev', display: 'Alice', subtext: 'Online' }],
      All: [{ username: 'alice_dev', display: 'Alice', subtext: 'Online' }, { username: 'bob_ops', display: 'Bob', subtext: 'Offline' }],
      Pending: [{ username: 'charlie_qa', display: 'Charlie', subtext: 'Incoming Friend Request', incoming: true }],
      Blocked: [{ username: 'spam_bot', display: 'SpamBot', subtext: 'Blocked' }],
    },
    inbox: [
      { id: '444444444444444441', channel: '#general', author: 'Alice', time: '2026-12-16T10:00:00.000Z', content: 'Mentioned @ego_tester in #general' },
    ],
  };

  const mainEl = document.getElementById('main-area');
  const threadEl = document.getElementById('thread-pane');
  const searchEl = document.getElementById('search-pane');
  const asideEl = document.getElementById('right-aside');
  const modalRoot = document.getElementById('modal-root');
  const menuRoot = document.getElementById('menu-root');

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function currentMessages(cid = state.channelId) {
    if (!state.messages[cid]) state.messages[cid] = [];
    return state.messages[cid];
  }

  function renderMessageLi(cid, msg) {
    const fullId = 'chat-messages-' + cid + '-' + msg.id;
    const isEditing = state.editingId === msg.id;
    const reactionsHtml = (msg.reactions || []).map((r) =>
      '<button type="button" class="reaction-chip" data-emoji="' + esc(r.emoji) + '" aria-label="' + esc(r.label) + ', ' + r.count + ' reaction' + (r.count > 1 ? 's' : '') + (r.reacted ? ', press to react' : '') + '" aria-pressed="' + (r.reacted ? 'true' : 'false') + '">' + esc(r.emoji) + ' ' + r.count + '</button>'
    ).join('');
    const attHtml = (msg.attachments || []).map((f) =>
      '<div id="message-accessories-' + msg.id + '"><a href="/attachments/' + encodeURIComponent(f) + '">' + esc(f) + '</a></div>'
    ).join('');
    const contentHtml = isEditing
      ? '<div class="edit-wrap"><div role="textbox" data-slate-editor="true" contenteditable="true" aria-label="Edit Message">' + esc(msg.content) + '</div></div>'
      : '<div id="message-content-' + msg.id + '">' + esc(msg.content) + '</div>';
    return '<li id="' + fullId + '" role="listitem">' +
      '<div role="article">' +
      '<h3><span class="username_1">' + esc(msg.author) + '</span> <time datetime="' + esc(msg.time) + '">10:00</time>' +
      '<span class="msg-actions">' +
      '<button type="button" aria-label="Add Reaction" data-act="react" data-id="' + msg.id + '" data-cid="' + cid + '">+</button>' +
      '<button type="button" aria-label="Edit" data-act="edit" data-id="' + msg.id + '" data-cid="' + cid + '">Edit</button>' +
      '<button type="button" aria-label="More" data-act="more" data-id="' + msg.id + '" data-cid="' + cid + '">...</button>' +
      '</span></h3>' +
      contentHtml + attHtml + '<div class="reactions">' + reactionsHtml + '</div>' +
      '</div></li>';
  }

  function bindChatEvents(root, cid) {
    root.querySelectorAll('button[data-act="more"]').forEach((btn) => {
      btn.onclick = () => openMoreMenu(cid, btn.dataset.id);
    });
    root.querySelectorAll('button[data-act="edit"]').forEach((btn) => {
      btn.onclick = () => { state.editingId = btn.dataset.id; render(); };
    });
    root.querySelectorAll('button[data-act="react"]').forEach((btn) => {
      btn.onclick = () => openEmojiPicker(cid, btn.dataset.id);
    });
    root.querySelectorAll('.reaction-chip').forEach((btn) => {
      btn.onclick = () => {
        const li = btn.closest('li');
        const mid = li.id.split('-').pop();
        const msg = currentMessages(cid).find((m) => m.id === mid);
        if (!msg) return;
        const r = msg.reactions.find((x) => x.emoji === btn.dataset.emoji);
        if (!r) return;
        if (r.reacted) {
          r.reacted = false;
          r.count -= 1;
          if (r.count <= 0) msg.reactions = msg.reactions.filter((x) => x !== r);
        } else {
          r.reacted = true;
          r.count += 1;
        }
        render();
      };
    });
    const editBox = root.querySelector('.edit-wrap div[role="textbox"]');
    if (editBox) {
      editBox.focus();
      editBox.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const msg = currentMessages(cid).find((m) => m.id === state.editingId);
          if (msg) msg.content = (editBox.innerText || '').trim();
          state.editingId = null;
          render();
        }
        if (e.key === 'Escape') { state.editingId = null; render(); }
      });
    }
    const form = root.querySelector('form');
    if (form) {
      const box = form.querySelector('div[role="textbox"]');
      const upload = form.querySelector('input[type="file"]');
      const attBox = form.querySelector('.staged-attachments');
      if (upload) {
        upload.addEventListener('change', () => {
          for (const file of upload.files) {
            const li = document.createElement('li');
            li.innerHTML = '<span>' + esc(file.name) + '</span> <button type="button" aria-label="Remove Attachment">x</button>';
            li.querySelector('button').onclick = () => li.remove();
            attBox.appendChild(li);
          }
        });
      }
      if (box) {
        box.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            const text = (box.innerText || '').trim();
            const staged = [...attBox.querySelectorAll('li span')].map((s) => s.textContent);
            if (!text && !staged.length) return;
            const id = String(state.msgSeq++);
            currentMessages(cid).push({
              id,
              author: 'ego_tester',
              time: new Date().toISOString(),
              content: text,
              pinned: false,
              reactions: [],
              attachments: staged,
              replyTo: state.replyingTo,
            });
            state.replyingTo = null;
            box.innerText = '';
            attBox.innerHTML = '';
            render();
          }
        });
      }
      const cancelReply = form.querySelector('[aria-label="Cancel reply"]');
      if (cancelReply) cancelReply.onclick = () => { state.replyingTo = null; render(); };
    }
  }

  function openMoreMenu(cid, mid) {
    const msg = currentMessages(cid).find((m) => m.id === mid);
    if (!msg) return;
    menuRoot.innerHTML = '<div role="menu">' +
      '<div role="menuitem" id="message-actions-reply">Reply</div>' +
      '<div role="menuitem" id="message-actions-edit">Edit Message</div>' +
      '<div role="menuitem" id="message-actions-thread">Create Thread</div>' +
      '<div role="menuitem" id="' + (msg.pinned ? 'message-actions-unpin' : 'message-actions-pin') + '">' + (msg.pinned ? 'Unpin Message' : 'Pin Message') + '</div>' +
      '<div role="menuitem" id="message-actions-delete">Delete Message</div>' +
      '</div>';
    document.getElementById('message-actions-reply').onclick = () => {
      menuRoot.innerHTML = '';
      state.replyingTo = msg.author;
      render();
    };
    document.getElementById('message-actions-edit').onclick = () => {
      menuRoot.innerHTML = '';
      state.editingId = mid;
      render();
    };
    document.getElementById('message-actions-pin')?.addEventListener('click', () => {
      menuRoot.innerHTML = '';
      modalRoot.innerHTML = '<div role="dialog"><h2>Pin It</h2><p>Pin this message?</p><button type="button" id="confirm-pin">Oh yeah. Pin it</button><button type="button" id="cancel-dlg">Cancel</button></div>';
      document.getElementById('confirm-pin').onclick = () => { msg.pinned = true; modalRoot.innerHTML = ''; render(); };
      document.getElementById('cancel-dlg').onclick = () => { modalRoot.innerHTML = ''; };
    });
    document.getElementById('message-actions-unpin')?.addEventListener('click', () => {
      menuRoot.innerHTML = '';
      modalRoot.innerHTML = '<div role="dialog"><h2>Unpin Message</h2><button type="button" id="confirm-unpin">Remove it please!</button><button type="button" id="cancel-dlg">Cancel</button></div>';
      document.getElementById('confirm-unpin').onclick = () => { msg.pinned = false; modalRoot.innerHTML = ''; render(); };
      document.getElementById('cancel-dlg').onclick = () => { modalRoot.innerHTML = ''; };
    });
    document.getElementById('message-actions-delete').onclick = () => {
      menuRoot.innerHTML = '';
      modalRoot.innerHTML = '<div role="dialog"><h2>Delete Message</h2><button type="button" id="confirm-del">Delete</button><button type="button" id="cancel-dlg">Cancel</button></div>';
      document.getElementById('confirm-del').onclick = () => {
        state.messages[cid] = currentMessages(cid).filter((m) => m.id !== mid);
        modalRoot.innerHTML = '';
        render();
      };
      document.getElementById('cancel-dlg').onclick = () => { modalRoot.innerHTML = ''; };
    };
    document.getElementById('message-actions-thread').onclick = () => {
      menuRoot.innerHTML = '';
      openNewThreadForm();
    };
  }

  function openEmojiPicker(cid, mid) {
    const emojis = ['fire', 'thumbsup', 'heart', 'rocket', 'tada'];
    modalRoot.innerHTML = '<div role="dialog" aria-label="Emoji Picker"><input placeholder="Search emoji" />' +
      '<div role="grid">' + emojis.map((e) => '<div role="gridcell"><button type="button" data-name="' + e + '" aria-label=":' + e + ':">' + e + '</button></div>').join('') + '</div></div>';
    modalRoot.querySelectorAll('button[data-name]').forEach((b) => {
      b.onclick = () => {
        const msg = currentMessages(cid).find((m) => m.id === mid);
        if (msg) {
          const ex = msg.reactions.find((r) => r.emoji === b.dataset.name);
          if (ex) { ex.reacted = true; ex.count += 1; }
          else msg.reactions.push({ emoji: b.dataset.name, label: b.dataset.name, count: 1, reacted: true });
        }
        modalRoot.innerHTML = '';
        render();
      };
    });
  }

  function openNewThreadForm() {
    threadEl.hidden = false;
    threadEl.innerHTML = '<section aria-label="Thread header"><h2>New Thread</h2><button type="button" aria-label="Close">X</button></section>' +
      '<input type="text" placeholder="Enter Thread Name" aria-label="Thread Name" />' +
      '<form><div role="textbox" data-slate-editor="true" contenteditable="true" aria-label="Enter a message to start a conversation"></div></form>';
    threadEl.querySelector('[aria-label="Close"]').onclick = () => { threadEl.hidden = true; state.activeThread = null; };
    const nameInput = threadEl.querySelector('input[type="text"]');
    const msgBox = threadEl.querySelector('div[role="textbox"]');
    msgBox.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const tName = (nameInput.value || 'new-thread').trim();
        const tMsg = (msgBox.innerText || '').trim();
        const tid = '66666666666666666' + (state.threads.length + 1);
        state.threads.push({ id: tid, name: tName, status: 'active' });
        state.messages[tid] = [{ id: String(state.msgSeq++), author: 'ego_tester', time: new Date().toISOString(), content: tMsg, pinned: false, reactions: [], attachments: [] }];
        state.activeThread = { id: tid, name: tName };
        renderThreadPane();
      }
    });
  }

  function renderThreadPane() {
    if (!state.activeThread) { threadEl.hidden = true; threadEl.innerHTML = ''; return; }
    threadEl.hidden = false;
    const t = state.activeThread;
    threadEl.innerHTML = '<section aria-label="Thread header"><h2>' + esc(t.name) + '</h2><button type="button" aria-label="Close">X</button></section>' +
      '<ol data-list-id="chat-messages" aria-label="Messages in ' + esc(t.name) + '">' +
      currentMessages(t.id).map((m) => renderMessageLi(t.id, m)).join('') + '</ol>' +
      '<form><ul class="staged-attachments"></ul><input type="file" multiple /><div role="textbox" data-slate-editor="true" contenteditable="true" aria-label="Message ' + esc(t.name) + '"></div></form>';
    threadEl.querySelector('[aria-label="Close"]').onclick = () => { state.activeThread = null; renderThreadPane(); };
    bindChatEvents(threadEl, t.id);
  }

  function renderAside() {
    if (state.guildId === '@me' && state.view === 'channel') {
      asideEl.hidden = false;
      asideEl.innerHTML = '<div><h1 class="nickname_1">' + esc(state.channelName) + '</h1>' +
        '<div class="userTagUsernameNoNickname_1">' + esc(state.channelName.toLowerCase()) + '_dev</div>' +
        '<h3>About Me</h3><p>Open Ego collaborator</p>' +
        '<h3>Member Since</h3><p>Jan 1, 2024</p>' +
        '<p>2 Mutual Servers</p><p>1 Mutual Friend</p>' +
        '<textarea aria-label="Note">trusted test friend</textarea>' +
        '<button type="button" id="btn-full-profile">View Full Profile</button></div>';
      document.getElementById('btn-full-profile').onclick = () => {
        modalRoot.innerHTML = '<div role="dialog" aria-label="User Profile"><h1 class="nickname_1">' + esc(state.channelName) + '</h1><div class="username_1">' + esc(state.channelName.toLowerCase()) + '_dev</div><p>About Me Open Ego collaborator</p><p>2 Mutual Servers</p><button type="button" aria-label="Close">X</button></div>';
        modalRoot.querySelector('[aria-label="Close"]').onclick = () => { modalRoot.innerHTML = ''; };
      };
    } else if (state.showMembers) {
      asideEl.hidden = false;
      asideEl.innerHTML = '<div role="list" aria-label="Members">' +
        '<h3>ONLINE — 2</h3>' +
        '<div role="listitem"><span class="username_1">Alice</span> <span aria-label="Server Owner">Crown</span></div>' +
        '<div role="listitem"><span class="username_1">ego_tester</span></div>' +
        '</div>';
    } else {
      asideEl.hidden = true;
    }
  }

  function render() {
    document.getElementById('status-label').textContent = state.status;
    document.getElementById('mute-btn').setAttribute('aria-checked', state.muted ? 'true' : 'false');
    document.getElementById('deafen-btn').setAttribute('aria-checked', state.deafened ? 'true' : 'false');

    if (state.view === 'friends') {
      mainEl.setAttribute('aria-label', 'Friends');
      const tabs = ['Online', 'All', 'Pending', 'Blocked'];
      let bodyHtml = '';
      if (state.friendsTab === 'Add Friend') {
        bodyHtml = '<form id="add-friend-form"><input name="add-friend" placeholder="You can add friends with their Discord username." />' +
          '<button type="submit">Send Friend Request</button><div id="add-friend-feedback"></div></form>';
      } else {
        const rows = state.friends[state.friendsTab] || [];
        bodyHtml = '<div role="list">' + rows.map((f) =>
          '<div role="listitem"><span class="username_1">' + esc(f.username) + '</span> <span class="subtext_1">' + esc(f.subtext) + '</span>' +
          (f.incoming ? '<button type="button" aria-label="Accept" data-user="' + esc(f.username) + '">Accept</button><button type="button" aria-label="Ignore" data-user="' + esc(f.username) + '">Ignore</button>' : '') +
          '</div>'
        ).join('') + '</div>';
      }
      mainEl.innerHTML = '<div role="tablist">' +
        tabs.map((tb) => '<div role="tab" aria-selected="' + (state.friendsTab === tb ? 'true' : 'false') + '" data-tab="' + tb + '">' + tb + '</div>').join('') +
        '<div role="tab" aria-selected="' + (state.friendsTab === 'Add Friend' ? 'true' : 'false') + '" data-tab="Add Friend">Add Friend</div>' +
        '</div>' + bodyHtml;
      mainEl.querySelectorAll('[role="tab"]').forEach((tEl) => {
        tEl.onclick = () => { state.friendsTab = tEl.dataset.tab; render(); };
      });
      const addForm = document.getElementById('add-friend-form');
      if (addForm) {
        addForm.onsubmit = (e) => {
          e.preventDefault();
          const u = addForm.querySelector('input[name="add-friend"]').value.trim();
          const fb = document.getElementById('add-friend-feedback');
          fb.className = 'successWithBg_1';
          fb.textContent = 'Success! Your friend request to ' + u + ' was sent.';
        };
      }
      mainEl.querySelectorAll('button[aria-label="Accept"], button[aria-label="Ignore"]').forEach((btn) => {
        btn.onclick = () => {
          const u = btn.dataset.user;
          const idx = state.friends.Pending.findIndex((x) => x.username === u);
          if (idx >= 0) {
            const [item] = state.friends.Pending.splice(idx, 1);
            if (btn.getAttribute('aria-label') === 'Accept') {
              state.friends.All.push({ username: item.username, display: item.display, subtext: 'Online' });
            }
          }
          render();
        };
      });
      asideEl.hidden = true;
      return;
    }

    mainEl.setAttribute('aria-label', state.channelName + ' (channel)');
    const msgs = currentMessages();
    const replyBarHtml = state.replyingTo
      ? '<div class="replyBar_1">Replying to ' + esc(state.replyingTo) + ' <button type="button" aria-label="Cancel reply">x</button></div>'
      : '';
    mainEl.innerHTML = '<header style="display:flex;align-items:center;gap:6px;border-bottom:1px solid #444;padding-bottom:4px;">' +
      '<h1 style="margin:0;font-size:15px;">' + esc(state.channelName) + '</h1>' +
      (state.unread ? '<button type="button" id="mark-read-btn">Mark As Read</button>' : '') +
      '<button type="button" id="btn-threads" aria-label="Threads">Threads</button>' +
      '<button type="button" id="btn-pins" aria-label="Pinned Messages">Pins</button>' +
      '<button type="button" id="btn-members" aria-label="Show Member List">Members</button>' +
      '<button type="button" id="btn-inbox" aria-label="Inbox">Inbox</button>' +
      '<div role="combobox" aria-label="Search" contenteditable="true" style="min-width:120px;background:#1e1f22;padding:3px 6px;border:1px solid #555;"></div>' +
      '</header>' +
      '<ol data-list-id="chat-messages">' + msgs.map((m) => renderMessageLi(state.channelId, m)).join('') + '</ol>' +
      '<form>' + replyBarHtml + '<ul class="staged-attachments"></ul><input type="file" multiple />' +
      '<div role="textbox" data-slate-editor="true" contenteditable="true" aria-label="Message #' + esc(state.channelName) + '"></div></form>';

    const markBtn = document.getElementById('mark-read-btn');
    if (markBtn) markBtn.onclick = () => { state.unread = false; render(); };

    document.getElementById('btn-pins').onclick = () => {
      const pinned = msgs.filter((m) => m.pinned);
      modalRoot.innerHTML = '<div role="dialog" aria-label="Pinned Messages">' +
        (pinned.length
          ? pinned.map((m) => '<div role="article"><span class="username_1">' + esc(m.author) + '</span><time datetime="' + esc(m.time) + '">09:00</time><div id="message-content-' + m.id + '">' + esc(m.content) + '</div></div>').join('')
          : '<p>This channel doesn\\'t have any pinned messages... yet.</p>') +
        '<button type="button" aria-label="Close">X</button></div>';
      modalRoot.querySelector('[aria-label="Close"]').onclick = () => { modalRoot.innerHTML = ''; };
    };

    document.getElementById('btn-threads').onclick = () => {
      modalRoot.innerHTML = '<div role="dialog" aria-label="Threads">' +
        '<div role="tablist"><div role="tab" aria-selected="true">Active</div><div role="tab" aria-selected="false">Archived</div></div>' +
        '<button type="button" id="btn-create-thread-dlg">Create</button>' +
        '<ul>' + state.threads.map((t) => '<li role="button" class="open-thread-btn" data-tid="' + t.id + '">' + esc(t.name) + '</li>').join('') + '</ul></div>';
      document.getElementById('btn-create-thread-dlg').onclick = () => { modalRoot.innerHTML = ''; openNewThreadForm(); };
      modalRoot.querySelectorAll('.open-thread-btn').forEach((b) => {
        b.onclick = () => {
          const found = state.threads.find((x) => x.id === b.dataset.tid);
          modalRoot.innerHTML = '';
          if (found) { state.activeThread = found; renderThreadPane(); }
        };
      });
    };

    document.getElementById('btn-inbox').onclick = () => {
      modalRoot.innerHTML = '<div role="dialog" aria-label="Inbox">' +
        '<div role="tablist"><div role="tab" aria-selected="true">Unreads</div><div role="tab" aria-selected="false">Mentions</div></div>' +
        state.inbox.map((x) => '<div role="article" class="message_1"><span class="channel_1">' + esc(x.channel) + '</span><span class="username_1">' + esc(x.author) + '</span><time datetime="' + esc(x.time) + '">10:00</time><div id="message-content-' + x.id + '">' + esc(x.content) + '</div></div>').join('') +
        '<button type="button" aria-label="Close">X</button></div>';
      modalRoot.querySelector('[aria-label="Close"]').onclick = () => { modalRoot.innerHTML = ''; };
    };

    document.getElementById('btn-members').onclick = () => { state.showMembers = !state.showMembers; renderAside(); };

    const searchBox = mainEl.querySelector('[role="combobox"][aria-label^="Search"]');
    searchBox.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = (searchBox.innerText || '').trim().toLowerCase();
        const hits = Object.values(state.messages).flat().filter((m) => m.content.toLowerCase().includes(q));
        searchEl.hidden = false;
        searchEl.innerHTML = '<section aria-label="Search Results"><header class="searchHeader_1">' + hits.length + ' Results</header>' +
          hits.map((m) => '<div class="searchResultGroup_1"><div class="channelName_1">#general</div><div id="search-result-' + m.id + '" role="article"><span class="username_1">' + esc(m.author) + '</span><time datetime="' + esc(m.time) + '">10:00</time><div id="message-content-' + m.id + '">' + esc(m.content) + '</div></div></div>').join('') +
          '</section>';
      }
    });

    bindChatEvents(mainEl, state.channelId);
    renderAside();
    renderThreadPane();
  }

  // Sidebar navigation
  document.querySelector('[data-list-item-id="guildsnav___home"]').onclick = (e) => {
    e.preventDefault();
    history.pushState({}, '', '/channels/@me');
    state.view = 'friends';
    state.guildId = '@me';
    render();
  };
  document.querySelector('[data-list-item-id="guildsnav___111111111111111111"]').onclick = () => {
    history.pushState({}, '', '/channels/111111111111111111/222222222222222222');
    state.view = 'channel'; state.guildId = '111111111111111111'; state.channelId = '222222222222222222'; state.channelName = 'general';
    render();
  };
  document.querySelector('[data-list-item-id="guildsnav___111111111111111112"]').onclick = () => {
    history.pushState({}, '', '/channels/111111111111111112/222222222222222222');
    state.view = 'channel'; state.guildId = '111111111111111112'; state.channelId = '222222222222222222'; state.channelName = 'general';
    render();
  };
  document.querySelectorAll('#private-nav a').forEach((aEl) => {
    aEl.onclick = (e) => {
      e.preventDefault();
      const href = aEl.getAttribute('href');
      history.pushState({}, '', href);
      if (href === '/channels/@me') { state.view = 'friends'; state.guildId = '@me'; }
      else {
        state.view = 'channel'; state.guildId = '@me';
        state.channelId = href.split('/').pop();
        state.channelName = aEl.textContent.trim();
      }
      render();
    };
  });
  document.querySelectorAll('#server-nav a').forEach((aEl) => {
    aEl.onclick = (e) => {
      e.preventDefault();
      const href = aEl.getAttribute('href');
      history.pushState({}, '', href);
      const parts = href.split('/');
      state.view = 'channel'; state.guildId = parts[2]; state.channelId = parts[3]; state.channelName = aEl.textContent.trim();
      render();
    };
  });

  // Audio & presence
  document.getElementById('mute-btn').onclick = () => { state.muted = !state.muted; render(); };
  document.getElementById('deafen-btn').onclick = () => { state.deafened = !state.deafened; render(); };
  document.getElementById('avatar-btn').onclick = () => {
    if (modalRoot.querySelector('[role="dialog"][aria-label="User Status"]')) { modalRoot.innerHTML = ''; return; }
    modalRoot.innerHTML = '<div role="dialog" aria-label="User Status">' +
      '<button type="button" id="your-status-btn">Status: ' + esc(state.status) + '</button>' +
      '<div id="status-submenu" hidden>' +
      '<div role="menuitem" id="set-status-submenu-online">Online</div>' +
      '<div role="menuitem" id="set-status-submenu-idle">Idle</div>' +
      '<div role="menuitem" id="set-status-submenu-dnd">Do Not Disturb</div>' +
      '<div role="menuitem" id="set-status-submenu-invisible">Invisible</div>' +
      '</div></div>';
    const sub = document.getElementById('status-submenu');
    const stBtn = document.getElementById('your-status-btn');
    stBtn.onmouseenter = () => { sub.hidden = false; };
    stBtn.onclick = () => { sub.hidden = false; };
    const map = { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', invisible: 'Invisible' };
    for (const [k, label] of Object.entries(map)) {
      document.getElementById('set-status-submenu-' + k).onclick = () => {
        state.status = label;
        modalRoot.innerHTML = '';
        render();
      };
    }
  };

  // Global hotkeys (Ctrl+K quick switcher, Escape)
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      modalRoot.innerHTML = '<div role="dialog" aria-label="Quick Switcher"><input aria-label="Quick Switcher" placeholder="Where would you like to go?" />' +
        '<div role="listbox"><div role="option" data-target="/channels/@me/333333333333333333">Alice</div>' +
        '<div role="option" data-target="/channels/111111111111111111/222222222222222222">#general</div></div></div>';
      modalRoot.querySelector('input').focus();
      modalRoot.querySelectorAll('[role="option"]').forEach((opt) => {
        opt.onclick = () => {
          const t = opt.dataset.target;
          history.pushState({}, '', t);
          const parts = t.split('/');
          state.view = 'channel'; state.guildId = parts[2]; state.channelId = parts[3];
          state.channelName = opt.textContent.replace(/^#/, '').trim();
          modalRoot.innerHTML = '';
          render();
        };
      });
    } else if (e.key === 'Escape') {
      modalRoot.innerHTML = '';
      menuRoot.innerHTML = '';
      if (state.unread) { state.unread = false; render(); }
    }
  });

  // Test hook buttons
  document.getElementById('btn-push-incoming').onclick = () => {
    const id = String(state.msgSeq++);
    const msg = { id, author: 'Alice', time: new Date().toISOString(), content: 'Realtime incoming message!', pinned: false, reactions: [], attachments: [] };
    currentMessages().push(msg);
    const ol = mainEl.querySelector('ol[data-list-id="chat-messages"]');
    if (ol) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderMessageLi(state.channelId, msg);
      ol.appendChild(tmp.firstElementChild);
    }
  };
  document.getElementById('btn-trigger-mfa').onclick = () => {
    modalRoot.innerHTML = '<div role="dialog" aria-modal="true"><h2>Multi-Factor Authentication</h2><p>Enter 6-digit auth code</p><input autocomplete="one-time-code" placeholder="6-digit authentication code" /></div>';
  };
  document.getElementById('btn-trigger-captcha').onclick = () => {
    modalRoot.innerHTML = '<div role="dialog" aria-modal="true"><h2>Wait! Are you human?</h2><p>Please confirm you are not a robot.</p><iframe title="hCaptcha challenge" src="about:blank"></iframe></div>';
  };

  render();
</script>
</body>
</html>`;
}

async function approve(host, ticket) {
  await host.action({ op: 'accept', key: ticket });
}

async function run() {
  a.ok(fs.existsSync(ADAPTER_MODULE), `Missing installed skill runtime: ${ADAPTER_MODULE}`);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'open-ego-discord-all42-'));
  const uploadDir = path.join(temp, 'uploads');
  const gwDir = path.join(temp, 'gateway');
  fs.mkdirSync(uploadDir, { recursive: true });
  const sampleFile = path.join(uploadDir, 'hello-open-ego.txt');
  fs.writeFileSync(sampleFile, 'Open Ego 42-action attachment test\n', 'utf8');

  const cdnServer = await listen((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    res.end("document.documentElement.dataset.cdnLoaded = '1';\n");
  });
  const blockedServer = await listen((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"evil":true}');
  });
  const cdnOrigin = 'http://127.0.0.1:' + cdnServer.address().port;
  const blockedOrigin = 'http://127.0.0.1:' + blockedServer.address().port;
  const html = buildFullDiscordSpaHtml(cdnOrigin, blockedOrigin);
  const appServer = await listen((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  const appOrigin = 'http://127.0.0.1:' + appServer.address().port;

  fs.writeFileSync(
    path.join(temp, 'adapters.json'),
    JSON.stringify({ module: ADAPTER_MODULE, enabled: ['discord'], uploadRoots: [uploadDir] }, null, 2),
    'utf8'
  );

  const host = await createHost({ folder: temp });
  let gwSrv;
  try {
    const api = await connect({ folder: host.pipe.folder, code: host.pipe.issue().code, label: 'All-42 Discord QA' });
    const pending = api.createTaskSpace({
      name: 'Discord All 42',
      url: appOrigin + '/channels/111111111111111111/222222222222222222',
      allowed: [appOrigin],
      resources: [cdnOrigin],
      taskProfile: 'discord_all42',
      adapters: ['discord'],
      capabilities: ['read', 'navigate', 'interact', 'capture', 'files'],
      ttl: 900000,
    });
    let ticket;
    for (let i = 0; i < 40 && !ticket; i++) {
      ticket = [...host.broker.pending.keys()][0];
      if (!ticket) await new Promise((r) => setTimeout(r, 50));
    }
    await approve(host, ticket);
    const task = await pending;
    const page = task.page('p1');
    const entry = await host.engine.sessions.get(task.spaceId);
    const rawPage = entry.context.pages()[0];

    const { createOpenEgoDiscordClient } = await import(pathToFileURL(RUNNER_MODULE).href);
    const alerts = [];
    const discord = createOpenEgoDiscordClient({
      task,
      page,
      focusWindow: false,
      runCli: async (args, { stdinText } = {}) => {
        if (args[0] === 'auth') {
          return { ok: true, exitCode: 0, parsed: { ok: true, identities: { user: { openId: 'ou_qa_42' } } } };
        }
        alerts.push(stdinText);
        return { ok: true, exitCode: 0, parsed: { ok: true, data: { message_id: 'om_qa_' + alerts.length } } };
      },
    });

    const passed = [];
    const runAction = async (name, input = {}, assertFn = () => {}) => {
      const res = await discord.execute(name, input);
      a.equal(res.ok, true, `${name} failed: ${JSON.stringify(res)}`);
      await assertFn(res);
      passed.push(name);
      return res;
    };

    // 1. getSessionState
    await runAction('getSessionState', {}, (r) => a.equal(r.data.ready, true));
    // 2. listGuilds
    await runAction('listGuilds', {}, (r) => a.ok(r.data.guilds.length >= 2));
    // 3. openGuild
    await runAction('openGuild', { name: 'Open Ego Guild' });
    // 4. listChannels
    await runAction('listChannels', {}, (r) => a.ok(r.data.channels.length >= 2));
    // 5. openChannel
    await runAction('openChannel', { name: 'random' }, (r) => a.equal(r.data.channelName, 'random'));
    await discord.execute('openChannel', { name: 'general' });
    // 6. readRecentMessages
    await runAction('readRecentMessages', { limit: 10 }, (r) => a.ok(r.data.messages.length >= 2));
    // 7. readChannelHistory
    await runAction('readChannelHistory', { all: true, limit: 50 }, (r) => a.ok(r.data.messages.length >= 2));
    // 8. checkUnreadNotifications
    await runAction('checkUnreadNotifications', {}, (r) => a.equal(r.data.hasUnread, true));
    // 9. markChannelRead
    await runAction('markChannelRead', {});
    // 10. searchMessages
    await runAction('searchMessages', { query: 'Welcome' }, (r) =>
      a.ok((r.data.results || r.data.messages || []).length >= 1)
    );
    // 11. readPinnedMessages
    await runAction('readPinnedMessages', {}, (r) => a.ok((r.data.pins || []).length >= 1));
    // 12. pinMessage (on msg 444444444444444441)
    await runAction('pinMessage', { messageId: '444444444444444441', confirm: true });
    // 13. unpinMessage (on msg 444444444444444441)
    await runAction('unpinMessage', { messageId: '444444444444444441', confirm: true });
    // 14. addReaction
    await runAction('addReaction', { messageId: '444444444444444441', emoji: 'fire', confirm: true });
    // 15. removeReaction
    await runAction('removeReaction', { messageId: '444444444444444441', emoji: 'fire', confirm: true });
    // 16. listMembers
    await runAction('listMembers', {}, (r) => a.ok(r.data.members.length >= 2));
    // 17. readInbox
    await runAction('readInbox', {}, (r) => a.ok(r.data.items.length >= 1));
    // 18. listThreads
    await runAction('listThreads', {}, (r) => a.ok(r.data.threads.length >= 1));
    // 19. openThread
    await runAction('openThread', { name: 'release-thread' });
    // 20. closeThreadPane
    await runAction('closeThreadPane', {});
    await discord.execute('openChannel', { name: 'general' });
    // 21. createThread
    await runAction('createThread', {
      messageId: '444444444444444441',
      name: 'qa-thread',
      message: 'Thread started via Open Ego',
      confirm: true,
    });
    await discord.execute('closeThreadPane', {});
    // 22. draftMessage
    await runAction('draftMessage', { text: 'Draft line 1\nDraft line 2', replace: true }, (r) =>
      a.equal(r.data.verified, true)
    );
    // 23. attachFiles
    await runAction('attachFiles', { files: [sampleFile] }, (r) => a.equal(r.data.count, 1));
    // 24. removeAttachments
    await runAction('removeAttachments', {}, (r) => a.equal(r.data.remaining, 0));
    // 25. clearDraft
    await runAction('clearDraft', {}, (r) => a.equal(r.data.verified, true));
    // 26. sendMessage
    const sent = await runAction('sendMessage', { text: 'Message to edit and delete', confirm: true }, (r) =>
      a.ok(r.data.messageId)
    );
    // 27. replyToMessage
    await runAction('replyToMessage', { messageId: sent.data.messageId, text: 'Reply via Open Ego', confirm: true });
    // 28. editMessage
    await runAction('editMessage', { messageId: sent.data.messageId, text: 'Edited via Open Ego', confirm: true });
    // 29. deleteMessage
    await runAction('deleteMessage', { messageId: sent.data.messageId, confirm: true });
    // 30. sendMedia
    await runAction('sendMedia', { files: [sampleFile], caption: 'Media via Open Ego', confirm: true });
    // 31. watchNewMessages (trigger live incoming message during watch)
    const watchPromise = runAction('watchNewMessages', { timeoutMs: 6000 }, (r) => {
      const list = r.data.newMessages || r.data.messages || [];
      a.ok(list.some((m) => (m.content || '').includes('Realtime incoming message!')));
    });
    await new Promise((r) => setTimeout(r, 700));
    await rawPage.click('#btn-push-incoming');
    await watchPromise;
    // 32. setPresence
    await runAction('setPresence', { status: 'idle', confirm: true });
    // 33. setAudioState
    await runAction('setAudioState', { muted: true, deafened: false, confirm: true });
    // 34. listDirectMessages
    await runAction('listDirectMessages', {}, (r) => a.ok(r.data.conversations.length >= 2));
    // 35. openDirectMessage
    await runAction('openDirectMessage', { username: 'Alice' });
    // 36. getUserProfile (in DM)
    await runAction('getUserProfile', { fullProfile: true }, (r) => a.ok(r.data.profile));
    // 37. readFriendMessages
    await runAction('readFriendMessages', { username: 'Alice', limit: 10 }, (r) =>
      a.ok(r.data.messages.some((m) => m.content.includes('Alice DM')))
    );
    // 38. quickSwitch
    await runAction('quickSwitch', { query: 'general', select: true });
    // 39. openHome
    await runAction('openHome', { tab: 'online' });
    // 40. listFriends
    await runAction('listFriends', { tab: 'all' }, (r) => a.ok(r.data.friends.length >= 2));
    // 41. sendFriendRequest
    await runAction('sendFriendRequest', { username: 'dave_new', confirm: true });
    // 42. respondFriendRequest
    await runAction('respondFriendRequest', { username: 'charlie_qa', decision: 'accept', confirm: true });

    // Verify exact 42 unique Discord actions passed!
    const uniquePassed = [...new Set(passed)];
    a.equal(uniquePassed.length, 42, `Expected 42 unique actions passed, got ${uniquePassed.length}`);

    // Verify all 14 external actions reject missing confirm: true inside real Open Ego TrustedAdapterHost
    const externalChecks = [
      ['sendMessage', { text: 'blocked' }],
      ['sendMedia', { files: [sampleFile] }],
      ['replyToMessage', { messageId: '444444444444444441', text: 'blocked' }],
      ['editMessage', { messageId: '444444444444444441', text: 'blocked' }],
      ['deleteMessage', { messageId: '444444444444444441' }],
      ['addReaction', { messageId: '444444444444444441', emoji: 'fire' }],
      ['removeReaction', { messageId: '444444444444444441', emoji: 'fire' }],
      ['pinMessage', { messageId: '444444444444444441' }],
      ['unpinMessage', { messageId: '444444444444444441' }],
      ['createThread', { name: 't', message: 'm' }],
      ['sendFriendRequest', { username: 'bob' }],
      ['respondFriendRequest', { username: 'bob', decision: 'accept' }],
      ['setPresence', { status: 'online' }],
      ['setAudioState', { muted: false }],
    ];
    for (const [act, inp] of externalChecks) {
      await a.rejects(
        () => discord.execute(act, inp),
        (err) => err.code === 'INPUT_VALIDATION_FAILED' || err.code === 'CONFIRMATION_REQUIRED',
        `${act} must enforce confirm: true`
      );
    }

    // Verify EgoGatewayServer (EGO_BACKEND=open-ego) driving THIS real Camoucat browser over HTTP!
    const { startEgoGatewayServer } = await import(pathToFileURL(GATEWAY_MODULE).href);
    const { createEgoGatewayClient } = await import(pathToFileURL(CLIENT_MODULE).href);
    gwSrv = await startEgoGatewayServer({
      hosts: ['127.0.0.1'],
      port: 0,
      dataDir: gwDir,
      backend: 'open-ego',
      openEgo: {
        client: api,
        focusWindow: async () => ({ focused: true, app: 'camoucat' }),
        presets: {
          discord: {
            name: 'Discord Gateway Live',
            url: appOrigin + '/channels/111111111111111111/222222222222222222',
            allowed: [appOrigin],
            resources: [cdnOrigin],
            taskProfile: 'discord_gw_e2e',
            adapters: ['discord'],
            capabilities: ['read', 'navigate', 'interact'],
          },
        },
      },
      apiKey: 'sk_ego_all42_key',
    });
    const gwBase = 'http://127.0.0.1:' + gwSrv.listener.boundAddresses()[0].port;
    const gwClient = createEgoGatewayClient({ baseUrl: gwBase, apiKey: 'sk_ego_all42_key' });
    const gwHealth = await gwClient.health({ deep: true });
    a.equal(gwHealth.ok, true);
    a.equal(gwHealth.data.ego_browser.backend, 'open-ego');

    // Approve Gateway's live Discord TaskSpace creation and run HTTP execute + batch against real Camoucat
    const autoApprove = (async () => {
      for (let i = 0; i < 60; i++) {
        const nextTicket = [...host.broker.pending.keys()][0];
        if (nextTicket) {
          await approve(host, nextTicket);
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    })();
    const gwExec = await gwClient.execute({
      site: 'discord',
      action: 'getSessionState',
      input: {},
      keepOpen: true,
    });
    await autoApprove;
    a.equal(gwExec.ok, true, `Gateway execute failed: ${JSON.stringify(gwExec.data)}`);
    a.equal(gwExec.data.result.data.ready, true);
    const gwSpaceId = gwExec.data.space_id;
    const gwBatch = await gwClient.batch({
      spaceId: gwSpaceId,
      keepOpen: true,
      steps: [
        { id: 'b1', site: 'discord', action: 'listGuilds', input: {} },
        { id: 'b2', site: 'discord', action: 'readRecentMessages', input: { limit: 5 } },
      ],
    });
    a.equal(gwBatch.ok, true);
    a.equal(gwBatch.data.results.length, 2);
    const gwFin = await gwClient.finishSpace(gwSpaceId);
    a.equal(gwFin.ok, true);

    // Verify CAPTCHA + MFA automatic handoff & Feishu alert
    await rawPage.click('#btn-trigger-captcha');
    const captchaCheck = await discord.checkChallenge();
    a.equal(captchaCheck.handoff, true);
    a.equal(captchaCheck.code, 'HUMAN_VERIFICATION_REQUIRED');
    a.equal(captchaCheck.feishu.ok, true);
    a.equal((await task.status()).state, 'waiting');

    await task.cancel();
    console.log('PASS ALL 42 DISCORD ACTIONS ON REAL CAMOUCAT + OPEN EGO SKILL', {
      totalActionsPassed: uniquePassed.length,
      externalGatesVerified: externalChecks.length,
      gatewayBackend: gwHealth.data.ego_browser.backend,
      gatewayExecuteAndBatchVerified: true,
      captchaHandoffVerified: true,
      feishuAlertsSent: alerts.length,
    });
  } finally {
    if (gwSrv) await gwSrv.stop().catch(() => {});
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
