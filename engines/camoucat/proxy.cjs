'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { check, id } = require('../../packages/policy/index.cjs');
const { proxyAddress, FIREFOX_NO_PROXIES_ON } = require('../../packages/policy/proxy.cjs');

const begin = '// Open Ego space network: begin';
const end = '// Open Ego space network: end';

// Camoucat reads Firefox user.js at startup. Edit only our delimited section,
// while that space is closed. Leave every other profile and system setting alone.
function writeProfileProxy(profile, input, options = { allowPrivate: true }) {
  const proxy = proxyAddress(input, options);
  const target = path.join(profile, 'user.js');
  check(!fs.lstatSync(profile).isSymbolicLink(), 'LINK_DENIED');
  let previous = '';
  try {
    const st = fs.lstatSync(target);
    check(st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && st.size < 2 * 1024 * 1024, 'UNSAFE_PREFERENCES');
    previous = fs.readFileSync(target, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const i = previous.indexOf(begin);
  const j = previous.indexOf(end);
  check(
    (i < 0 && j < 0) || (i >= 0 && j > i && previous.lastIndexOf(begin) === i && previous.lastIndexOf(end) === j),
    'INVALID_PROXY_PREFERENCES'
  );
  if (i < 0 && !proxy) return;
  const before = i < 0 ? previous : previous.slice(0, i);
  const after = i < 0 ? '' : previous.slice(j + end.length);
  const match = /^(http|socks5):\/\/(.+):([0-9]+)$/.exec(proxy);
  const isHttp = match?.[1] === 'http';
  const isSocks = match?.[1] === 'socks5';
  const host = match ? match[2].replace(/^\[|\]$/g, '') : '';
  const port = match ? Number(match[3]) : 0;
  const prefs = {
    type: proxy ? 1 : 5,
    share_proxy_settings: false,
    http: isHttp ? host : '',
    http_port: isHttp ? port : 0,
    ssl: isHttp ? host : '',
    ssl_port: isHttp ? port : 0,
    socks: isSocks ? host : '',
    socks_port: isSocks ? port : 0,
    socks_version: 5,
    socks_remote_dns: isSocks,
    no_proxies_on: FIREFOX_NO_PROXIES_ON,
  };
  const block = [
    begin,
    ...Object.entries(prefs).map(([k, v]) => `user_pref("network.proxy.${k}", ${JSON.stringify(v)});`),
    end,
  ].join('\r\n');
  const text = before + (before && !before.endsWith('\n') ? '\r\n' : '') + block + (after || '\r\n');
  if (text === previous) return;
  const staging = path.join(profile, 'network-' + id() + '.tmp');
  fs.writeFileSync(staging, text, { flag: 'wx', mode: 0o600 });
  try {
    fs.renameSync(staging, target);
  } catch (e) {
    try {
      fs.unlinkSync(staging);
    } catch {}
    throw e;
  }
}

module.exports = { writeProfileProxy };
