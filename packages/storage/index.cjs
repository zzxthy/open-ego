'use strict';

const { DatabaseSync } = require('node:sqlite');
const { randomBytes, createCipheriv, createDecipheriv, scryptSync } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { id, cleanUrl, web, redact, shortText, check, fault } = require('../policy/index.cjs');

const SCHEMA_VERSION = 2;

const defaults = Object.freeze({
  theme: 'system',
  locale: 'auto',
  vertical: false,
  zoom: 1,
  search: 'bing',
  motion: true,
  cursorHud: true,
  diagnostics: false,
  home: true,
  history: true,
  idleMinutes: 30,
  stayInTray: false,
  retainDays: 7,
  suggestions: true,
  firstRun: true,
  bookmarksBar: false,
  profileWindow: false,
  vaultEnabled: false,
  lastTab: 'overview',
  copyShortcut: 'Ctrl+Shift+C',
  graphics: 'default',
  highContrast: false,
});

function settings(input = {}) {
  const r = { ...defaults };
  for (const k of Object.keys(defaults)) {
    if (typeof input[k] === typeof defaults[k]) r[k] = input[k];
  }
  if (!['light', 'dark', 'system'].includes(r.theme)) r.theme = 'system';
  if (!['auto', 'en', 'zh-CN'].includes(r.locale)) r.locale = 'auto';
  if (!['bing', 'google', 'duckduckgo', 'baidu'].includes(r.search)) r.search = 'bing';
  if (!['overview', 'window', 'blank'].includes(r.lastTab)) r.lastTab = 'overview';
  if (!['', 'Ctrl+Shift+C', 'Ctrl+Alt+C', 'Ctrl+Shift+Y', 'Ctrl+Alt+L'].includes(r.copyShortcut)) {
    r.copyShortcut = defaults.copyShortcut;
  }
  if (!['default', 'software'].includes(r.graphics)) r.graphics = 'default';
  r.zoom = Math.max(0.5, Math.min(2, Number(r.zoom) || 1));
  r.idleMinutes = Math.min(1440, Math.max(1, Math.floor(r.idleMinutes || 30)));
  r.retainDays = Math.min(90, Math.max(1, Math.floor(r.retainDays || 7)));
  return r;
}

function openDatabaseWithRecovery(folder, onRecover) {
  if (folder === ':memory:') return new DatabaseSync(':memory:');
  fs.mkdirSync(folder, { recursive: true });
  const dbPath = path.join(folder, 'workspace.sqlite');

  function openAndCheck() {
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000;');
      const checkRow = db.prepare('PRAGMA quick_check(1)').get();
      const ok = checkRow && Object.values(checkRow)[0] === 'ok';
      if (!ok) throw new Error('SQLITE_CORRUPT');
      return db;
    } catch (e) {
      try {
        db.close();
      } catch {}
      throw e;
    }
  }

  try {
    return openAndCheck();
  } catch (err) {
    const msg = String(err?.message || err);
    if (!/corrupt|not a database|malformed|disk image/i.test(msg)) throw err;
    const backup = `${dbPath}.corrupt-${Date.now()}`;
    for (const ext of ['', '-wal', '-shm']) {
      const src = dbPath + ext;
      if (fs.existsSync(src)) {
        try {
          fs.renameSync(src, backup + ext);
        } catch {}
      }
    }
    onRecover?.({ backup, reason: msg });
    return openAndCheck();
  }
}

