const el = (id) => document.getElementById(id);

const I18N = {
  'zh-CN': {
    backLabel: '回到当前空间',
    switchSpace: '切换个人空间',
    filterLabel: '筛选空间',
    filterAll: '全部空间',
    filterTasks: '仅任务空间',
    filterPersonal: '仅个人空间',
    minimize: '收起到托盘',
    clients: '本机客户端',
    allSpacesTip: '所有空间 · Ctrl+Shift+S',
    searchPlaceholder: '搜索个人空间和任务空间',
    searchAria: '搜索空间',
    viewSpaces: '查看空间',
    navLibrary: '资料库',
    navBackground: '后台任务',
    navDemo: '接管演练',
    navLab: '交互实验室',
    navNew: '新建空间',
    navOverview: '所有空间',
    connecting: '正在连接',
    disconnected: '连接已断开，正在重连…',
    overviewAria: '空间概览',
    close: '关闭',
    generateCode: '生成配对码',
    pairHelp: '配对码 90 秒内有效，仅在本机终端输入。每个任务都需要你单独授权。',
    cursorHudLabel: '显示实时 Agent 虚拟光标与动作标签',
    onboardingTitle: '快速上手 · MCP 与书签导入',
    onboardingDesc: '可将以下 MCP 配置复制到 Claude / Cursor / Codex，或在本机终端使用 open-ego CLI：',
    mcpSnippetLabel: 'MCP 配置 (stdio)',
    pairSnippetLabel: '终端配对命令',
    copy: '复制',
    copied: '已复制',
    copyFailed: '请手动选中复制',
    bookmarkSummary: (n) =>
      n > 0
        ? `已只读导入 ${n} 条安全书签（未读取 Cookie/密码）。可运行 open-ego import list 发现更多浏览器。`
        : '尚未导入书签。运行 open-ego import list 可只读扫描 Chrome / Edge / Firefox 书签（绝不读取密码或 Cookie）。',
    sampleSite: '本机示例站点 ',
    noClients: '暂无已配对的客户端',
    revoke: '撤销',
    pendingRequests: (n) => `${n} 项授权请求`,
    spacesCount: (n) => `${n} 个空间`,
    spacesFooter: (n) => `◇  ${n} 个空间`,
    openPrefix: '打开 ',
    newPersonalTitle: '新建个人空间',
    newPersonalDesc: '新空间使用独立的 Cookie、缓存和本地存储。',
    editProxyTitle: '设置 IP 代理',
    spaceName: '空间名称',
    proxyLabel: 'IP 代理',
    optional: '可选',
    proxyHint: '支持 HTTP 和 SOCKS5。可填 IP:端口，留空使用默认网络。请勿填入账号或密码。',
    proxyNoteOpen: '保存后重开此空间生效。其他空间的网络和登录状态不受影响。',
    proxyNoteClosed: '首次打开时使用所选网络。更换代理不会清除此空间的登录状态。',
    clearProxy: '清空代理',
    createAndOpen: '创建并打开',
    save: '保存',
    cancel: '取消',
    confirm: '确认',
    defaultNet: '默认网络',
    proxyPrefix: 'IP 代理 · ',
    proxyTaskTip: '任务网络在创建时设置，运行期间保持不变',
    reopenApply: '重开生效',
    nextOpenApply: '下次打开生效',
    pin: '固定',
    unpin: '取消固定',
    rename: '重命名',
    remove: '移除',
    moveLeft: '前移',
    moveRight: '后移',
    takeOver: '接管',
    handBack: '交还并继续',
    stopTask: '停止任务',
    shareReadOnly: '只读共享此页',
    unshare: '撤销共享',
    agentWaiting: 'Agent 请求你接管',
    currentSpace: '当前空间',
    opened: '已打开',
    lastViewed: '上次浏览',
    personalSpace: '个人空间',
    tabCount: (n) => `${n} 个标签`,
    recentPage: ' · 最近浏览的页面',
    spaceHome: ' · 空间首页',
    requestTitle: (owner, claim, name) => `${owner} 申请${claim ? '认领' : '创建'}任务 · ${name}`,
    requestMinutes: (scopes, min) => `${scopes} · ${min} 分钟`,
    requestTaskProfile: (name) => `独立持久化资料：${name}（与个人空间隔离，保留本任务登录态）`,
    requestResources: (list) => `静态资源域：${list}`,
    requestAdapters: (list) => `受信任站点适配器：${list}`,
    interactNote: '此任务可以在上述站点提交表单，操作时不再逐项询问。',
    taskProxyLabel: '该任务的 IP 代理',
    taskProxyPlaceholder: '默认网络，或输入 HTTP / SOCKS5 地址',
    taskProxyClaimNote: '沿用该任务的网络与独立资料。',
    taskProxyNewNote: '留空使用默认网络。代理在任务开始后固定。',
    allow: '允许',
    reject: '拒绝',
    confirmRestartTitle: '重开空间以应用代理',
    confirmRestartMsg: (name) => `重开「${name}」以应用代理？此空间的窗口将关闭，请先保存未完成的内容。`,
    confirmRemoveTitle: '移除个人空间',
    confirmRemoveMsg: (name) => `移除「${name}」？个人浏览资料会保留在本机。`,
    renameTitle: '重命名空间',
    guestMode: '访客模式',
    demoMode: '本机演练',
    standby: {
      warm: '任务引擎已就绪',
      busy: '任务执行中',
      warming: '正在准备任务引擎',
      cold: '任务引擎未就绪',
      limited: '内存紧张，已暂停预热',
      off: '任务引擎按需启动',
    },
    states: {
      running: '运行中',
      waiting: '等待用户',
      manual: '用户接管',
      review: '待确认',
      cancelled: '已停止',
      finished: '已完成',
      failed: '出错',
      personal: '个人',
      archived: '已归档',
    },
    errors: {
      NAME_CONFLICT: '请换一个空间名称',
      NAME_REQUIRED: '请输入空间名称',
      SPACE_LIMIT: '已达到个人空间数量上限',
      CLOSE_WINDOW_FIRST: '请先关闭对应的窗口并取消固定',
      CONTROL_LOST: '控制权已更新，请重新选择',
      INVALID_PROXY: '请输入有效的 IP:端口、http://主机:端口 或 socks5://主机:端口，不支持账号密码。',
      PROXY_PRIVATE_DENIED: '不允许使用该保留或内网代理地址。',
      PROXY_LOCKED: '运行中的任务保留创建时的代理。',
      TICKET_EXPIRED: '该授权请求已过期或已处理。',
      ORIGIN_DENIED: '请求的站点不在允许范围内。',
      APP_NOT_RUNNING: 'Open Ego 服务未在运行。',
      GUEST_RESTRICTED: '访客模式下不支持此操作。',
      BUSY: '当前任务正忙，请稍候重试。',
      NO_HANDOFF: '当前任务未处于接管状态。',
      HUMAN_REQUIRED: '当前页面包含受保护内容，需要人工处理。',
      PAIRING_LOCKED: '配对失败次数过多，请稍后再试。',
    },
    saveFailed: (code) => `保存失败 · ${code}`,
    opFailed: (code) => `操作未完成 · ${code}`,
  },
  en: {
    backLabel: 'Back to space',
    switchSpace: 'Switch personal space',
    filterLabel: 'Filter spaces',
    filterAll: 'All Spaces',
    filterTasks: 'Task Spaces',
    filterPersonal: 'Personal Spaces',
    minimize: 'Minimize to Tray',
    clients: 'Local Clients',
    allSpacesTip: 'All Spaces · Ctrl+Shift+S',
    searchPlaceholder: 'Search personal and task spaces',
    searchAria: 'Search spaces',
    viewSpaces: 'View spaces',
    navLibrary: 'Library',
    navBackground: 'Background Demo',
    navDemo: 'Handoff Demo',
    navLab: 'Interaction Lab',
    navNew: 'New Space',
    navOverview: 'All Spaces',
    connecting: 'Connecting',
    disconnected: 'Disconnected. Reconnecting…',
    overviewAria: 'Space Overview',
    close: 'Close',
    generateCode: 'Generate Pairing Code',
    pairHelp:
      'Pairing codes expire in 90 seconds. Enter locally in your terminal only. Every task requires separate approval.',
    cursorHudLabel: 'Show live Agent cursor & action label',
    onboardingTitle: 'Quick Setup · MCP & Bookmarks',
    onboardingDesc: 'Copy this MCP config into Claude / Cursor / Codex, or run CLI commands locally:',
    mcpSnippetLabel: 'MCP Config (stdio)',
    pairSnippetLabel: 'Terminal Pairing',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Select text to copy',
    bookmarkSummary: (n) =>
      n > 0
        ? `${n} safe bookmarks imported read-only (no cookies/passwords read). Run open-ego import list for more.`
        : 'No bookmarks imported yet. Run open-ego import list to scan Chrome / Edge / Firefox bookmarks safely.',
    sampleSite: 'Local fixture site ',
    noClients: 'No paired local clients',
    revoke: 'Revoke',
    pendingRequests: (n) => `${n} pending request${n > 1 ? 's' : ''}`,
    spacesCount: (n) => `${n} space${n === 1 ? '' : 's'}`,
    spacesFooter: (n) => `◇  ${n} space${n === 1 ? '' : 's'}`,
    openPrefix: 'Open ',
    newPersonalTitle: 'New Personal Space',
    newPersonalDesc: 'Each space keeps isolated cookies, cache, and local storage.',
    editProxyTitle: 'Configure IP Proxy',
    spaceName: 'Space Name',
    proxyLabel: 'IP Proxy',
    optional: 'Optional',
    proxyHint: 'Supports HTTP and SOCKS5 (host:port). Leave blank for default network. Credentials are not allowed.',
    proxyNoteOpen: 'Reopen this space after saving to apply the proxy. Other spaces are unaffected.',
    proxyNoteClosed: 'Applies when this space opens. Changing proxy keeps cookies and storage intact.',
    clearProxy: 'Clear Proxy',
    createAndOpen: 'Create & Open',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
    defaultNet: 'Default Network',
    proxyPrefix: 'Proxy · ',
    proxyTaskTip: 'Task proxy is fixed when created and cannot change while running',
    reopenApply: 'Reopen to apply',
    nextOpenApply: 'Applies on next open',
    pin: 'Pin',
    unpin: 'Unpin',
    rename: 'Rename',
    remove: 'Remove',
    moveLeft: 'Move earlier',
    moveRight: 'Move later',
    takeOver: 'Take Over',
    handBack: 'Hand Back',
    stopTask: 'Stop Task',
    shareReadOnly: 'Share Read-Only',
    unshare: 'Revoke Share',
    agentWaiting: 'Agent requested handoff',
    currentSpace: 'Current',
    opened: 'Open',
    lastViewed: 'Last viewed',
    personalSpace: 'Personal',
    tabCount: (n) => `${n} tab${n === 1 ? '' : 's'}`,
    recentPage: ' · Recently viewed page',
    spaceHome: ' · Space home',
    requestTitle: (owner, claim, name) => `${owner} requested to ${claim ? 'claim' : 'create'} · ${name}`,
    requestMinutes: (scopes, min) => `${scopes} · ${min} min`,
    requestTaskProfile: (name) => `Persistent task profile: ${name} (isolated from personal spaces)`,
    requestResources: (list) => `Read-only resources: ${list}`,
    requestAdapters: (list) => `Trusted site adapters: ${list}`,
    interactNote: 'This task may submit forms on the approved origins without per-click prompts.',
    taskProxyLabel: 'Task IP Proxy',
    taskProxyPlaceholder: 'Default network, or http:// / socks5:// address',
    taskProxyClaimNote: 'Keeps the existing task network and isolated profile.',
    taskProxyNewNote: 'Leave blank for default network. Fixed once started.',
    allow: 'Allow',
    reject: 'Deny',
    confirmRestartTitle: 'Reopen Space to Apply Proxy',
    confirmRestartMsg: (name) => `Reopen "${name}" to apply the proxy? Save any unsaved work first.`,
    confirmRemoveTitle: 'Remove Personal Space',
    confirmRemoveMsg: (name) => `Remove "${name}"? Local browser profile data remains on disk.`,
    renameTitle: 'Rename Space',
    guestMode: 'Guest Mode',
    demoMode: 'Local Demo',
    standby: {
      warm: 'Task engine ready',
      busy: 'Task running',
      warming: 'Warming task engine',
      cold: 'Task engine cold',
      limited: 'Paused (low memory)',
      off: 'On-demand engine',
    },
    states: {
      running: 'Running',
      waiting: 'Waiting',
      manual: 'Manual',
      review: 'Review',
      cancelled: 'Stopped',
      finished: 'Finished',
      failed: 'Failed',
      personal: 'Personal',
      archived: 'Archived',
    },
    errors: {
      NAME_CONFLICT: 'Please choose a different space name.',
      NAME_REQUIRED: 'Space name is required.',
      SPACE_LIMIT: 'Maximum number of personal spaces reached.',
      CLOSE_WINDOW_FIRST: 'Close the window and unpin this space first.',
      CONTROL_LOST: 'Control state changed; please try again.',
      INVALID_PROXY: 'Enter a valid host:port, http://host:port, or socks5://host:port without credentials.',
      PROXY_PRIVATE_DENIED: 'This reserved or private proxy address is not allowed.',
      PROXY_LOCKED: 'Running tasks keep their creation-time proxy.',
      TICKET_EXPIRED: 'This approval request has expired or was already handled.',
      ORIGIN_DENIED: 'Requested origin is not permitted.',
      APP_NOT_RUNNING: 'Open Ego host is not running.',
      GUEST_RESTRICTED: 'This action is unavailable in guest mode.',
      BUSY: 'Task is busy; please retry shortly.',
      NO_HANDOFF: 'Task is not currently in manual control.',
      HUMAN_REQUIRED: 'Protected content on this page requires human handling.',
      PAIRING_LOCKED: 'Too many failed pairing attempts; please wait.',
    },
    saveFailed: (code) => `Save failed · ${code}`,
    opFailed: (code) => `Action failed · ${code}`,
  },
};

