'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const home = process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
const root = path.resolve(__dirname, '..');
const requireAt = require('node:module').createRequire;
const dev = path.join(home, 'OpenEgoDev'), runtime = path.join(dev, 'runtime-0.2');
function dependency(name) {
  const vers = require('../package.json').dependencies[name];
  if (!vers) throw Error('未声明的依赖：' + name);
  for (const base of [runtime, root]) {
    const dir = path.join(base,'node_modules',name);
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
    if (vers !== meta.version) continue;
    return requireAt(path.join(base, 'package.json'))(name);
  }
  throw Error('缺少 ' + name + '@' + vers + '；请先运行 npm run bootstrap');
}
const env = () => ({
  ...process.env,
  NODE_PATH:path.join(runtime,'node_modules'), npm_config_cache:path.join(dev,'npm'),
  ELECTRON_CACHE:path.join(dev, 'electron'),
});
module.exports = {root,dev,runtime,home,dependency,env};
