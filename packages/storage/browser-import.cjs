'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { check, fault, shortText, web } = require('../policy/index.cjs');

const MAX_BOOKMARK_FILE_BYTES = 16 * 1024 * 1024;
const MAX_BOOKMARKS = 2000;

function browserRoots(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return {
      chrome: { kind: 'chromium', root: path.join(local, 'Google', 'Chrome', 'User Data') },
      edge: { kind: 'chromium', root: path.join(local, 'Microsoft', 'Edge', 'User Data') },
      brave: { kind: 'chromium', root: path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data') },
      vivaldi: { kind: 'chromium', root: path.join(local, 'Vivaldi', 'User Data') },
      opera: { kind: 'chromium', root: path.join(roaming, 'Opera Software', 'Opera Stable') },
      arc: {
        kind: 'chromium',
        root: path.join(
          local,
          'Packages',
          'TheBrowserCompany.Arc_ttt1ap7aakyb4',
          'LocalCache',
          'Local',
          'Arc',
          'User Data'
        ),
      },
      firefox: { kind: 'gecko', root: path.join(roaming, 'Mozilla', 'Firefox') },
      zen: { kind: 'gecko', root: path.join(roaming, 'zen') },
    };
  }
  if (platform === 'darwin') {
    const support = path.join(home, 'Library', 'Application Support');
    return {
      chrome: { kind: 'chromium', root: path.join(support, 'Google', 'Chrome') },
      edge: { kind: 'chromium', root: path.join(support, 'Microsoft Edge') },
      brave: { kind: 'chromium', root: path.join(support, 'BraveSoftware', 'Brave-Browser') },
      vivaldi: { kind: 'chromium', root: path.join(support, 'Vivaldi') },
      opera: { kind: 'chromium', root: path.join(support, 'com.operasoftware.Opera') },
      arc: { kind: 'chromium', root: path.join(support, 'Arc', 'User Data') },
      firefox: { kind: 'gecko', root: path.join(support, 'Firefox') },
      zen: { kind: 'gecko', root: path.join(support, 'zen') },
    };
  }
  const config = env.XDG_CONFIG_HOME || path.join(home, '.config');
  return {
    chrome: { kind: 'chromium', root: path.join(config, 'google-chrome') },
    edge: { kind: 'chromium', root: path.join(config, 'microsoft-edge') },
    brave: { kind: 'chromium', root: path.join(config, 'BraveSoftware', 'Brave-Browser') },
    vivaldi: { kind: 'chromium', root: path.join(config, 'vivaldi') },
    opera: { kind: 'chromium', root: path.join(config, 'opera') },
    firefox: { kind: 'gecko', root: path.join(home, '.mozilla', 'firefox') },
    zen: { kind: 'gecko', root: path.join(home, '.zen') },
  };
}

function readSafeFile(filePath, maxBytes = MAX_BOOKMARK_FILE_BYTES) {
  const lst = fs.lstatSync(filePath);
  check(lst.isFile() && !lst.isSymbolicLink() && lst.size <= maxBytes, 'FILE_DENIED');
  return fs.readFileSync(filePath, 'utf8');
}

function parseChromiumProfiles(root) {
  if (!fs.existsSync(root)) return [];
  const profiles = [];
  let infoCache = {};
  const localState = path.join(root, 'Local State');
  if (fs.existsSync(localState)) {
    try {
      const parsed = JSON.parse(readSafeFile(localState, 4 * 1024 * 1024));
      if (parsed?.profile?.info_cache && typeof parsed.profile.info_cache === 'object') {
        infoCache = parsed.profile.info_cache;
      }
    } catch {}
  }

  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const dirName = ent.name;
    const isProfile = dirName === 'Default' || /^Profile \d+$/.test(dirName) || Object.hasOwn(infoCache, dirName);
    if (!isProfile) continue;
    const bookmarksPath = path.join(root, dirName, 'Bookmarks');
    const hasBookmarks = fs.existsSync(bookmarksPath);
    const displayName = shortText(infoCache[dirName]?.name || dirName, 64);
    profiles.push({
      dir: dirName,
      name: displayName,
      hasBookmarks,
      credentialsSkipped: true,
    });
  }

  // Some Opera installs store Bookmarks directly under root
  if (!profiles.length && fs.existsSync(path.join(root, 'Bookmarks'))) {
    profiles.push({ dir: '.', name: 'Default', hasBookmarks: true, credentialsSkipped: true });
  }

  return profiles.sort((a, b) => a.dir.localeCompare(b.dir));
}

