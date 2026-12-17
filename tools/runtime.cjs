'use strict';

const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function userDataRoot(env = process.env, platform = process.platform) {
  if (env.OPEN_EGO_HOME && env.OPEN_EGO_HOME.trim()) {
    return path.resolve(env.OPEN_EGO_HOME.trim());
  }
  if (platform === 'win32') {
    return env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  }
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support');
  }
  return env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
}

function appDataDir(mode = '', env = process.env, platform = process.platform) {
  const suffix = mode === 'demo' ? 'Demo' : mode === 'guest' ? 'Guest' : '';
  if (env.OPEN_EGO_HOME && env.OPEN_EGO_HOME.trim()) {
    const base = path.resolve(env.OPEN_EGO_HOME.trim());
    return suffix ? path.join(base, suffix.toLowerCase()) : base;
  }
  return path.join(userDataRoot(env, platform), 'OpenEgoCamoucat' + suffix);
}

const home = userDataRoot();
const dev = path.join(home, 'OpenEgoDev');

module.exports = {
  root,
  home,
  dev,
  userDataRoot,
  appDataDir,
};