function detectDefaultLocale() {
  return /^zh/i.test(navigator.language || '') ? 'zh-CN' : 'en';
}

let lang = detectDefaultLocale();
let csrfToken = '';
let current = new URLSearchParams(location.search).get('space') || 'home';
if (location.search || location.hash) history.replaceState(null, '', '/');

let data = null;
let lastClientsKey = '';
let lastRequestsKey = '';
let lastSpacesKey = '';
let lastStandbyKey = '';
let pairTimer = null;
let pollTimer = null;
let pollDelay = 700;
let rendering = false;
let grid = false;
let query = '';
let editing = null;
const proxyDrafts = new Map();
const previewCache = new Map();

function t() {
  return I18N[lang] || I18N.en;
}

function applyStaticLocale() {
  const s = t();
  document.documentElement.lang = lang;
  el('back').setAttribute('aria-label', s.backLabel);
  el('current').setAttribute('aria-label', s.switchSpace);
  el('current').title = s.switchSpace;
  el('filter').setAttribute('aria-label', s.filterLabel);
  el('filter').options[0].textContent = s.filterAll;
  el('filter').options[1].textContent = s.filterTasks;
  el('filter').options[2].textContent = s.filterPersonal;
  el('minimize').textContent = s.minimize;
  el('connections').textContent = s.clients;
  el('count').title = s.allSpacesTip;
  el('localeToggle').textContent = lang === 'zh-CN' ? 'EN' : '中文';
  el('query').placeholder = s.searchPlaceholder;
  el('query').setAttribute('aria-label', s.searchAria);
  el('overviewGrid').setAttribute('aria-label', s.overviewAria);
  el('close').setAttribute('aria-label', s.close);
  el('drawerTitle').textContent = s.clients;
  el('pair').textContent = s.generateCode;
  el('pairHelp').textContent = s.pairHelp;
  el('cursorHudLabel').textContent = s.cursorHudLabel;
  el('onboardingTitle').textContent = s.onboardingTitle;
  el('onboardingDesc').textContent = s.onboardingDesc;
  el('mcpSnippetLabel').textContent = s.mcpSnippetLabel;
  el('pairSnippetLabel').textContent = s.pairSnippetLabel;
  el('copyMcp').textContent = s.copy;
  el('copyPair').textContent = s.copy;
  el('spaceFieldLabel').textContent = s.spaceName;
  el('proxyFieldLabel').textContent = s.proxyLabel;
  el('proxyOptional').textContent = s.optional;
  el('proxyHint').textContent = s.proxyHint;
  el('clearProxy').textContent = s.clearProxy;
  el('confirmCancel').textContent = s.cancel;
  el('confirmOk').textContent = s.confirm;
  for (const span of document.querySelectorAll('[data-i18n]')) {
    const key = span.getAttribute('data-i18n');
    if (s[key]) span.textContent = s[key];
  }
}

