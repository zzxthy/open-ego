'use strict';

// Static guard: browser and host dependencies belong only in engines/.
// Packages and apps must depend on narrow ports and never import engines directly.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const scoped = [
  'packages/engine-api',
  'packages/broker',
  'packages/sdk',
  'packages/policy',
  'packages/storage',
  'packages/observe',
  'apps/cli',
  'apps/panel',
];

const banned =
  /(?:\b(?:electron|camoucat|webContents|WebContents|WebContentsView|WebFrameMain|BrowserWindow|BrowserView|ipcRenderer|ipcMain|contextBridge|nativeImage|chromeDebugger|playwright|puppeteer|Session\.fromPartition)\b|(?:require|from|import)\s*(?:\(\s*)?['"][^'"]*\/engines\/)/i;

function stripComments(text) {
  let out = '';
  let i = 0;
  let inBlock = false;
  let inStr = '';
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (inBlock) {
      if (ch === '*' && next === '/') {
        inBlock = false;
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < text.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === inStr) inStr = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlock = true;
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function scan(text) {
  const cleaned = stripComments(text);
  const rawLines = text.split(/\r?\n/);
  return cleaned.split(/\r?\n/).flatMap((line, index) => {
    if (!banned.test(line)) return [];
    return [{ line: index + 1, excerpt: (rawLines[index] || line).trim().slice(0, 140) }];
  });
}

function checkBoundary() {
  const issues = [];
  const files = [];
  for (const part of scoped) {
    const directory = path.join(root, part);
    if (!fs.existsSync(directory)) continue;
    for (const r of fs.readdirSync(directory, { recursive: true })) {
      if (!/\.(?:cjs|mjs|ts|tsx|js)$/.test(r)) continue;
      const file = path.join(directory, r);
      const name = path.relative(root, file).replace(/\\/g, '/');
      files.push(name);
      const content = fs.readFileSync(file, 'utf8');
      for (const problem of scan(content)) issues.push({ name, ...problem });
      // Prevent packages/ and apps/ from smuggling engine imports via tools/
      if (part === 'apps/cli') {
        const cleaned = stripComments(content);
        const lines = cleaned.split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (/(?:require|import)\s*\(\s*['"][^'"]*tools\/(?:build-native|launch|package-native)/.test(line)) {
            issues.push({ name, line: idx + 1, excerpt: line.trim().slice(0, 140) });
          }
        });
      }
    }
  }
  if (require('../package.json').main !== 'tools/launch.cjs') {
    issues.push({ name: 'package.json', line: 1, excerpt: 'Unexpected native entry point' });
  }
  return { files, issues };
}

if (require.main === module) {
  const { files, issues } = checkBoundary();
  console.log(JSON.stringify({ count: files.length, issues }, null, 2));
  if (issues.length) process.exitCode = 1;
}

module.exports = { checkBoundary, scan, stripComments };
