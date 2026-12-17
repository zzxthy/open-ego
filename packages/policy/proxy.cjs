'use strict';

const { isIP } = require('node:net');
const { check } = require('./index.cjs');

const LOOPBACK_BYPASS_LIST = ['localhost', '*.localhost', '127.0.0.0/8', '127.0.0.1', '0.0.0.0', '::1', '[::1]'];

const LOOPBACK_BYPASS = LOOPBACK_BYPASS_LIST.join(',');
const FIREFOX_NO_PROXIES_ON = LOOPBACK_BYPASS_LIST.join(', ');

function parseIPv4(host) {
  if (isIP(host) !== 4) return null;
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

function classifyHost(rawHost) {
  const host = String(rawHost || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');

  // Always-denied cloud metadata / unspecified / link-local addresses
  if (host === '0.0.0.0' || host === '::' || host === '0:0:0:0:0:0:0:0') return 'forbidden';

  const v4 = parseIPv4(host);
  if (v4) {
    const [a, b] = v4;
    if (a === 0) return 'forbidden'; // 0.0.0.0/8 unspecified
    if (a === 169 && b === 254) return 'forbidden'; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 127) return 'private'; // 127.0.0.0/8 loopback
    if (a === 10) return 'private'; // 10.0.0.0/8 RFC1918
    if (a === 172 && b >= 16 && b <= 31) return 'private'; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return 'private'; // 192.168.0.0/16 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return 'private'; // 100.64.0.0/10 CGNAT
    return 'public';
  }

  if (isIP(host) === 6) {
    // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    const mappedV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mappedV4) return classifyHost(mappedV4[1]);
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return classifyHost(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    if (host === '::1' || /^0*:0*:0*:0*:0*:0*:0*:0*1$/.test(host)) return 'private';
    if (/^fe[89ab][0-9a-f]:/.test(host)) return 'forbidden'; // fe80::/10 link-local
    if (/^f[cd][0-9a-f]{2}:/.test(host)) return 'private'; // fc00::/7 ULA
    return 'public';
  }

  if (host === 'localhost' || host.endsWith('.localhost') || host === 'metadata.google.internal') {
    return host === 'metadata.google.internal' ? 'forbidden' : 'private';
  }

  return 'public';
}

// Canonical endpoint only. Never accept credentials, PAC files, paths or
// per-request overrides. Do not put raw validation inputs into error text.
function proxyAddress(raw = '', options = {}) {
  check(typeof raw === 'string' && raw.length <= 320, 'INVALID_PROXY');
  const input = raw.trim();
  if (!input) return '';
  const parts = /^(?:(https?|socks5):\/\/)?(\[[0-9a-f:]+\]|[a-z0-9.-]+):([0-9]{1,5})\/?$/i.exec(input);
  check(parts, 'INVALID_PROXY');
  const protocol = (parts[1] || 'http').toLowerCase();
  const host = parts[2].toLowerCase();
  const port = Number(parts[3]);
  check(['http', 'socks5'].includes(protocol) && port > 0 && port < 65536, 'INVALID_PROXY');
  if (host.startsWith('[')) {
    check(isIP(host.slice(1, -1)) === 6, 'INVALID_PROXY');
  } else if (/^[.\d]+$/.test(host)) {
    check(isIP(host) === 4, 'INVALID_PROXY');
  } else {
    check(
      host.length <= 253 && host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)),
      'INVALID_PROXY'
    );
  }
  let parsed;
  try {
    parsed = new URL('http://' + host);
  } catch {}
  check(parsed && (host.startsWith('[') || parsed.hostname === host), 'INVALID_PROXY');

  const cls = classifyHost(parsed.hostname);
  check(cls !== 'forbidden', 'PROXY_PRIVATE_DENIED');
  const allowPrivate = options.allowPrivate === true || process.env.OPEN_EGO_ALLOW_PRIVATE_PROXY === '1';
  if (cls === 'private' && !allowPrivate) {
    check(false, 'PROXY_PRIVATE_DENIED');
  }

  return protocol + '://' + parsed.hostname + ':' + port;
}

module.exports = {
  proxyAddress,
  classifyHost,
  LOOPBACK_BYPASS,
  LOOPBACK_BYPASS_LIST,
  FIREFOX_NO_PROXIES_ON,
};