async function ensureSession() {
  if (csrfToken) return csrfToken;
  const r = await fetch('/session', { credentials: 'same-origin' });
  if (!r.ok) throw new Error('ACCESS_DENIED');
  const info = await r.json();
  csrfToken = info.token;
  if (info.space && current === 'home') current = info.space;
  return csrfToken;
}

async function call(op, key, epoch, value) {
  await ensureSession();
  const r = await fetch('/command', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Open-Ego': csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, key, epoch, value }),
  });
  const reply = await r.json();
  if (!r.ok) {
    if (r.status === 403 && reply.code === 'ACCESS_DENIED') csrfToken = '';
    throw new Error(reply.code || 'OPERATION_FAILED');
  }
  return reply.value;
}

function node(parent, tag, text, style) {
  const n = document.createElement(tag);
  n.textContent = text || '';
  if (style) n.className = style;
  parent.append(n);
  return n;
}

function message(text) {
  el('notice').hidden = !text;
  el('noticeText').textContent = text || '';
}

function openConfirmDialog({ title, text, inputValue = null }) {
  return new Promise((resolve) => {
    const dlg = el('confirmDialog');
    const wrap = el('confirmInputWrap');
    const inp = el('confirmInput');
    el('confirmTitle').textContent = title;
    el('confirmMessage').textContent = text || '';
    const hasInput = inputValue !== null;
    wrap.hidden = !hasInput;
    inp.required = hasInput;
    inp.value = hasInput ? inputValue : '';
    const cleanup = (val) => {
      el('confirmForm').onsubmit = null;
      el('confirmCancel').onclick = null;
      dlg.oncancel = null;
      if (dlg.open) dlg.close();
      resolve(val);
    };
    el('confirmForm').onsubmit = (e) => {
      e.preventDefault();
      cleanup(hasInput ? inp.value.trim() : true);
    };
    el('confirmCancel').onclick = () => cleanup(null);
    dlg.oncancel = (e) => {
      e.preventDefault();
      cleanup(null);
    };
    dlg.showModal();
    if (hasInput) inp.select();
  });
}