function parseGeckoProfiles(root) {
  if (!fs.existsSync(root)) return [];
  const iniPath = path.join(root, 'profiles.ini');
  if (!fs.existsSync(iniPath)) return [];
  let content = '';
  try {
    content = readSafeFile(iniPath, 256 * 1024);
  } catch {
    return [];
  }
  const sections = [];
  let current = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (/^\[Profile\d+\]$/i.test(line)) {
      current = {};
      sections.push(current);
      continue;
    }
    if (line.startsWith('[')) {
      current = null;
      continue;
    }
    if (!current) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    current[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  const profiles = [];
  for (const sec of sections) {
    if (!sec.Path) continue;
    const rel = sec.Path.replace(/\\/g, '/');
    if (rel.includes('..') || path.isAbsolute(rel)) continue;
    const full = sec.IsRelative === '0' ? sec.Path : path.join(root, rel);
    const hasPlaces = fs.existsSync(path.join(full, 'places.sqlite'));
    profiles.push({
      dir: rel,
      name: shortText(sec.Name || path.basename(rel), 64),
      hasBookmarks: hasPlaces,
      bookmarkFormat: hasPlaces ? 'gecko-places' : 'none',
      credentialsSkipped: true,
    });
  }
  return profiles;
}

function listImportableBrowsers(options = {}) {
  const roots = browserRoots(options.env, options.platform, options.home);
  const results = [];
  for (const [browser, info] of Object.entries(roots)) {
    const profiles = info.kind === 'chromium' ? parseChromiumProfiles(info.root) : parseGeckoProfiles(info.root);
    if (profiles.length) {
      results.push({ browser, kind: info.kind, profiles });
    }
  }
  return results;
}

function flattenChromiumBookmarks(node, folderPath, out, stripQuery) {
  if (!node || typeof node !== 'object' || out.length >= MAX_BOOKMARKS) return;
  if (node.type === 'url' && typeof node.url === 'string') {
    try {
      const parsed = web(node.url);
      const safeUrl = stripQuery ? parsed.origin + parsed.pathname : parsed.href;
      out.push({
        title: shortText(node.name || parsed.hostname, 120),
        url: safeUrl,
        folder: folderPath.join(' / ').slice(0, 120),
      });
    } catch {
      // Skip non-http(s), credential-bearing, or malformed URLs
    }
    return;
  }
  if (Array.isArray(node.children)) {
    const nextFolder = node.name && node.type === 'folder' ? [...folderPath, shortText(node.name, 48)] : folderPath;
    for (const child of node.children) {
      flattenChromiumBookmarks(child, nextFolder, out, stripQuery);
      if (out.length >= MAX_BOOKMARKS) break;
    }
  }
}

function importGeckoBookmarks(spec, profile, stripQuery) {
  const safeRel = String(profile || '').replace(/\\/g, '/');
  check(safeRel && !safeRel.includes('..') && !path.isAbsolute(safeRel), 'BAD_PROFILE');
  const profiles = parseGeckoProfiles(spec.root);
  const chosen =
    profile === 'Default' && profiles.length
      ? profiles[0]
      : profiles.find((p) => p.dir === safeRel || p.name === profile);
  const relDir = chosen ? chosen.dir : safeRel;
  const sourceDir = path.join(spec.root, relDir);
  const sourceDb = path.join(sourceDir, 'places.sqlite');
  if (!fs.existsSync(sourceDb)) throw fault('BOOKMARKS_NOT_FOUND');
  const lst = fs.lstatSync(sourceDb);
  check(lst.isFile() && !lst.isSymbolicLink() && lst.size <= 128 * 1024 * 1024, 'FILE_DENIED');

  // Copy DB + WAL/SHM to a temp dir so running browsers are never locked or touched.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-ego-places-'));
  let db;
  try {
    const tmpDb = path.join(tmpDir, 'places.sqlite');
    fs.copyFileSync(sourceDb, tmpDb);
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(sourceDb + ext)) fs.copyFileSync(sourceDb + ext, tmpDb + ext);
    }
    db = new DatabaseSync(tmpDb, { readOnly: true });
    const rows = db
      .prepare(
        "SELECT b.title AS title, p.url AS url, COALESCE(parent.title, '') AS folder " +
          'FROM moz_bookmarks b ' +
          'JOIN moz_places p ON b.fk = p.id ' +
          'LEFT JOIN moz_bookmarks parent ON b.parent = parent.id ' +
          'WHERE b.type = 1 ' +
          'LIMIT ?'
      )
      .all(MAX_BOOKMARKS);
    const bookmarks = [];
    for (const row of rows) {
      if (typeof row?.url !== 'string') continue;
      try {
        const parsed = web(row.url);
        bookmarks.push({
          title: shortText(row.title || parsed.hostname, 120),
          url: stripQuery ? parsed.origin + parsed.pathname : parsed.href,
          folder: shortText(row.folder || '', 120),
        });
      } catch {}
    }
    return { bookmarks, resolvedProfile: relDir };
  } catch (err) {
    if (err?.code === 'FILE_DENIED') throw err;
    throw fault('BAD_BOOKMARKS_FILE');
  } finally {
    try {
      db?.close();
    } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function countImportedBookmarks(outputDir) {
  const dir = path.join(path.resolve(outputDir), 'imported-bookmarks');
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const parsed = JSON.parse(readSafeFile(path.join(dir, name), 4 * 1024 * 1024));
      if (Number.isInteger(parsed?.count) && parsed.count > 0) total += parsed.count;
    }
  } catch {}
  return total;
}

