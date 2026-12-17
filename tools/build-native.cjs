'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { root } = require('./runtime.cjs');
const runtime = require('../engines/camoucat/runtime.cjs');
const { checkBoundary } = require('./check-boundaries.cjs');

module.exports = { ready: runtime.ready };

if (require.main === module) {
  const issues = checkBoundary().issues;
  if (issues.length) throw new Error(JSON.stringify(issues, null, 2));
  if (process.platform === 'win32') runtime.compile();

  const dirs = [
    'apps/panel',
    'engines/camoucat',
    'engines/shared',
    'apps/cli',
    'packages',
    'tools',
    'fixtures',
    'tests',
  ];
  for (const dir of dirs) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full, { recursive: true })) {
      if (/\.(?:cjs|js)$/.test(name)) {
        execFileSync(process.execPath, ['--check', path.join(full, name)], { windowsHide: true });
      }
    }
  }
  for (const name of ['launch', 'host-browser', 'doctor']) require('./' + name + '.cjs');
  if (process.platform === 'win32') console.log(runtime.ready());
  require('./inputs.cjs').record();
}