function showGrid(open) {
  grid = open;
  document.body.classList.toggle('grid', open);
  el('home').hidden = open;
  for (const key of ['back', 'filter', 'overviewGrid']) el(key).hidden = !open;
  if (!open) {
    query = '';
    el('query').value = '';
    el('filter').value = 'all';
  }
  lastSpacesKey = '';
  if (data) drawSpaces();
}

function network(item) {
  const s = t();
  const create = !item?.id;
  editing = item || {};
  el('networkTitle').textContent = create ? s.newPersonalTitle : s.editProxyTitle;
  el('networkSpace').textContent = create ? s.newPersonalDesc : item.name;
  el('spaceField').hidden = !create;
  el('spaceName').disabled = !create;
  el('spaceName').value = create ? 'Space ' + (data.personal.length + 1) : item.name;
  el('proxy').value = item?.proxy || '';
  el('networkNote').textContent = item?.open ? s.proxyNoteOpen : s.proxyNoteClosed;
  el('saveNetwork').textContent = create ? s.createAndOpen : s.save;
  el('networkError').hidden = true;
  el('network').showModal();
  el(create ? 'spaceName' : 'proxy').select();
}

el('cancelNetwork').onclick = () => el('network').close();
el('clearProxy').onclick = () => {
  el('proxy').value = '';
  el('proxy').focus();
};
el('noticeClose').onclick = () => message('');