/**
 * Read-only, zero-credential bookmark importer.
 * Never reads cookies, passwords, autofill, payment cards, or local session databases.
 */
function importBookmarks({
  browser,
  profile = 'Default',
  dataPath,
  outputDir,
  stripQuery = true,
  env,
  platform,
  home,
}) {
  check(typeof browser === 'string' && /^[a-z]+$/.test(browser), 'BAD_ARGUMENT');
  const roots = browserRoots(env, platform, home);
  const spec = dataPath ? { kind: 'chromium', root: path.resolve(dataPath) } : roots[browser];
  check(spec, 'UNKNOWN_BROWSER');

  let bookmarks = [];
  let resolvedProfile = profile;

  if (spec.kind === 'gecko') {
    const imported = importGeckoBookmarks(spec, profile, stripQuery);
    bookmarks = imported.bookmarks;
    resolvedProfile = imported.resolvedProfile;
  } else {
    check(
      typeof profile === 'string' && (profile === '.' || profile === 'Default' || /^Profile \d+$/.test(profile)),
      'BAD_PROFILE'
    );
    const bookmarksFile =
      profile === '.' ? path.join(spec.root, 'Bookmarks') : path.join(spec.root, profile, 'Bookmarks');
    if (!fs.existsSync(bookmarksFile)) throw fault('BOOKMARKS_NOT_FOUND');

    let parsed;
    try {
      parsed = JSON.parse(readSafeFile(bookmarksFile));
    } catch (err) {
      if (err?.code === 'FILE_DENIED') throw err;
      throw fault('BAD_BOOKMARKS_FILE');
    }

    if (parsed?.roots && typeof parsed.roots === 'object') {
      for (const [rootName, rootNode] of Object.entries(parsed.roots)) {
        if (rootNode && typeof rootNode === 'object') {
          flattenChromiumBookmarks(rootNode, [shortText(rootName, 32)], bookmarks, stripQuery);
        }
      }
    }
  }

  const payload = {
    schemaVersion: 1,
    sourceBrowser: browser,
    sourceProfile: resolvedProfile,
    importedAt: new Date().toISOString(),
    credentialsSkipped: true,
    count: bookmarks.length,
    bookmarks,
  };

  let savedTo = null;
  if (outputDir) {
    const dir = path.join(path.resolve(outputDir), 'imported-bookmarks');
    fs.mkdirSync(dir, { recursive: true });
    const safeProf = resolvedProfile === '.' ? 'default' : resolvedProfile.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    savedTo = path.join(dir, `${browser}-${safeProf}.json`);
    fs.writeFileSync(savedTo, JSON.stringify(payload, null, 2), 'utf8');
  }

  return { ...payload, savedTo };
}

module.exports = { browserRoots, listImportableBrowsers, importBookmarks, countImportedBookmarks };
