'use strict';

const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { id, check, shortText } = require('../../packages/policy/index.cjs');
const runtime = require('./runtime.cjs');
const { proxyAddress } = require('../../packages/policy/proxy.cjs');
const { writeProfileProxy } = require('./proxy.cjs');

const execFileAsync = promisify(execFile);

const CONSOLE_USER_JS = [
  'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);',
  'user_pref("browser.tabs.inTitlebar", 0);',
  'user_pref("browser.toolbars.bookmarks.visibility", "never");',
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("browser.sessionstore.resume_from_crash", false);',
  'user_pref("browser.startup.homepage_override.mstone", "ignore");',
  'user_pref("ui.systemUsesDarkTheme", 1);',
  'user_pref("layout.css.prefers-color-scheme.content-override", 0);',
  'user_pref("browser.tabs.warnOnClose", false);',
  'user_pref("browser.link.open_newwindow", 1);',
].join('\n');

const CONSOLE_USER_CHROME_CSS = [
  '#TabsToolbar, #nav-bar, #PersonalToolbar, #toolbar-menubar, #sidebar-box, #sidebar-splitter {',
  '  visibility: collapse !important;',
  '}',
  '#navigator-toolbox {',
  '  border-bottom: none !important;',
  '}',
].join('\n');

class PersonalSpaces {
  constructor(store, folder, guest, options = {}) {
    this.store = store;
    this.folder = folder;
    this.guest = guest;
    this.consoleMode = Boolean(options.consoleMode && !guest);
    this.logger = options.logger;
    this.openUrl = options.openUrl || null;
    this.live = new Map();
    this.opening = new Map();
    this.previews = new Map();
    this.items = store.get('native-spaces', [{ id: 'home', name: guest ? 'Guest Space' : 'Personal', pinned: false }]);
  }

  rememberBrowserPid(launcherPid, browserPid) {
    for (const entry of this.live.values()) {
      if (entry.pid === launcherPid) {
        entry.browserPid = browserPid;
        break;
      }
    }
  }

  get primaryBrowserPid() {
    const active = this.live.get(this.current) || this.live.get('home') || [...this.live.values()][0];
    return active?.browserPid || active?.pid || 0;
  }

  list() {
    return this.items.map((s) => {
      const active = this.live.get(s.id);
      return {
        ...s,
        proxy: s.proxy || '',
        open: !!active,
        preview: this.previews.get(s.id)?.revision,
        proxyPending: !!active && active.proxy !== (s.proxy || ''),
      };
    });
  }

  rememberPreview(pid, jpeg) {
    if (
      this.guest ||
      this.quitting ||
      jpeg.length > 350000 ||
      !jpeg.startsWith('/9j/') ||
      /[^A-Za-z0-9+/=]/.test(jpeg)
    ) {
      return;
    }
    const key = this.current;
    if (this.live.get(key)?.pid !== pid) return;
    this.previews.set(key, { revision: id(), src: 'data:image/jpeg;base64,' + jpeg });
  }

  change(op, key, value) {
    const item = this.items.find((s) => s.id === key);
    if (op !== 'create') check(item, 'SPACE_NOT_FOUND');
    if (op === 'create' || op === 'rename') {
      const config = op === 'create' && typeof value === 'object' && value ? value : { name: value };
      const name = shortText(config.name, 48);
      check(name && !this.items.some((t) => t !== item && t.name === name), 'NAME_CONFLICT');
      if (op === 'rename') item.name = name;
      else {
        check(this.items.length < 32, 'SPACE_LIMIT');
        key = id('personal_');
        // Personal spaces allow user-configured local proxy tools (e.g. 127.0.0.1:7890)
        // while still blocking cloud metadata / 0.0.0.0 addresses.
        this.items.push({ name, id: key, pinned: false, proxy: proxyAddress(config.proxy, { allowPrivate: true }) });
      }
    } else if (op === 'proxy') {
      item.proxy = proxyAddress(value, { allowPrivate: true });
    } else if (op === 'pin') {
      item.pinned = !item.pinned;
    } else if (op === 'remove') {
      check(key !== 'home' && !item.pinned && !this.live.has(key), 'CLOSE_WINDOW_FIRST');
      this.items = this.items.filter((t) => t !== item);
      this.previews.delete(key);
    } else if (op === 'move') {
      const dest = this.items.find((t) => t.id === value);
      check(dest && dest !== item && dest.pinned === item.pinned, 'BAD_TARGET');
      this.items.splice(this.items.indexOf(item), 1);
      this.items.splice(this.items.indexOf(dest), 0, item);
    }
    this.items.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    this.store.set('native-spaces', this.items);
    return key;
  }