class Store {
  constructor(folder = ':memory:', options = {}) {
    this.folder = folder;
    this.pendingDeletion = new Set();
    this.recoveredFrom = null;
    this.db = openDatabaseWithRecovery(folder, (info) => {
      this.recoveredFrom = info;
      options.onRecover?.(info);
    });
    this.#migrate();
    this.db.exec("UPDATE receipts SET status='OUTCOME_UNKNOWN' WHERE status='PENDING'");
    this.readAudit = [];
    this.stmtAudit = this.db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)');
    this.stmtMark = this.db.prepare('INSERT OR REPLACE INTO receipts VALUES(?,?,?,?)');
    this.stmtUncertain = this.db.prepare(
      "SELECT 1 FROM receipts WHERE h=? AND status IN ('PENDING','OUTCOME_UNKNOWN') LIMIT 1"
    );
    this.stmtReceipt = this.db.prepare('SELECT h,status FROM receipts WHERE k=?');
    this.profileList = this.get('profiles', [
      { id: 'default', name: 'Default Profile', color: '#5578d6', avatar: 'O' },
    ]);
    this.prefs = settings(this.get('settings', {}));
    this.prune();
  }

  #migrate() {
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS audit(ts INTEGER,scope TEXT,op TEXT,status TEXT,ref TEXT);' +
        'CREATE TABLE IF NOT EXISTS receipts(k TEXT PRIMARY KEY,h TEXT NOT NULL,status TEXT NOT NULL,ts INTEGER NOT NULL);' +
        'CREATE INDEX IF NOT EXISTS receipts_hash ON receipts(h);' +
        'CREATE TABLE IF NOT EXISTS pages(kind TEXT,profile TEXT,url TEXT,title TEXT,ts INTEGER,batch TEXT,PRIMARY KEY(kind,profile,url));'
    );
    const versionRow = this.db.prepare('PRAGMA user_version').get();
    const version = Number(versionRow?.user_version || 0);
    if (version < 1) {
      if (
        !this.db
          .prepare('PRAGMA table_info(pages)')
          .all()
          .some((f) => f.name === 'folder')
      ) {
        this.db.exec("ALTER TABLE pages ADD COLUMN folder TEXT NOT NULL DEFAULT ''");
      }
      this.db.exec('PRAGMA user_version = 1');
    }
    if (version < SCHEMA_VERSION) {
      this.db.exec('CREATE INDEX IF NOT EXISTS audit_ts ON audit(ts)');
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    }
  }

  schemaVersion() {
    return Number(this.db.prepare('PRAGMA user_version').get()?.user_version || 0);
  }

  integrityCheck() {
    const row = this.db.prepare('PRAGMA quick_check(1)').get();
    return Boolean(row && Object.values(row)[0] === 'ok');
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  get(k, or) {
    const row = this.db.prepare('SELECT v FROM kv WHERE k=?').get(k);
    if (!row) return or;
    try {
      return JSON.parse(row.v);
    } catch {
      return or;
    }
  }

  set(k, v) {
    this.db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').run(k, JSON.stringify(v));
    return v;
  }

  updatePrefs(p) {
    const next = settings({ ...this.prefs, ...p });
    this.set('settings', next);
    this.prefs = next;
    this.prune();
    return next;
  }

  impact(profile) {
    check(
      this.profileList.some((p) => p.id === profile),
      'PROFILE_NOT_FOUND'
    );
    const counts = { bookmark: 0, history: 0, reading: 0 };
    for (const row of this.db
      .prepare('SELECT kind,COUNT(*) as n FROM pages WHERE profile=? GROUP BY kind')
      .all(profile)) {
      if (Object.hasOwn(counts, row.kind)) counts[row.kind] = row.n;
    }
    const length = (key) => this.get(key, []).length;
    return {
      ...counts,
      permissions: length('permissions:' + profile),
    };
  }

  profile(action, values) {
    const i = this.profileList.findIndex((x) => x.id === values.id);
    if (action === 'add' || action === 'edit') {
      const name = shortText(values.name, 32);
      check(name, 'NAME_REQUIRED');
      check(!this.profileList.some((x, j) => x.name === name && (action === 'add' || i !== j)), 'NAME_CONFLICT');
      if (action === 'edit') check(i >= 0, 'PROFILE_NOT_FOUND');
      const p = {
        id: action === 'add' ? id('pf_') : this.profileList[i].id,
        name,
        avatar: Array.from(shortText(values.avatar || name, 6))[0] || 'O',
        color: /^#[0-9a-fA-F]{6}$/.test(values.color) ? values.color : '#5578d6',
      };
      const photo = values.photo === undefined && action === 'edit' ? this.profileList[i]?.photo : values.photo;
      if (photo) {
        check(
          typeof photo === 'string' && photo.length < 38000 && /^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(photo),
          'BAD_PHOTO'
        );
        p.photo = photo;
      }
      if (action === 'add') this.profileList.push(p);
      else this.profileList[i] = p;
    } else if (action === 'remove') {
      check(i >= 0 && values.id !== 'default' && this.profileList[i].name === values.confirm, 'CONFIRM_PROFILE');
      this.profileList.splice(i, 1);
      this.db.prepare('DELETE FROM pages WHERE profile=?').run(values.id);
      for (const key of ['permissions:', 'lastBatch:', 'approval:']) {
        this.db.prepare('DELETE FROM kv WHERE k=?').run(key + values.id);
      }
      this.set(
        'restore',
        this.get('restore', []).filter((r) => r.profile !== values.id)
      );
    } else if (action === 'move') {
      check(i >= 0, 'PROFILE_NOT_FOUND');
      const [p] = this.profileList.splice(i, 1);
      this.profileList.splice(Math.max(0, Math.min(this.profileList.length, values.order | 0)), 0, p);
    } else {
      throw fault('UNKNOWN_PROFILE_ACTION');
    }
    this.set('profiles', this.profileList);
    return this.profileList;
  }

  remember(kind, profile, raw, title = '', batch = '', meta = {}) {
    if (!this.profileList.some((x) => x.id === profile) || (kind === 'history' && !this.prefs.history)) {
      return false;
    }
    check(['bookmark', 'history', 'reading'].includes(kind), 'INVALID_COLLECTION');
    const u = web(raw);
    const url = cleanUrl(u.href);
    const name = redact(title, 96) || u.hostname;
    const insert = kind === 'history' && !batch ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
    const rawTs = Number(meta.ts);
    const dt = Number.isFinite(rawTs) && rawTs > 0 && rawTs <= Date.now() + 86400000 ? Math.floor(rawTs) : Date.now();
    if (kind === 'history' && batch && dt < Date.now() - this.prefs.retainDays * 86400000) return false;
    const folder = kind === 'history' ? '' : shortText(meta.folder || '', 80);
    return (
      this.db
        .prepare(insert + ' INTO pages(kind,profile,url,title,ts,batch,folder) VALUES(?,?,?,?,?,?,?)')
        .run(kind, profile, url, name, dt, batch, folder).changes > 0
    );
  }

  list(kind, profile, query = '', limit = 250) {
    return this.db
      .prepare(
        'SELECT title,url,ts,folder FROM pages WHERE kind=? AND profile=? AND (instr(lower(title),lower(?)) OR instr(lower(url),lower(?)) OR instr(lower(folder),lower(?))) ORDER BY ts DESC,rowid DESC LIMIT ?'
      )
      .all(kind, profile, query, query, query, Math.max(1, Math.min(limit, 5000)))
      .map((r) => {
        if (!r.folder) r.folder = undefined;
        return r;
      });
  }

  remove(kind, profile, url) {
    return url
      ? this.db.prepare('DELETE FROM pages WHERE kind=? AND profile=? AND url=?').run(kind, profile, url).changes
      : this.db.prepare('DELETE FROM pages WHERE kind=? AND profile=?').run(kind, profile).changes;
  }

  audit(scope, op, status, ref = '', readOnly = false) {
    const row = [Date.now(), shortText(scope, 40), shortText(op, 40), shortText(status, 40), String(ref).slice(0, 12)];
    if (!readOnly) {
      this.stmtAudit.run(...row);
      return;
    }
    this.readAudit.push(row);
    if (this.readAudit.length >= 64) this.flushReads();
    else if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flushReads(), 120);
      this.flushTimer.unref();
    }
  }

  flushReads() {
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.readAudit.length) return;
    this.transaction(() => {
      for (const row of this.readAudit) this.stmtAudit.run(...row);
    });
    this.readAudit.length = 0;
  }

  records() {
    this.flushReads();
    return this.db.prepare('SELECT * FROM audit ORDER BY ts DESC LIMIT 150').all();
  }

  uncertain(hash) {
    return !!this.stmtUncertain.get(hash);
  }

  receipt(key) {
    return this.stmtReceipt.get(key);
  }

  mark(key, h, status) {
    this.stmtMark.run(key, h, status, Date.now());
  }

  completeAction(key, hash, scope, op, status) {
    this.transaction(() => {
      this.mark(key, hash, status);
      this.audit(scope, op, status, hash);
    });
  }

  prune() {
    const t = Date.now() - this.prefs.retainDays * 86400000;
    this.db.prepare('DELETE FROM audit WHERE ts<?').run(t);
    this.db.prepare("DELETE FROM pages WHERE kind='history' AND ts<?").run(t);
    this.db.prepare("DELETE FROM receipts WHERE ts<? AND status!='OUTCOME_UNKNOWN' AND status!='PENDING'").run(t);
  }

  close() {
    this.flushReads();
    this.db.close();
  }
}