el('networkForm').onsubmit = async (event) => {
  event.preventDefault();
  const key = editing.id;
  const proxy = el('proxy').value.trim();
  const saveBtn = el('saveNetwork');
  saveBtn.disabled = true;
  saveBtn.classList.add('busy');
  try {
    if (key) await call('proxy', key, undefined, proxy);
    else await call('create', undefined, undefined, { name: el('spaceName').value, proxy });
    el('network').close();
    message('');
    showGrid(true);
    await refresh(true);
  } catch (e) {
    const s = t();
    el('networkError').hidden = false;
    el('networkError').textContent = s.errors[e.message] || s.saveFailed(e.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.classList.remove('busy');
  }
};

async function run(btn, op, item, value) {
  const s = t();
  const { id, epoch, name } = item || {};
  if (op === 'create' || op === 'proxy') {
    network(item);
    return;
  }
  if (op === 'restartPersonal') {
    const ok = await openConfirmDialog({ title: s.confirmRestartTitle, text: s.confirmRestartMsg(name) });
    if (!ok) return;
  }
  if (op === 'rename') {
    const nextName = await openConfirmDialog({ title: s.renameTitle, text: '', inputValue: name || '' });
    if (!nextName) return;
    value = nextName;
  }
  if (op === 'remove') {
    const ok = await openConfirmDialog({ title: s.confirmRemoveTitle, text: s.confirmRemoveMsg(name) });
    if (!ok) return;
  }
  btn.disabled = true;
  btn.classList.add('busy');
  message('');
  try {
    const result = await call(op, id, epoch, value);
    if (op === 'openPersonal') showGrid(false);
    if (op === 'pair') {
      clearTimeout(pairTimer);
      el('code').textContent = result.code;
      pairTimer = setTimeout(() => (el('code').textContent = ''), 90000);
    }
    if (['accept', 'background', 'demo', 'create'].includes(op)) {
      el('drawer').close();
      showGrid(true);
    }
    await refresh(true);
  } catch (e) {
    const text = s.errors[e.message] || s.opFailed(e.message);
    if (op === 'accept' && el('drawer').open) {
      const errNode = btn.parentNode.querySelector('.error');
      if (errNode) errNode.textContent = text;
    } else {
      message(text);
    }
  } finally {
    btn.disabled = false;
    btn.classList.remove('busy');
  }
}

function button(parent, text, op, item, style) {
  const btn = node(parent, 'button', text, style);
  btn.onclick = () => run(btn, op, item);
  return btn;
}

function startPreview(thumb, space) {
  const page = node(thumb, 'span', null, 'start-preview');
  page.setAttribute('aria-hidden', 'true');
  const top = node(page, 'span', null, 'mini-header');
  node(top, 'span', space.name + '  ⌄');
  node(top, 'span', el('count').textContent);
  const logo = node(page, 'span', 'Open Ego', 'mini-logo');
  logo.prepend(el('home').querySelector('svg').cloneNode(true));
  const search = node(page, 'span', null, 'mini-search');
  node(search, 'span', '⌕');
  node(search, 'span', el('query').placeholder);
  node(search, 'span', '→');
  const shortcuts = node(page, 'span', null, 'mini-shortcuts');
  for (const link of document.querySelectorAll('#home nav > :not([hidden])')) {
    const shortcut = node(shortcuts, 'span', link.lastChild.textContent);
    shortcut.prepend(link.querySelector('i').cloneNode(true));
  }
}

async function loadPreview(thumb, tItem) {
  const cacheKey = tItem.personal ? `p:${tItem.id}:${tItem.preview}` : `t:${tItem.id}:${tItem.epoch}:${tItem.document}`;
  const cached = previewCache.get(cacheKey);
  const applySrc = async (src) => {
    const img = document.createElement('img');
    img.alt = tItem.name;
    img.src = src;
    await img.decode();
    if (thumb.isConnected && grid) thumb.replaceChildren(img);
  };
  if (cached) {
    applySrc(cached).catch(() => {});
    return;
  }
  try {
    const src = await call(
      tItem.personal ? 'personalPreview' : 'preview',
      tItem.id,
      tItem.epoch,
      tItem.personal ? tItem.preview : undefined
    );
    previewCache.set(cacheKey, src);
    if (previewCache.size > 48) previewCache.delete(previewCache.keys().next().value);
    await applySrc(src);
  } catch {}
}

function drawSpaces() {
  const s = t();
  const all = [...data.personal.map((x) => ({ ...x, personal: true })), ...data.tasks];
  const here = all.find((item) => item.id === current);
  document.title = 'Open Ego · ' + (here?.name || s.navOverview);

  const picker = el('current');
  if (
    picker.options.length !== data.personal.length ||
    data.personal.some((item, i) => picker.options[i].value !== item.id || picker.options[i].text !== item.name)
  ) {
    picker.replaceChildren(...data.personal.map((item) => new Option(item.name, item.id)));
    picker.value = current;
  }
  picker.disabled = data.personal.length < 2;
  el('count').textContent = all.length;
  el('count').classList.toggle('busy', data.requests.length > 0 || data.tasks.some((item) => item.state === 'waiting'));
  el('spaces').textContent = s.spacesFooter(all.length);
  if (!grid) return;

  const filter = el('filter').value;
  el('filter').options[0].textContent = s.spacesCount(all.length);
  const spacesSig = JSON.stringify({ filter, query, lang, guest: data.guest, standby: !!data.standby, all });
  if (spacesSig === lastSpacesKey) return;
  lastSpacesKey = spacesSig;

  const container = el('tasks');
  container.replaceChildren();
  const filtered = all
    .filter(
      (item) =>
        (filter === 'all' || (filter === 'personal' ? item.personal : !item.personal)) &&
        [item.name, item.site, item.title].join(' ').toLowerCase().includes(query)
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const personalGroup = filtered.filter((x) => x.personal);
  for (const item of filtered) {
    const article = node(
      container,
      'article',
      null,
      (item.state || 'personal') + (current === item.id ? ' current' : '')
    );
    const thumb = node(article, 'button', null, 'thumb');
    thumb.setAttribute('aria-label', s.openPrefix + item.name);
    thumb.onclick = () =>
      item.id === current ? showGrid(false) : run(thumb, item.personal ? 'openPersonal' : 'focus', item);
    const done = ['finished', 'cancelled', 'failed', 'archived'].includes(item.state);
    thumb.disabled = done && !item.pages;
    const waiting = item.state === 'waiting';
    if (item.personal) {
      startPreview(thumb, item);
      thumb.title = item.name + (item.preview ? s.recentPage : s.spaceHome);
      if (item.id === current) thumb.setAttribute('aria-current', 'true');
    } else {
      const iconNode = node(thumb, 'i', waiting ? '☝︎' : done ? '✓' : '◇');
      iconNode.setAttribute('aria-hidden', 'true');
      node(thumb, 'strong', waiting ? s.agentWaiting : item.title || item.name);
      node(thumb, 'small', item.site || s.states[item.state] || item.status);
    }
    if (item.preview) loadPreview(thumb, item);

    const caption = node(article, 'div', null, 'caption');
    if (!item.personal) node(caption, 'span', s.states[item.state] || item.status, 'badge');
    node(caption, 'strong', (item.pinned ? '◆  ' : '') + item.name);
    node(
      caption,
      'small',
      item.personal
        ? item.id === current
          ? s.currentSpace
          : item.open
            ? s.opened
            : item.preview
              ? s.lastViewed
              : s.personalSpace
        : s.tabCount(item.pages)
    );
    if (data.guest) continue;

    const net = node(article, 'div', null, 'network');
    const networkLabel = item.proxy || s.defaultNet;
    if (item.personal) {
      const edit = button(net, s.proxyPrefix + networkLabel, 'proxy', item);
      edit.title = `${s.editProxyTitle} · ${item.name}`;
      if (item.proxyPending) {
        if (data.standby) button(net, s.reopenApply, 'restartPersonal', item, 'pending');
        else node(net, 'span', s.nextOpenApply, 'pending');
      }
    } else {
      node(net, 'span', s.proxyPrefix + networkLabel).title = s.proxyTaskTip;
    }

    const tools = node(article, 'div', null, 'tools');
    button(tools, item.pinned ? s.unpin : s.pin, 'pin', item);
    button(tools, s.rename, 'rename', item);
    if (item.personal) {
      const samePinGroup = personalGroup.filter((x) => Boolean(x.pinned) === Boolean(item.pinned));
      const idx = samePinGroup.findIndex((x) => x.id === item.id);
      if (idx > 0) {
        const prevBtn = node(tools, 'button', '←');
        prevBtn.setAttribute('aria-label', s.moveLeft);
        prevBtn.onclick = () => run(prevBtn, 'move', { id: item.id }, samePinGroup[idx - 1].id);
      }
      if (idx >= 0 && idx < samePinGroup.length - 1) {
        const nextBtn = node(tools, 'button', '→');
        nextBtn.setAttribute('aria-label', s.moveRight);
        nextBtn.onclick = () => run(nextBtn, 'move', { id: item.id }, samePinGroup[idx + 1].id);
      }
    }
    if (!item.pinned && (done || (item.personal && !item.open && item.id !== 'home'))) {
      button(tools, s.remove, 'remove', item);
    }

    if (item.personal) {
      article.draggable = true;
      article.ondragstart = (e) => e.dataTransfer.setData('text/open-ego-space', item.id);
      article.ondragover = (e) => e.preventDefault();
      article.ondrop = (e) => {
        e.preventDefault();
        const key = e.dataTransfer.getData('text/open-ego-space');
        if (key && key !== item.id) run(thumb, 'move', { id: key }, item.id);
      };
    } else if (!done) {
      const actions = node(article, 'div', null, 'actions');
      if (item.state === 'manual') button(actions, s.handBack, 'resume', item, 'take');
      else button(actions, s.takeOver, 'take', item, 'take');
      button(actions, s.stopTask, 'stop', item, 'stop');
      if (item.notice && !['REQUESTED_BY_AGENT', 'USER_IN_CONTROL'].includes(item.notice)) {
        node(actions, 'small', s.errors[item.notice] || item.notice);
      }
      for (const p of item.sharing) {
        const row = node(actions, 'div', `${p.label} · ${p.site} · ${p.title}`);
        const share = node(row, 'button', p.shared ? s.unshare : s.shareReadOnly);
        share.onclick = () =>
          run(share, p.shared ? 'unshare' : 'share', item, { label: p.label, document: p.document });
      }
    }
  }
  if (!data.guest && filter !== 'tasks') {
    button(container, '＋', 'create', undefined, 'plus').setAttribute('aria-label', s.newPersonalTitle);
  }
}

function draw() {
  const s = t();
  const standbySig = JSON.stringify({
    lang,
    guest: data.guest,
    demo: data.demo,
    standby: data.standby,
    cursorHud: data.cursorHud,
    installRoot: data.installRoot,
    importedBookmarks: data.importedBookmarks,
  });
  if (standbySig !== lastStandbyKey) {
    lastStandbyKey = standbySig;
    el('engine').textContent = data.guest
      ? s.guestMode
      : data.demo
        ? s.demoMode
        : s.standby[data.standby] || 'Open Ego';
    el('minimize').hidden = !data.standby;
    el('pair').disabled = data.guest;
    el('connections').hidden = data.guest;
    el('new').hidden = data.guest || !!data.demo;
    el('overview').hidden = !!data.demo;
    el('cursorHudToggle').checked = data.cursorHud !== false;
    el('cursorHudToggle').disabled = Boolean(data.guest);
    const root = (data.installRoot || '<PATH_TO_OPEN_EGO>').replace(/\\/g, '/');
    el('mcpSnippet').textContent = JSON.stringify(
      { mcpServers: { 'open-ego': { command: 'node', args: [`${root}/tools/host-browser.cjs`] } } },
      null,
      2
    );
    el('pairSnippet').textContent =
      'open-ego pair   # paste code locally\nopen-ego session --id=work -e "return await connect()"';
    el('bookmarkSummary').textContent = s.bookmarkSummary(data.importedBookmarks || 0);
    for (const key of ['library', 'demo', 'lab', 'background']) el(key).hidden = !data.demo;
    if (data.demo) {
      el('library').href = data.demo + '/';
      el('lab').href = data.demo + '/lab';
      el('sample').textContent = s.sampleSite + data.demo;
    }
  }

  const clientsSig = JSON.stringify({ lang, clients: data.clients });
  if (clientsSig !== lastClientsKey) {
    lastClientsKey = clientsSig;
    el('clients').replaceChildren();
    for (const c of data.clients) {
      const row = node(el('clients'), 'div', null, 'line');
      node(row, 'span', c.name);
      button(row, s.revoke, 'revoke', { id: c.client });
    }
    if (!data.clients.length) node(el('clients'), 'p', s.noClients);
  }

  el('pending').hidden = !data.requests.length;
  el('pending').textContent = s.pendingRequests(data.requests.length);
  for (const key of proxyDrafts.keys()) {
    if (!data.requests.some((r) => r.ticket === key)) proxyDrafts.delete(key);
  }

  const requestsSig = JSON.stringify({ lang, requests: data.requests });
  const focusedInRequests = el('requests').contains(document.activeElement);
  if (requestsSig !== lastRequestsKey && !focusedInRequests) {
    lastRequestsKey = requestsSig;
    el('requests').replaceChildren();
    for (const r of data.requests) {
      const card = node(el('requests'), 'div');
      node(card, 'strong', s.requestTitle(r.owner, r.claim, r.name));
      node(card, 'p', r.allowed.join('  ·  '));
      if (r.resources?.length) node(card, 'p', s.requestResources(r.resources.join(', ')));
      if (r.taskProfile) node(card, 'p', s.requestTaskProfile(r.taskProfile));
      if (r.adapters?.length) node(card, 'p', s.requestAdapters(r.adapters.join(', ')));
      node(card, 'p', s.requestMinutes(r.scopes.join(' / '), Math.ceil(r.ttl / 60000)));
      if (r.scopes.includes('interact')) node(card, 'p', s.interactNote);
      const label = node(card, 'label', s.taskProxyLabel);
      const input = node(label, 'input');
      input.placeholder = s.taskProxyPlaceholder;
      input.maxLength = 320;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = proxyDrafts.get(r.ticket) ?? r.proxy ?? '';
      input.disabled = !!r.claim;
      input.oninput = () => proxyDrafts.set(r.ticket, input.value);
      node(card, 'p', r.claim ? s.taskProxyClaimNote : s.taskProxyNewNote);
      node(card, 'p', null, 'error').setAttribute('role', 'alert');
      const allow = node(card, 'button', s.allow, 'primary');
      allow.onclick = () => run(allow, 'accept', { id: r.ticket }, input.value.trim());
      button(card, s.reject, 'reject', { id: r.ticket });
    }
  }

  drawSpaces();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  const interval = document.hidden ? Math.max(pollDelay, 5000) : pollDelay;
  pollTimer = setTimeout(() => refresh(false), interval);
}

async function refresh(force = false) {
  if (rendering) return;
  rendering = true;
  try {
    const state = await call('state');
    pollDelay = 700;
    if (state.locale && state.locale !== 'auto' && I18N[state.locale] && state.locale !== lang) {
      lang = state.locale;
      applyStaticLocale();
    }
    data = state;
    if (force) {
      lastStandbyKey = '';
      lastClientsKey = '';
      lastSpacesKey = '';
    }
    draw();
  } catch {
    el('engine').textContent = t().disconnected;
    el('code').textContent = '';
    pollDelay = Math.min(5000, Math.round(pollDelay * 1.6));
  } finally {
    rendering = false;
    schedulePoll();
  }
}

el('localeToggle').onclick = async () => {
  lang = lang === 'zh-CN' ? 'en' : 'zh-CN';
  applyStaticLocale();
  lastClientsKey = '';
  lastRequestsKey = '';
  lastSpacesKey = '';
  lastStandbyKey = '';
  if (data) draw();
  try {
    await call('locale', undefined, undefined, lang);
  } catch {}
};

for (const k of ['pair', 'demo', 'background', 'new']) {
  el(k).onclick = () => run(el(k), k === 'new' ? 'create' : k);
}
el('minimize').onclick = () => run(el('minimize'), 'minimize', { id: current });
el('cursorHudToggle').onchange = async (event) => {
  const checked = event.target.checked;
  try {
    await call('cursorHud', undefined, undefined, checked);
  } catch (e) {
    event.target.checked = !checked;
    message(t().saveFailed(e.message));
  }
};
async function copySnippet(btn, text) {
  try {
    await navigator.clipboard.writeText(text);
    const orig = t().copy;
    btn.textContent = t().copied;
    setTimeout(() => {
      btn.textContent = orig;
    }, 1500);
  } catch {
    message(t().copyFailed);
  }
}
el('copyMcp').onclick = () => copySnippet(el('copyMcp'), el('mcpSnippet').textContent);
el('copyPair').onclick = () => copySnippet(el('copyPair'), el('pairSnippet').textContent);
el('current').onchange = (event) => {
  const picker = event.target;
  const target = data.personal.find((s) => s.id === picker.value);
  picker.value = current;
  if (target && target.id !== current) run(picker, 'openPersonal', target);
};
for (const k of ['connections', 'pending']) el(k).onclick = () => el('drawer').showModal();
el('close').onclick = () => el('drawer').close();
for (const k of ['back', 'spaces', 'overview', 'count']) el(k).onclick = () => showGrid(!grid);
el('filter').onchange = () => {
  lastSpacesKey = '';
  drawSpaces();
};
el('search').onsubmit = (e) => {
  e.preventDefault();
  query = el('query').value.trim().toLowerCase();
  showGrid(true);
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh(false);
});
document.addEventListener('keydown', (e) => {
  if (el('drawer').open || el('network').open || el('confirmDialog').open) return;
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyS') {
    e.preventDefault();
    showGrid(!grid);
  }
  if (e.key === 'Escape' && grid) showGrid(false);
});

applyStaticLocale();
refresh(true);
