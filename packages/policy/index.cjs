'use strict';
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
function fault(code, detail = code) {
  const error = new Error(detail);
  error.code = code;
  return error;
}
function check(ok, code, detail) {
  if (!ok) throw fault(code, detail);
}
const id = (prefix = '') => prefix + randomBytes(12).toString('base64url');
const digest = (data) =>
  createHash('sha256')
    .update(typeof data === 'string' ? data : JSON.stringify(data))
    .digest('hex');
function equal(x, y) {
  return (
    typeof x === 'string' &&
    typeof y === 'string' &&
    x.length >= 16 &&
    x.length <= 128 &&
    Buffer.byteLength(x) === Buffer.byteLength(y) &&
    timingSafeEqual(Buffer.from(x), Buffer.from(y))
  );
}
function shortText(x, n = 120) {
  return String(x ?? '')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .slice(0, n);
}
function redact(x, n = 512) {
  return shortText(x, n * 2)
    .replace(/(?:bearer|basic)\s+\S+/gi, '[restricted]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email]')
    .replace(
      /(?:token|access[_-]?key|password|cookie|密码|验证码|secret|authorization)\s*[:=]\s*["']?[^,\s;"']+/gi,
      '[restricted]'
    )
    .replace(/\b(?:\d[- ]*){10,19}\b/g, '[number]')
    .replace(/\b[A-Za-z0-9_+/-]{32,}={0,2}\b/g, '[token]')
    .slice(0, n);
}
function web(raw, scope) {
  check(typeof raw === 'string' && raw.length <= 4096 && !/[\u0000-\u0020\u007f\\]/.test(raw), 'INVALID_URL');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw fault('INVALID_URL');
  }
  check(['http:', 'https:'].includes(u.protocol) && !u.username && !u.password, 'UNSAFE_URL');
  if (scope) check(scope.includes(u.origin), 'ORIGIN_DENIED');
  return u;
}
function origin(raw) {
  try {
    return web(raw).origin;
  } catch {
    return '';
  }
}
function cleanUrl(raw, withPath = true) {
  try {
    const u = web(raw);
    return (
      u.origin + (withPath ? u.pathname.replace(/\/(?:[0-9a-zA-Z+_%=-]{24,}|[0-9]{6,})(?=\/|$)/g, '/[redacted]') : '')
    );
  } catch {
    return 'about:blank';
  }
}
function origins(values) {
  check(Array.isArray(values) && values.length > 0 && values.length <= 8, 'ORIGIN_REQUIRED');
  return [
    ...new Set(
      values.map((v) => {
        const u = web(v);
        check(u.pathname === '/' && !u.search && !u.hash, 'ORIGIN_ONLY');
        return u.origin;
      })
    ),
  ];
}
const WILDCARD_ORIGIN_RE =
  /^(https?):\/\/\*\.([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(?::(\d{1,5}))?$/i;
function resourceOrigins(values) {
  if (values === undefined || values === null) return [];
  check(Array.isArray(values) && values.length <= 16, 'BAD_RESOURCE_ORIGIN');
  return [
    ...new Set(
      values.map((v) => {
        check(typeof v === 'string' && v.length <= 256, 'BAD_RESOURCE_ORIGIN');
        const trimmed = v.trim();
        const m = WILDCARD_ORIGIN_RE.exec(trimmed);
        if (m) {
          const scheme = m[1].toLowerCase();
          const host = m[2].toLowerCase();
          const port = m[3] ? Number(m[3]) : null;
          check(port === null || (port >= 1 && port <= 65535), 'BAD_RESOURCE_ORIGIN');
          return `${scheme}://*.${host}${port ? ':' + port : ''}`;
        }
        check(!trimmed.includes('*'), 'BAD_RESOURCE_ORIGIN');
        const u = web(trimmed);
        check(u.pathname === '/' && !u.search && !u.hash, 'BAD_RESOURCE_ORIGIN');
        return u.origin;
      })
    ),
  ];
}
function matchOrigin(raw, allowed, resources = []) {
  const u = web(raw);
  if (allowed.includes(u.origin)) return u;
  for (const pattern of resources || []) {
    if (pattern === u.origin) return u;
    const m = WILDCARD_ORIGIN_RE.exec(pattern);
    if (!m) continue;
    const scheme = m[1].toLowerCase() + ':';
    const baseHost = m[2].toLowerCase();
    const port = m[3] || '';
    if (u.protocol === scheme && (u.port || '') === port && u.hostname.toLowerCase().endsWith('.' + baseHost)) {
      return u;
    }
  }
  throw fault('ORIGIN_DENIED');
}
function taskProfileName(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  check(typeof raw === 'string' && /^[a-z0-9][a-z0-9_-]{1,31}$/.test(raw), 'BAD_TASK_PROFILE');
  return raw;
}
function adapterIds(values) {
  if (values === undefined || values === null) return [];
  check(Array.isArray(values) && values.length <= 8, 'BAD_ADAPTER');
  return [
    ...new Set(
      values.map((v) => {
        check(typeof v === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(v), 'BAD_ADAPTER');
        return v;
      })
    ),
  ];
}
function safeName(raw) {
  const x = shortText(raw, 130)
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/[ .]+$/, '');
  check(x && x !== '.' && x !== '..' && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(x), 'INVALID_NAME');
  return x;
}
const scopeNames = ['read', 'interact', 'navigate', 'capture', 'files'];
function scopes(input) {
  check(Array.isArray(input) && input.every((i) => scopeNames.includes(i)), 'BAD_CAPABILITY');
  return [...new Set(['read', ...input])];
}
function controlFor(op) {
  if (['goto', 'reload', 'newPage', 'close', 'back', 'forward'].includes(op)) return 'navigate';
  if (['screenshot', 'pdf', 'startRecording', 'stopRecording'].includes(op)) return 'capture';
  if (/^(download\.|fileChooser\.|setInputFiles|waitForFileChooser)/.test(op)) return 'files';
  if (
    /^(click|dblclick|hover|focus|fill|press|dragAndDrop|selectOption|keyboard\.|mouse\.|acceptDialog|dismissDialog|clearOriginData|deleteCookie|setPermission)/.test(
      op
    )
  )
    return 'interact';
  return 'read';
}
const sensitive =
  /(?:pass(?:word|code)|otp\b|captcha|two.factor|multifactor|verification code|安全验证|扫码登录|验证码|密码|身份验证|请登录|sign in to continue|login required|支付密码|双重认证)/i;
const consequential =
  /(submit|send|pay|purchase|delete|transfer|approve|confirm|invite|publish|checkout|提交|付款|支付|转账|删除|发送|发布|购买|下单|批准|确认|授权|邀请|清空)/i;
function policyFor(meta, op) {
  if (meta.protected || meta.sensitive || sensitive.test(meta.label || '')) return 'manual';
  if (
    ['click', 'dblclick', 'press', 'keyboard.press', 'mouse.click', 'mouse.down', 'mouse.up', 'dragAndDrop'].includes(
      op
    ) &&
    (meta.submit || consequential.test(meta.label || ''))
  )
    return 'approval';
  return 'allow';
}
function safeError(e) {
  return { code: /^[A-Z][A-Z0-9_]+$/.test(e?.code || '') ? e.code : 'OPERATION_FAILED' };
}
function budget(x, def = 10000, max = 60000) {
  const v = Number(x ?? def);
  check(Number.isFinite(v) && v >= 0 && v <= max, 'INVALID_TIMEOUT');
  return v;
}
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fault('CONTROL_LOST'));
    const end = () => signal?.removeEventListener('abort', abort);
    const id = setTimeout(() => {
      end();
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(id);
      end();
      reject(fault('CONTROL_LOST'));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}
module.exports = {
  fault,
  check,
  id,
  digest,
  equal,
  shortText,
  redact,
  web,
  origin,
  origins,
  resourceOrigins,
  matchOrigin,
  taskProfileName,
  adapterIds,
  scopes,
  cleanUrl,
  safeName,
  policyFor,
  controlFor,
  safeError,
  budget,
  sleep,
};