  get current() {
    // Insertion order doubles as the switch history. A closed space drops out.
    return [...this.live.keys()].at(-1) || 'home';
  }

  select(key) {
    const entry = this.live.get(key);
    if (!entry) return;
    this.live.delete(key);
    this.live.set(key, entry);
    this.tray?.send('focus ' + entry.pid);
  }

  #targetUrl(key) {
    if (this.url) return this.url + '.' + key;
    if (this.openUrl) return this.openUrl(key);
    return '';
  }

  async open(key) {
    check(!this.quitting, 'APP_NOT_RUNNING');
    check(this.items.some((s) => s.id === key) && /^(home|personal_[\w-]{16})$/.test(key), 'SPACE_NOT_FOUND');

    // Deduplicate concurrent opens so watch <pid> is always delivered before focus <pid>
    if (this.opening.has(key)) return this.opening.get(key);

    const existing = this.live.get(key);
    if (existing) {
      if (this.tray) {
        this.select(key);
        return true;
      }
      await execFileAsync(runtime.shieldPath(), [String(process.pid), runtime.exe, existing.profile, 'focus'], {
        windowsHide: true,
      });
      return true;
    }

    const work = (async () => {
      const isConsoleShell = this.consoleMode && key === 'home';
      const profile = this.guest
        ? fs.mkdtempSync(path.join(this.folder, 'guest-'))
        : path.join(this.folder, isConsoleShell ? 'console-shell' : key === 'home' ? 'browser' : key);
      fs.mkdirSync(profile, { recursive: true });
      if (isConsoleShell) {
        const chromeDir = path.join(profile, 'chrome');
        fs.mkdirSync(chromeDir, { recursive: true });
        fs.writeFileSync(path.join(profile, 'user.js'), CONSOLE_USER_JS + '\n', 'utf8');
        fs.writeFileSync(path.join(chromeDir, 'userChrome.css'), CONSOLE_USER_CHROME_CSS + '\n', 'utf8');
      }
      const proxy = isConsoleShell
        ? ''
        : proxyAddress(this.items.find((s) => s.id === key).proxy, { allowPrivate: true });
      if (!this.guest && !isConsoleShell) writeProfileProxy(profile, proxy, { allowPrivate: true });
      const launchUrl = this.#targetUrl(key);
      const child = spawn(
        runtime.exe,
        ['-no-remote', '-wait-for-browser', '-profile', profile, this.guest ? '-private-window' : '-url', launchUrl],
        { stdio: 'ignore', windowsHide: false }
      );
      const entry = { profile, exit: null, pid: child.pid, browserPid: 0, proxy };
      entry.exit = once(child, 'exit')
        .then(([code]) => code)
        .catch(() => 1)
        .then(async (code) => {
          const selected = this.current === key;
          this.live.delete(key);
          if (child.pid) this.tray?.send('forget ' + child.pid);
          if (
            selected &&
            this.live.size &&
            this.tray &&
            !this.quitting &&
            !entry.restarting &&
            (code || this.transient)
          ) {
            this.select(this.current);
          }
          if (this.guest && path.dirname(profile) === this.folder && /^guest-[\w-]+$/.test(path.basename(profile))) {
            await fs.promises.rm(profile, { force: true, recursive: true, maxRetries: 5 }).catch(() => {});
          }
          return code;
        });
      await once(child, 'spawn');
      entry.pid = child.pid;
      this.live.set(key, entry);
      this.tray?.send('watch ' + child.pid);
      if (this.tray && this.current === key && !this.quitting) this.select(key);
      return true;
    })();

    this.opening.set(key, work);
    try {
      return await work;
    } finally {
      this.opening.delete(key);
    }
  }

  async restart(key) {
    const active = this.live.get(key);
    check(active && this.tray && !active.restarting, 'SPACE_NOT_FOUND');
    this.select(key);
    active.restarting = true;
    this.tray.send('close ' + active.pid);
    let timer;
    try {
      await Promise.race([
        active.exit,
        new Promise((r) => {
          timer = setTimeout(r, 12000);
        }),
      ]);
      if (this.live.get(key) === active) {
        this.select(key);
        check(false, 'CLOSE_WINDOW_FIRST');
      }
      if (this.tray && !this.quitting && !this.live.has(key)) await this.open(key);
    } finally {
      clearTimeout(timer);
      active.restarting = false;
    }
  }

  async run(url) {
    if (url) this.url = url;
    await this.open('home');
    let status = 0;
    while (this.live.size) status = (await Promise.race([...this.live.values()].map((s) => s.exit))) || status;
    return status;
  }
}

module.exports = { PersonalSpaces };
