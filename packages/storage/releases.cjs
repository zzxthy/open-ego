'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { check } = require('../policy/index.cjs');
function fileHash(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(131072);
  const hash = crypto.createHash('sha256');
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null))) hash.update(buf.subarray(0, n));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}
function inventory(folder) {
  const out = {};
  for (const r of fs.readdirSync(folder, { recursive: true }).sort()) {
    const file = path.join(folder, r);
    const st = fs.lstatSync(file);
    check(!st.isSymbolicLink(), 'LINK_DENIED');
    if (st.isFile()) out[r.replaceAll('\\', '/')] = fileHash(file);
  }
  return out;
}
function verifyFolder(folder, manifest) {
  check(manifest && manifest.files && Object.keys(manifest.files).length > 0, 'MANIFEST_REQUIRED');
  const actual = inventory(folder);
  const expected = manifest.files;
  check(Object.keys(actual).length === Object.keys(expected).length, 'ARTIFACT_COUNT_CHANGED');
  for (const [file, hash] of Object.entries(actual))
    check(Object.hasOwn(expected, file) && expected[file] === hash, 'ARTIFACT_CHANGED');
  return true;
}
function verifySigned(folder, document, signature, publicKey) {
  check(
    publicKey && signature && crypto.verify(null, Buffer.from(document), publicKey, Buffer.from(signature, 'base64')),
    'SIGNATURE_REJECTED'
  );
  const manifest = JSON.parse(document);
  check(/^\d+\.\d+\.\d+$/.test(manifest.version), 'BAD_RELEASE_VERSION');
  return verifyFolder(folder, manifest);
}
// The selector points at immutable, separately staged releases. Never update
// a running tree, register services, or replace the user's default browser.
function switchVersion(directory, version, verify) {
  check(/^\d+\.\d+\.\d+(?:-[a-f0-9]{8,12})?$/.test(version), 'BAD_RELEASE_VERSION');
  const root = path.resolve(directory);
  const target = path.join(root, version);
  check(
    fs.existsSync(target) &&
      !fs.lstatSync(target).isSymbolicLink() &&
      fs.realpathSync(path.dirname(target)) === fs.realpathSync(root),
    'BAD_RELEASE_PATH'
  );
  const current = path.join(root, 'current.json');
  const prior = fs.existsSync(current) ? JSON.parse(fs.readFileSync(current, 'utf8')) : {};
  check(verify(target) === true, 'VERIFICATION_FAILED');
  const selected = { current: version, previous: prior.current === version ? prior.previous : prior.current || null };
  const next = path.join(root, 'next-' + crypto.randomUUID() + '.json');
  fs.writeFileSync(next, JSON.stringify(selected), { flag: 'wx' });
  fs.renameSync(next, current);
  return selected;
}
module.exports = { inventory, fileHash, verifyFolder, verifySigned, switchVersion };
