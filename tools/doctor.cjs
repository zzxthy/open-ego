'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { appDataDir } = require('./runtime.cjs');
const runtime = require('../engines/camoucat/runtime.cjs');
const { Store } = require('../packages/storage/index.cjs');

function checkBinary(file) {
  return Boolean(file && fs.existsSync(file));
}

function checkTarSupportsZip(tarExe) {
  if (!checkBinary(tarExe)) return false;
  try {
    const out = execFileSync(tarExe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    return /bsdtar/i.test(out);
  } catch {
    return false;
  }
}

function freeDiskMiB(targetPath) {
  try {
    const stat = fs.statfsSync(targetPath);
    return Math.floor((Number(stat.bavail) * Number(stat.bsize)) / (1024 * 1024));
  } catch {
    return null;
  }
}

function diagnose(options = {}) {
  const dataDir = options.dataDir || appDataDir();
  const checks = {};
  let engineInfo = null;
  let engineError = null;
  try {
    engineInfo = runtime.ready();
    checks.engine = { ok: true, ...engineInfo };
  } catch (e) {
    engineError = e.code || e.message;
    checks.engine = { ok: false, code: engineError };
  }

  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const sys32 = path.join(sysRoot, 'System32');
  const curlExe = path.join(sys32, 'curl.exe');
  const tarExe = path.join(sys32, 'tar.exe');
  const cscExe = path.join(sysRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

  checks.node = {
    ok: true,
    version: process.version,
    platform: process.platform,
    arch: process.arch,
  };

  if (process.platform === 'win32') {
    checks.toolchain = {
      curl: checkBinary(curlExe),
      tarBsdtar: checkTarSupportsZip(tarExe),
      csc: checkBinary(cscExe),
    };
  }

  const diskProbe = fs.existsSync(dataDir) ? dataDir : path.dirname(dataDir);
  const freeMiB = freeDiskMiB(diskProbe);
  checks.disk = {
    ok: freeMiB === null || freeMiB >= 512,
    freeMiB,
    dataDir,
  };

  const sqliteFile = path.join(dataDir, 'workspace.sqlite');
  if (fs.existsSync(sqliteFile)) {
    try {
      const store = new Store(dataDir);
      const ok = store.integrityCheck();
      const schemaVersion = store.schemaVersion();
      store.close();
      checks.database = { ok, schemaVersion };
    } catch (e) {
      checks.database = { ok: false, error: e.code || e.message };
    }
  } else {
    checks.database = { ok: true, initialized: false };
  }

  let orphanTasks = 0;
  let orphanGuests = 0;
  if (fs.existsSync(dataDir)) {
    for (const entry of fs.readdirSync(dataDir)) {
      if (entry !== 'task-profiles' && /^task-[\w-]+$/.test(entry)) orphanTasks++;
      if (/^guest-[\w-]+$/.test(entry)) orphanGuests++;
    }
  }
  checks.workspace = {
    ok: true,
    orphanTasks,
    orphanGuests,
  };

  const ok =
    checks.engine.ok &&
    checks.disk.ok &&
    checks.database.ok &&
    (process.platform !== 'win32' || (checks.toolchain.curl && checks.toolchain.tarBsdtar));

  return {
    ok,
    ...(engineInfo || { engine: 'unavailable', error: engineError }),
    checks,
  };
}

if (require.main === module) {
  const report = diagnose();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

module.exports = { diagnose, checkTarSupportsZip };
