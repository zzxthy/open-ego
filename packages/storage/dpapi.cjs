'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { check, fault } = require('../policy/index.cjs');

const ENVELOPE_PREFIX = 'oe-dpapi:v1:';

function protectWindows(plaintext) {
  const psScript = [
    'Add-Type -AssemblyName System.Security',
    '$in = [Console]::In.ReadToEnd()',
    '$bytes = [System.Text.Encoding]::UTF8.GetBytes($in)',
    '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([Convert]::ToBase64String($enc))',
  ].join('; ');
  const out = execFileSync(
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      input: plaintext,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    }
  );
  check(out && /^[A-Za-z0-9+/=]+$/.test(out.trim()), 'CREDENTIAL_PROTECT_FAILED');
  return ENVELOPE_PREFIX + out.trim();
}

function unprotectWindows(envelope) {
  const b64 = envelope.slice(ENVELOPE_PREFIX.length);
  check(/^[A-Za-z0-9+/=]+$/.test(b64), 'BAD_CREDENTIAL_FORMAT');
  const psScript = [
    'Add-Type -AssemblyName System.Security',
    '$in = [Console]::In.ReadToEnd().Trim()',
    '$raw = [Convert]::FromBase64String($in)',
    '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($dec))',
  ].join('; ');
  const out = execFileSync(
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      input: b64,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    }
  );
  return out;
}

function protectSecret(plaintext, options = {}) {
  const useDpapi =
    options.forceDpapi === true || (process.platform === 'win32' && process.env.OPEN_EGO_DISABLE_DPAPI !== '1');
  if (!useDpapi) return plaintext;
  return protectWindows(plaintext);
}

function unprotectSecret(stored) {
  if (typeof stored !== 'string') throw fault('BAD_CREDENTIAL_FORMAT');
  if (!stored.startsWith(ENVELOPE_PREFIX)) return stored;
  check(process.platform === 'win32', 'DPAPI_WINDOWS_REQUIRED');
  return unprotectWindows(stored);
}

function writeSecretJson(file, data, options = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  check(!fs.lstatSync(path.dirname(file)).isSymbolicLink(), 'LINK_DENIED');
  const raw = JSON.stringify(data);
  const payload = protectSecret(raw, options);
  const content = payload.startsWith(ENVELOPE_PREFIX) ? JSON.stringify({ format: 'dpapi-v1', payload }) : raw;
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw e;
  }
}

function readSecretJson(file) {
  check(fs.existsSync(file), 'NOT_PAIRED');
  check(!fs.lstatSync(file).isSymbolicLink(), 'LINK_DENIED');
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed && parsed.format === 'dpapi-v1' && typeof parsed.payload === 'string') {
    return JSON.parse(unprotectSecret(parsed.payload));
  }
  return parsed;
}

function restrictDirectoryAcl(dir) {
  if (process.platform !== 'win32' || !fs.existsSync(dir)) return false;
  try {
    const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
    if (!fs.existsSync(icacls)) return false;
    const user = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${process.env.USERNAME}` : process.env.USERNAME;
    if (!user) return false;
    execFileSync(icacls, [dir, '/inheritance:r', '/grant:r', `${user}:(OI)(CI)F`, 'SYSTEM:(OI)(CI)F'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  ENVELOPE_PREFIX,
  protectSecret,
  unprotectSecret,
  writeSecretJson,
  readSecretJson,
  restrictDirectoryAcl,
};
