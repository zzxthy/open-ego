'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { fileHash } = require('../../packages/storage/releases.cjs');
const { check } = require('../../packages/policy/index.cjs');
const { brandBrowser, branded: brandedOmniJaHash } = require('./branding.cjs');
const lock = require('./runtime-lock.json');

const version = lock.camoucat.version;
const driverVersion = lock.playwrightCore.version;
const install = path.resolve(__dirname, '../../runtime');
const devParent = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'OpenEgoDev');
const legacyDevBase = path.join(devParent, 'camoucat-' + version);
const isolatedDevBase = path.join(devParent, 'open-ego-camoucat-' + version);

function selectDevBase() {
  if (process.env.OPEN_EGO_RUNTIME_DIR && process.env.OPEN_EGO_RUNTIME_DIR.trim()) {
    return path.resolve(process.env.OPEN_EGO_RUNTIME_DIR.trim());
  }
  if (fs.existsSync(isolatedDevBase)) return isolatedDevBase;
  const legacyOmni = path.join(legacyDevBase, 'browser', 'omni.ja');
  if (fs.existsSync(legacyOmni)) {
    const legacyHash = fileHash(legacyOmni);
    if (legacyHash !== lock.camoucat.branding.originalOmniJaSha256 && legacyHash !== brandedOmniJaHash) {
      // Another product/branch (e.g. LWAI) customized legacyDevBase; keep Open Ego isolated.
      return isolatedDevBase;
    }
  }
  return legacyDevBase;
}

const devBase = selectDevBase();
const dir = fs.existsSync(install) ? install : devBase;
const exe = path.join(dir, 'camoucat.exe');
const driver = path.join(dir, 'package');
const manifestPath = path.join(__dirname, 'platform', 'win32', 'app.manifest');
const csprojPath = path.join(__dirname, 'platform', 'win32', 'OpenEgoHelper.csproj');
const iconPath = path.resolve(__dirname, '../../assets/brand/open-ego.ico');

const assets = [
  {
    name: lock.camoucat.archiveName,
    url: lock.camoucat.url,
    hash: lock.camoucat.sha256,
    algo: 'sha256',
  },
  {
    name: lock.playwrightCore.archiveName,
    url: lock.playwrightCore.url,
    hash: lock.playwrightCore.sha512Base64,
    algo: 'sha512',
  },
];

const sources = ['Shield.cs', 'Tray.cs', 'Preview.cs'].map((name) => path.join(__dirname, name));

function sys32Tool(name) {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const full = path.join(sysRoot, 'System32', name);
  check(fs.existsSync(full), 'SYSTEM_TOOL_MISSING');
  return full;
}

function shieldPath() {
  const inputs = [...sources, manifestPath, iconPath].filter((f) => fs.existsSync(f));
  const hash = crypto.createHash('sha256').update(inputs.map(fileHash).join('')).digest('hex');
  return path.join(dir, 'shield-' + hash.slice(0, 16) + '.exe');
}

const run = (cmd, args) => execFileSync(cmd, args, { windowsHide: true, stdio: 'inherit' });

