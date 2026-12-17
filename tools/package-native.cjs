'use strict';

const path = require('node:path');
const fs = require('node:fs');
const _os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { dev, root } = require('./runtime.cjs');
const { inventory, verifyFolder, fileHash, switchVersion } = require('../packages/storage/releases.cjs');
const { check } = require('../packages/policy/index.cjs');
const runtime = require('../engines/camoucat/runtime.cjs');
const pkg = require('../package.json');

const source = require('./inputs.cjs').inputs();
const nodeHash = fileHash(process.execPath);
const buildKey = crypto
  .createHash('sha256')
  .update(`${source.sha256}\n${nodeHash}\n${runtime.version}\n${runtime.driverVersion}`)
  .digest('hex')
  .slice(0, 12);

const releases = path.join(dev, 'releases');
const releaseId = `Open-Ego-win-x64-${pkg.version}-${buildKey}`;
const target = path.join(releases, releaseId);
const app = path.join(target, 'Open Ego');
const manifest = path.join(target, 'manifest.json');
const sbomFile = path.join(target, 'sbom.cdx.json');
const zipFile = path.join(target, `${releaseId}.zip`);
const zipHashFile = `${zipFile}.sha256`;

function locateNodeLicense() {
  const candidates = [
    path.join(path.dirname(process.execPath), 'LICENSE'),
    path.join(path.dirname(fs.realpathSync(process.execPath)), 'LICENSE'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function buildSbom() {
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      component: {
        type: 'application',
        name: pkg.name,
        version: pkg.version,
        licenses: [{ license: { id: 'Apache-2.0' } }],
      },
    },
    components: [
      {
        type: 'application',
        name: 'camoucat',
        version: runtime.version,
        licenses: [{ license: { id: 'MPL-2.0' } }],
        hashes: [{ alg: 'SHA-256', content: runtime.lock.camoucat.sha256 }],
      },
      {
        type: 'library',
        name: 'uBlock-Origin',
        version: 'bundled-with-camoucat',
        licenses: [{ license: { id: 'GPL-3.0-only' } }],
      },
      {
        type: 'library',
        name: 'playwright-core',
        version: runtime.driverVersion,
        purl: `pkg:npm/playwright-core@${runtime.driverVersion}`,
        licenses: [{ license: { id: 'Apache-2.0' } }],
      },
      {
        type: 'application',
        name: 'nodejs',
        version: process.version.replace(/^v/, ''),
        licenses: [{ license: { id: 'MIT' } }],
        hashes: [{ alg: 'SHA-256', content: nodeHash }],
      },
    ],
  };
}

function compileGuiLauncher(folder) {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const csc = path.join(sysRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  check(fs.existsSync(csc), 'CSC_COMPILER_MISSING');
  const launcherSrc = path.join(root, 'engines', 'camoucat', 'platform', 'win32', 'Launcher.cs');
  const manifestFile = path.join(root, 'engines', 'camoucat', 'platform', 'win32', 'app.manifest');
  const iconFile = path.join(root, 'assets', 'brand', 'open-ego.ico');
  const outExe = path.join(folder, 'Open Ego.exe');
  const args = [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/codepage:65001',
    '/r:System.Windows.Forms.dll',
    '/out:' + outExe,
  ];
  if (fs.existsSync(manifestFile)) args.push('/win32manifest:' + manifestFile);
  if (fs.existsSync(iconFile)) args.push('/win32icon:' + iconFile);
  args.push(launcherSrc);
  execFileSync(csc, args, { windowsHide: true, stdio: 'inherit' });
  return outExe;
}

function findInnoSetupCompiler() {
  const candidates = [
    process.env.ISCC_PATH,
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
    'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function buildInnoInstaller(sourceAppDir, outputDir) {
  const iscc = findInnoSetupCompiler();
  check(Boolean(iscc), 'INNO_SETUP_MISSING');
  const issPath = path.join(root, 'packaging', 'installer.iss');
  check(fs.existsSync(issPath), 'INSTALLER_SCRIPT_MISSING');
  execFileSync(iscc, [`/DAppVersion=${pkg.version}`, `/DSourceDir=${sourceAppDir}`, `/O${outputDir}`, issPath], {
    windowsHide: true,
    stdio: 'inherit',
  });
  const setupExe = path.join(outputDir, `Open-Ego-Setup-${pkg.version}-x64.exe`);
  check(fs.existsSync(setupExe), 'INSTALLER_OUTPUT_MISSING');
  const hash = fileHash(setupExe);
  fs.writeFileSync(`${setupExe}.sha256`, `${hash}  ${path.basename(setupExe)}\n`);
  return { setupExe, sha256: hash };
}

function optionalAuthenticodeSign(folder) {
  const cert = process.env.OPEN_EGO_SIGN_CERT;
  const signtool = process.env.OPEN_EGO_SIGNTOOL || 'signtool.exe';
  if (!cert) return false;
  const targets = [
    path.join(folder, 'runtime', path.basename(runtime.shieldPath())),
    path.join(folder, 'Open Ego.exe'),
  ].filter((p) => fs.existsSync(p));
  for (const bin of targets) {
    const args = ['sign', '/fd', 'SHA256', '/f', cert];
    if (process.env.OPEN_EGO_SIGN_PASSWORD) args.push('/p', process.env.OPEN_EGO_SIGN_PASSWORD);
    args.push('/tr', process.env.OPEN_EGO_TIMESTAMP_URL || 'http://timestamp.digicert.com', '/td', 'SHA256', bin);
    execFileSync(signtool, args, { windowsHide: true, stdio: 'inherit' });
  }
  return true;
}

function smoke(folder) {
  const node = path.join(folder, 'node.exe');
  const opts = { cwd: folder, windowsHide: true, encoding: 'utf8' };

  // 1. Runtime integrity self-check
  execFileSync(node, ['engines/camoucat/runtime.cjs'], opts);

  // 2. MCP stdio protocol & full tool catalog smoke
  const input =
    [
      {
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'smoke' } },
      },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/list' },
    ]
      .map((msg) => JSON.stringify({ jsonrpc: '2.0', ...msg }))
      .join('\n') + '\n';
  const lines = execFileSync(node, ['tools/host-browser.cjs'], { ...opts, input })
    .trim()
    .split('\n');
  check(JSON.parse(lines[1]).result.tools.length === require('./host-browser.cjs').tools.length, 'MCP_INVALID');

  // 3. Real packaged host HTTP bootstrap + auth gate + healthz verification
  const hostScript = [
    "const fs=require('node:fs'),os=require('node:os'),path=require('node:path');",
    "const {createHost}=require('./engines/camoucat/host.cjs');",
    '(async()=>{',
    "  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oe-pkg-smoke-'));",
    '  const host=await createHost({folder:dir,guest:true});',
    '  try{',
    "    const hz=await fetch(host.origin+'/healthz'); if(hz.status!==200) throw Error('HEALTHZ_FAIL');",
    "    const unauth=await fetch(host.origin+'/command',{method:'POST',body:'{}'}); if(unauth.status!==403) throw Error('AUTH_GATE_FAIL');",
    "    const boot=await fetch(host.url,{redirect:'manual'}); if(boot.status!==302||!boot.headers.get('set-cookie')?.includes('HttpOnly')) throw Error('BOOTSTRAP_FAIL');",
    "    const replay=await fetch(host.url.replace(/bt_[^/]+/, 'bt_invalid'),{redirect:'manual'}); if(replay.status!==403) throw Error('TICKET_FAIL');",
    '  }finally{await host.close(); fs.rmSync(dir,{recursive:true,force:true});}',
    '})().catch(e=>{console.error(e);process.exit(1);});',
  ].join('');
  execFileSync(node, ['-e', hostScript], opts);
}

function createZipArchive(sourceDir, destinationZip) {
  const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tarExe, ['-a', '-cf', destinationZip, '-C', path.dirname(sourceDir), path.basename(sourceDir)], {
    windowsHide: true,
    stdio: 'inherit',
  });
  const hash = fileHash(destinationZip);
  fs.writeFileSync(zipHashFile, `${hash}  ${path.basename(destinationZip)}\n`);
  return hash;
}

