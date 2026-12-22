'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { check, digest } = require('../packages/policy/index.cjs');
const paths = {
  codex: '.codex/skills',
  claude: '.claude/skills',
  cursor: '.cursor/skills',
  opencode: '.config/opencode/skills',
  openclaw: '.openclaw/skills',
  hermes: '.hermes/skills',
  workbuddy: '.workbuddy/skills',
};
function manage(action, host, home = os.homedir()) {
  if (action === 'list' || !action)
    return Object.entries(paths).map(([name, folder]) => ({
      host: name,
      installed: fs.existsSync(path.join(home, folder, 'open-ego', 'SKILL.md')),
      source: 'local-template',
      hostVerified: false,
    }));
  check(Object.hasOwn(paths, host), 'UNKNOWN_HOST');
  const parent = path.join(home, paths[host]);
  const dir = path.join(parent, 'open-ego');
  const target = path.join(dir, 'SKILL.md');
  const source = fs
    .readFileSync(path.join(__dirname, '../skills/open-ego/SKILL.md'), 'utf8')
    .replaceAll('$ROOT', path.resolve(__dirname, '..'));
  check(path.dirname(dir) === parent && path.basename(dir) === 'open-ego', 'UNSAFE_PATH');
  for (let x = path.dirname(target); x !== home; x = path.dirname(x)) {
    check(x !== path.dirname(x), 'UNSAFE_PATH');
    if (fs.existsSync(x)) check(!fs.lstatSync(x).isSymbolicLink(), 'UNSAFE_PATH');
  }
  if (action === 'install') {
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(target)) fs.writeFileSync(target, source, { flag: 'wx' });
    else
      check(
        !fs.lstatSync(target).isSymbolicLink() && digest(fs.readFileSync(target, 'utf8')) === digest(source),
        'EXISTING_SKILL_CHANGED'
      );
  } else if (action === 'remove') {
    check(
      fs.existsSync(target) &&
        !fs.lstatSync(target).isSymbolicLink() &&
        digest(fs.readFileSync(target, 'utf8')) === digest(source),
      'EXISTING_SKILL_CHANGED'
    );
    fs.unlinkSync(target);
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  } else check(false, 'UNSUPPORTED_ACTION');
  return { ok: true, action, host, restartRequired: true };
}
function guide(rootDir = path.resolve(__dirname, '..')) {
  const pkg = require('../package.json');
  const body = fs
    .readFileSync(path.join(__dirname, '../skills/open-ego/SKILL.md'), 'utf8')
    .replaceAll('$ROOT', path.resolve(rootDir));
  return `${body.trimEnd()}\n\n[open-ego:skill] end of guide v${pkg.version}\n`;
}

module.exports = { manage, guide };