// Portable, user-requested data only. No identity material, page content or credentials.
const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function seal(payload, password) {
  check(typeof password === 'string' && password.length >= 12, 'WEAK_PASSPHRASE');
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = scryptSync(password, salt, 32, SCRYPT_PARAMS);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return ['OE2', salt, nonce, cipher.getAuthTag(), data]
    .map((x) => (typeof x === 'string' ? x : x.toString('base64')))
    .join('.');
}

function unseal(envelope, password) {
  try {
    check(typeof envelope === 'string' && envelope.length < 6000000, 'BAD_BACKUP');
    const [v, ...fields] = envelope.split('.');
    check((v === 'OE1' || v === 'OE2') && fields.length === 4, 'BAD_BACKUP');
    const [salt, nonce, tag, raw] = fields.map((x) => Buffer.from(x, 'base64'));
    check(salt.length === 16 && nonce.length === 12 && tag.length === 16, 'BAD_BACKUP');
    const key = v === 'OE2' ? scryptSync(password, salt, 32, SCRYPT_PARAMS) : scryptSync(password, salt, 32);
    const cipher = createDecipheriv('aes-256-gcm', key, nonce);
    cipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([cipher.update(raw), cipher.final()]).toString('utf8'));
  } catch {
    throw fault('BAD_BACKUP');
  }
}

module.exports = { Store, defaults, settings, seal, unseal, SCHEMA_VERSION };