if (process.argv.includes('--switch')) {
  const ver = process.argv[process.argv.indexOf('--switch') + 1] || releaseId;
  const switched = switchVersion(releases, ver, (dirPath) => {
    const m = JSON.parse(fs.readFileSync(path.join(dirPath, 'manifest.json'), 'utf8'));
    verifyFolder(path.join(dirPath, 'Open Ego'), m);
    return true;
  });
  console.log('Switched release:', switched);
  process.exit(0);
}

if (!process.argv.includes('--verify') && !fs.existsSync(target)) {
  runtime.compile();
  runtime.ready();
  fs.mkdirSync(releases, { recursive: true });
  const stage = fs.mkdtempSync(path.join(releases, '.native-'));
  const folder = path.join(stage, 'Open Ego');
  let moved = false;
  try {
    for (const name of source.files) {
      const dest = path.join(folder, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(root, name), dest, fs.constants.COPYFILE_EXCL);
    }
    fs.copyFileSync(process.execPath, path.join(folder, 'node.exe'));
    const nodeLicense = locateNodeLicense();
    if (nodeLicense) fs.copyFileSync(nodeLicense, path.join(folder, 'Node-LICENSE.txt'));
    else {
      fs.writeFileSync(
        path.join(folder, 'Node-LICENSE.txt'),
        'Node.js is licensed under the MIT License. See https://github.com/nodejs/node/blob/main/LICENSE\n'
      );
    }

    fs.mkdirSync(path.join(folder, 'runtime'));
    runtime.unpack(path.join(folder, 'runtime'));
    compileGuiLauncher(folder);

    // Verify all required third-party compliance texts exist in the portable package
    check(fs.existsSync(path.join(folder, 'LICENSE')), 'MISSING_APACHE_LICENSE');
    check(fs.existsSync(path.join(folder, 'NOTICE')), 'MISSING_NOTICE');
    check(fs.existsSync(path.join(folder, 'THIRD-PARTY-NOTICES.md')), 'MISSING_THIRD_PARTY_NOTICES');
    check(fs.existsSync(path.join(folder, 'licenses', 'MPL-2.0.txt')), 'MISSING_MPL_NOTICE');
    check(fs.existsSync(path.join(folder, 'licenses', 'GPL-3.0-NOTICE.md')), 'MISSING_GPL_NOTICE');
    check(fs.existsSync(path.join(folder, 'runtime', 'package', 'NOTICE')), 'MISSING_PLAYWRIGHT_NOTICE');
    check(fs.existsSync(path.join(folder, 'runtime', 'addons', 'UBO', 'LICENSE.txt')), 'MISSING_UBO_GPL_LICENSE');

    const signed = optionalAuthenticodeSign(folder);
    require(path.join(folder, 'tools', 'inputs.cjs')).record();
    smoke(folder);

    const files = inventory(folder);
    for (const name of source.files) {
      check(files[name] === fileHash(path.join(root, name)), 'SOURCE_CHANGED');
    }
    check(
      !Object.keys(files).some(
        (f) => f.startsWith('engines/desktop/') || f.startsWith('apps/desktop/') || f.endsWith('/electron.exe')
      ),
      'DUPLICATE_ENGINE'
    );
    fs.writeFileSync(
      path.join(stage, 'manifest.json'),
      JSON.stringify(
        {
          version: pkg.version,
          releaseId,
          source: source.sha256,
          nodeVersion: process.version,
          nodeSha256: nodeHash,
          authenticodeSigned: signed,
          files,
        },
        null,
        2
      )
    );
    fs.writeFileSync(path.join(stage, 'sbom.cdx.json'), JSON.stringify(buildSbom(), null, 2));
    fs.renameSync(stage, target);
    moved = true;
    createZipArchive(app, zipFile);
  } finally {
    if (!moved && fs.existsSync(stage)) {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
}

const meta = JSON.parse(fs.readFileSync(manifest, 'utf8'));
check(source.sha256 === meta.source, 'SOURCE_CHANGED');
verifyFolder(app, meta);
smoke(app);
let installer = null;
if (process.argv.includes('--installer')) {
  installer = buildInnoInstaller(app, target);
}
console.log(
  JSON.stringify(
    {
      verified: true,
      releaseId,
      files: Object.keys(meta.files).length,
      app,
      zip: fs.existsSync(zipFile) ? zipFile : null,
      installer: installer?.setupExe || null,
      installerSha256: installer?.sha256 || null,
      sbom: fs.existsSync(sbomFile) ? sbomFile : null,
    },
    null,
    2
  )
);
