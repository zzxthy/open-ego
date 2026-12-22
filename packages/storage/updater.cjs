'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { check, fault } = require('../policy/index.cjs');
const { verifyFolder, verifySigned, switchVersion } = require('./releases.cjs');

const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+(?:-[a-f0-9]{8,12})?$/;

function releasesRoot(dataDir) {
  return path.join(path.resolve(dataDir), 'releases');
}

function readSelection(root) {
  const file = path.join(path.resolve(root), 'current.json');
  if (!fs.existsSync(file)) return { current: null, previous: null };
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    current: typeof parsed.current === 'string' ? parsed.current : null,
    previous: typeof parsed.previous === 'string' ? parsed.previous : null,
  };
}

function listReleases(root) {
  const resolved = path.resolve(root);
  if (!fs.existsSync(resolved)) return [];
  const entries = fs.readdirSync(resolved, { withFileTypes: true });
  const items = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || !RELEASE_VERSION_RE.test(ent.name)) continue;
    const dir = path.join(resolved, ent.name);
    const manifestPath = path.join(dir, 'manifest.json');
    const hasManifest = fs.existsSync(manifestPath);
    let fileCount = 0;
    if (hasManifest) {
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        fileCount = parsed?.files ? Object.keys(parsed.files).length : 0;
      } catch {}
    }
    items.push({ version: ent.name, hasManifest, fileCount });
  }
  return items.sort((a, b) => a.version.localeCompare(b.version));
}

function upgradeStatus(root) {
  const selection = readSelection(root);
  return {
    root: path.resolve(root),
    current: selection.current,
    previous: selection.previous,
    releases: listReleases(root),
  };
}

function verifyReleaseDir(targetDir, options = {}) {
  const manifestPath = path.join(targetDir, 'manifest.json');
  check(fs.existsSync(manifestPath) && !fs.lstatSync(manifestPath).isSymbolicLink(), 'MANIFEST_REQUIRED');
  const rawManifest = fs.readFileSync(manifestPath, 'utf8');
  const payloadDir = fs.existsSync(path.join(targetDir, 'app')) ? path.join(targetDir, 'app') : targetDir;
  if (options.signatureFile || options.publicKeyFile) {
    check(options.signatureFile && options.publicKeyFile, 'SIGNATURE_REQUIRED');
    const sig = fs.readFileSync(path.resolve(options.signatureFile), 'utf8').trim();
    const pub = crypto.createPublicKey(fs.readFileSync(path.resolve(options.publicKeyFile), 'utf8'));
    return verifySigned(payloadDir, rawManifest, sig, pub);
  }
  check(!options.requireSignature, 'SIGNATURE_REQUIRED');
  const parsed = JSON.parse(rawManifest);
  return verifyFolder(payloadDir, parsed);
}

function applyRelease(root, version, options = {}) {
  check(typeof version === 'string' && RELEASE_VERSION_RE.test(version), 'BAD_RELEASE_VERSION');
  const resolved = path.resolve(root);
  return switchVersion(resolved, version, (targetDir) => verifyReleaseDir(targetDir, options));
}

function rollbackRelease(root, options = {}) {
  const selection = readSelection(root);
  check(selection.previous && RELEASE_VERSION_RE.test(selection.previous), 'NO_PREVIOUS_RELEASE');
  const targetDir = path.join(path.resolve(root), selection.previous);
  if (!fs.existsSync(targetDir)) throw fault('PREVIOUS_RELEASE_MISSING');
  return applyRelease(root, selection.previous, options);
}

module.exports = {
  releasesRoot,
  readSelection,
  listReleases,
  upgradeStatus,
  verifyReleaseDir,
  applyRelease,
  rollbackRelease,
};
