'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { crc32 } = require('node:zlib');
const { check } = require('../../packages/policy/index.cjs');
const lock = require('./runtime-lock.json');

// The pinned Windows build stores these three UI dictionaries uncompressed
// in an optimized ZIP (central directory first). Equal byte lengths keep all
// offsets intact. Leave executable code, profile identities and notices alone.
const original = lock.camoucat.branding.originalOmniJaSha256;
const branded = lock.camoucat.branding.brandedOmniJaSha256;
const iconSource = path.resolve(__dirname, '../../assets/brand/open-ego.ico');
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

function brandWindowIcons(folder) {
  if (!fs.existsSync(iconSource)) return;
  const iconDir = path.join(folder, 'browser', 'chrome', 'icons', 'default');
  fs.mkdirSync(iconDir, { recursive: true });
  for (const name of ['main-window.ico', 'default.ico']) {
    fs.copyFileSync(iconSource, path.join(iconDir, name));
  }
}

function brandBrowser(folder) {
  brandWindowIcons(folder);
  const file = path.join(folder, 'browser', 'omni.ja');
  const bytes = fs.readFileSync(file);
  const digest = hash(bytes);
  if (digest === branded) return;
  check(digest === original, 'UNKNOWN_BROWSER_RESOURCES');
  for (const name of [
    'chrome/en-US/locale/branding/brand.properties',
    'localization/en-US/branding/brand.ftl',
    'chrome/en-US/locale/branding/brand.dtd',
  ]) {
    const central = bytes.indexOf(name) - 46;
    const local = bytes.readUInt32LE(central + 42);
    const start = local + 30 + name.length;
    const data = bytes.subarray(start, start + bytes.readUInt32LE(central + 24));
    const text = Buffer.from(data.toString('utf8').replaceAll('Camoucat', 'Open Ego'));
    check(text.length === data.length, 'INVALID_BRAND_LENGTH');
    text.copy(data);
    const crc = crc32(data);
    bytes.writeUInt32LE(crc, central + 16);
    bytes.writeUInt32LE(crc, local + 14);
  }
  check(hash(bytes) === branded, 'BRANDING_INTEGRITY_FAILED');
  const staging = file + '.' + crypto.randomUUID() + '.tmp';
  fs.writeFileSync(staging, bytes, { flag: 'wx' });
  try {
    fs.renameSync(staging, file);
  } catch (e) {
    try {
      fs.unlinkSync(staging);
    } catch {}
    throw e;
  }
}

module.exports = { brandBrowser, brandWindowIcons, original, branded };
