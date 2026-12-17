'use strict';

// Content-address the native application, compliance notices, fixtures, and
// integration sources. Never include developer home paths, checkout metadata, or QA state.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root } = require('./runtime.cjs');
const { fileHash } = require('../packages/storage/releases.cjs');
const { check } = require('../packages/policy/index.cjs');

const ROOT_FILES = [
  'LICENSE',
  'NOTICE',
  'THIRD-PARTY-NOTICES.md',
  'SECURITY.md',
  'package-lock.json',
  'package.json',
  'OpenEgo.cmd',
  'OpenEgo-Demo.cmd',
  'open-ego.cmd',
  'README.md',
];

const TOOL_FILES = [
  'launch',
  'runtime',
  'doctor',
  'build-native',
  'check-boundaries',
  'inputs',
  'skills',
  'host-readonly',
  'host-browser',
].map((name) => `tools/${name}.cjs`);

const SOURCE_DIRS = [
  'apps/cli',
  'apps/panel',
  'assets/brand',
  'engines/camoucat',
  'engines/shared',
  'packages',
  'fixtures',
  'licenses',
  'skills',
];

function inputs() {
  const list = [...ROOT_FILES, ...TOOL_FILES].filter((f) => fs.existsSync(path.join(root, f)));
  for (const dir of SOURCE_DIRS) {
    const src = path.join(root, dir);
    if (!fs.existsSync(src)) continue;
    check(!fs.lstatSync(src).isSymbolicLink(), 'LINK_DENIED');
    for (const name of fs.readdirSync(src, { recursive: true })) {
      const f = path.join(src, name);
      const st = fs.lstatSync(f);
      check(!st.isSymbolicLink(), 'LINK_DENIED');
      if (st.isFile()) list.push(path.relative(root, f).replaceAll('\\', '/'));
    }
  }
  const unique = [...new Set(list)].sort();
  const digest = crypto.createHash('sha256');
  const realRoot = fs.realpathSync(root) + path.sep;
  for (const f of unique) {
    const filename = path.join(root, f);
    check(fs.realpathSync(filename).startsWith(realRoot), 'UNSAFE_PATH');
    digest.update(f + '\t' + fileHash(filename) + '\n');
  }
  return { count: unique.length, sha256: digest.digest('hex'), files: unique };
}

const file = path.join(root, 'out', 'camoucat-manifest.json');

function record() {
  const info = inputs();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(info, null, 2));
}

function verify() {
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const current = inputs();
  check(manifest.sha256 === current.sha256 && manifest.count === current.count, 'SOURCE_CHANGED_REBUILD_REQUIRED');
  return { manifest: fileHash(file), inputs: current };
}

module.exports = { inputs, verify, record };
if (require.main === module) record();