function streamDigest(file, algo, encoding) {
  const hash = crypto.createHash(algo);
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(65536);
  try {
    let bytes = 0;
    while ((bytes = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytes === buf.length ? buf : buf.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest(encoding);
}

function verifyArchive(file, hash, algo = hash.length === 64 ? 'sha256' : 'sha512') {
  const encoding = algo === 'sha256' ? 'hex' : 'base64';
  const actual = streamDigest(file, algo, encoding);
  check(hash === actual, 'ARCHIVE_INTEGRITY_FAILED');
}

function inspectArchiveEntries(tarExe, archive) {
  const listing = execFileSync(tarExe, ['-tf', archive], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  for (const raw of listing.split(/\r?\n/)) {
    const entry = raw.trim();
    if (!entry) continue;
    check(
      !entry.startsWith('/') &&
        !entry.startsWith('\\') &&
        !/^[a-zA-Z]:/.test(entry) &&
        !entry.split(/[\\/]/).includes('..'),
      'ARCHIVE_UNSAFE_PATH'
    );
  }
}

function safeExtract(archive, target) {
  check(!fs.lstatSync(target).isSymbolicLink(), 'LINK_DENIED');
  const tarExe = sys32Tool('tar.exe');
  inspectArchiveEntries(tarExe, archive);
  run(tarExe, ['-xf', archive, '-C', target]);
}

function resolveDownloadUrl(asset) {
  if (process.env.OPEN_EGO_MIRROR) {
    const base = process.env.OPEN_EGO_MIRROR.replace(/\/+$/, '');
    return `${base}/${asset.name}`;
  }
  return asset.url;
}

function ready() {
  check(process.platform === 'win32' && process.arch === 'x64', 'WINDOWS_X64_REQUIRED');
  check(fs.existsSync(exe) && fileHash(exe) === lock.camoucat.binaries['camoucat.exe'], 'CAMOUCAT_BOOTSTRAP_REQUIRED');
  const xul = path.join(dir, 'xul.dll');
  check(fs.existsSync(xul) && fileHash(xul) === lock.camoucat.binaries['xul.dll'], 'ENGINE_INTEGRITY_FAILED');
  const omni = path.join(dir, 'browser', 'omni.ja');
  check(fs.existsSync(omni) && fileHash(omni) === brandedOmniJaHash, 'BRANDING_INTEGRITY_FAILED');
  const driverPkg = path.join(driver, 'package.json');
  const driverIndex = path.join(driver, 'index.js');
  check(
    fs.existsSync(shieldPath()) &&
      fs.existsSync(driverPkg) &&
      fs.existsSync(driverIndex) &&
      JSON.parse(fs.readFileSync(driverPkg, 'utf8')).version === driverVersion,
    'CAMOUCAT_BOOTSTRAP_REQUIRED'
  );
  return { engine: 'Camoucat', version, driver: driverVersion, platform: lock.platform };
}

function bootstrap() {
  check(dir !== install, 'PORTABLE_BUILD_IMMUTABLE');
  check(process.platform === 'win32' && process.arch === 'x64', 'WINDOWS_X64_REQUIRED');
  fs.mkdirSync(dir, { recursive: true });
  check(!fs.lstatSync(dir).isSymbolicLink(), 'LINK_DENIED');
  const curlExe = sys32Tool('curl.exe');
  const offlineDir = process.env.OPEN_EGO_ASSET_DIR ? path.resolve(process.env.OPEN_EGO_ASSET_DIR) : '';
  const fallbackAssetDirs = [offlineDir, legacyDevBase !== dir ? legacyDevBase : ''].filter(Boolean);

  for (const asset of assets) {
    const archive = path.join(dir, asset.name);
    if (!fs.existsSync(archive)) {
      const localCached = fallbackAssetDirs
        .map((base) => path.join(base, asset.name))
        .find((candidate) => fs.existsSync(candidate));
      if (localCached) {
        verifyArchive(localCached, asset.hash, asset.algo);
        fs.copyFileSync(localCached, archive);
      } else {
        const part = `${archive}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.part`;
        try {
          run(curlExe, [
            '-q',
            '--fail',
            '--location',
            '--proto',
            '=https',
            '--proto-redir',
            '=https',
            '--tlsv1.2',
            '--connect-timeout',
            '30',
            '--max-time',
            '600',
            '--retry',
            '2',
            '-o',
            part,
            resolveDownloadUrl(asset),
          ]);
          verifyArchive(part, asset.hash, asset.algo);
          fs.renameSync(part, archive);
        } catch (err) {
          try {
            if (fs.existsSync(part)) fs.unlinkSync(part);
          } catch {}
          throw err;
        }
      }
    } else {
      verifyArchive(archive, asset.hash, asset.algo);
    }
    safeExtract(archive, dir);
  }
  check(fileHash(path.join(dir, 'xul.dll')) === lock.camoucat.binaries['xul.dll'], 'ENGINE_INTEGRITY_FAILED');
  compile();
  return ready();
}

function pruneOldShields(keepFile) {
  const keepName = path.basename(keepFile);
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (/^shield-[0-9a-f]{16}\.exe$/.test(name) && name !== keepName) {
      try {
        fs.unlinkSync(path.join(dir, name));
      } catch {}
    }
  }
}

function tryDotnetBuild(outExe) {
  try {
    const sdks = execFileSync('dotnet', ['--list-sdks'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim();
    if (!sdks) return false;
    const outDir = path.join(dir, '.helper-build');
    fs.mkdirSync(outDir, { recursive: true });
    run('dotnet', ['build', csprojPath, '-c', 'Release', '-o', outDir, '--nologo']);
    const built = path.join(outDir, 'open-ego-helper.exe');
    if (fs.existsSync(built)) {
      fs.copyFileSync(built, outExe);
      fs.rmSync(outDir, { recursive: true, force: true });
      return true;
    }
  } catch {}
  return false;
}

function compile() {
  if (dir !== install) brandBrowser(dir);
  const outExe = shieldPath();
  if (!fs.existsSync(outExe)) {
    const builtWithSdk = tryDotnetBuild(outExe);
    if (!builtWithSdk) {
      const sysRoot = process.env.SystemRoot || 'C:\\Windows';
      const csc = path.join(sysRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
      check(fs.existsSync(csc), 'CSC_COMPILER_MISSING');
      const args = [
        '/nologo',
        '/target:winexe',
        '/optimize+',
        '/codepage:65001',
        '/r:System.Windows.Forms.dll',
        '/r:System.Drawing.dll',
      ];
      if (fs.existsSync(manifestPath)) args.push('/win32manifest:' + manifestPath);
      if (fs.existsSync(iconPath)) args.push('/win32icon:' + iconPath);
      args.push('/out:' + outExe, ...sources);
      run(csc, args);
    }
    pruneOldShields(outExe);
  }
}

function unpack(target) {
  check(!fs.lstatSync(target).isSymbolicLink(), 'LINK_DENIED');
  for (const asset of assets) {
    const file = path.join(dir, asset.name);
    verifyArchive(file, asset.hash, asset.algo);
    safeExtract(file, target);
  }
  brandBrowser(target);
  fs.copyFileSync(shieldPath(), path.join(target, path.basename(shieldPath())));
}

module.exports = {
  exe,
  driver,
  version,
  driverVersion,
  dir,
  legacyDevBase,
  isolatedDevBase,
  selectDevBase,
  lock,
  ready,
  bootstrap,
  compile,
  shieldPath,
  unpack,
  inspectArchiveEntries,
};

if (require.main === module) {
  console.log(process.argv.includes('--install') ? bootstrap() : ready());
}
