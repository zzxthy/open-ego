'use strict';
// The only unattended network write is a standard, explicitly approved
// same-origin urlencoded POST. An event handler cannot spend that gesture
// on a different endpoint, upload body or frame. No request bytes persisted.
const { digest, web, origin, cleanUrl, redact } = require('./index.cjs');
function expectedSubmission(plan, documentUrl) {
  if (!plan || !Array.isArray(plan.fields) || plan.fields.length > 60 || plan.method !== 'POST') return null;
  try {
    const u = web(plan.url, [origin(documentUrl)]);
    if (u.search || u.hash) return null;
    if (
      !plan.fields.every(
        (pair) =>
          Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === 'string' && v.length <= 4096)
      )
    )
      return null;
    const body = new URLSearchParams(plan.fields).toString();
    if (!body || body.length > 65536) return null;
    const preview = plan.fields.slice(0, 6).map(([key, value]) => [redact(key, 50), redact(value, 100)]);
    return {
      endpoint: u.href,
      display: cleanUrl(u.href),
      method: 'POST',
      hash: digest(body),
      size: Buffer.byteLength(body),
      count: plan.fields.length,
      preview,
    };
  } catch {
    return null;
  }
}
function matchesSubmission(approval, request, { epoch, doc }) {
  if (
    !approval?.plan ||
    !approval.until ||
    approval.until < Date.now() ||
    approval.epoch !== epoch ||
    approval.doc !== doc
  )
    return false;
  const plan = approval.plan;
  if (
    request.resourceType !== 'mainFrame' ||
    request.method !== 'POST' ||
    request.url !== plan.endpoint ||
    origin(request.url) !== approval.origin
  )
    return false;
  const parts = request.uploadData;
  if (!Array.isArray(parts) || !parts.length || parts.length > 64 || parts.some((x) => !Buffer.isBuffer(x.bytes)))
    return false;
  if (parts.reduce((n, x) => n + x.bytes.length, 0) !== plan.size || plan.size > 65536) return false;
  return digest(Buffer.concat(parts.map((x) => x.bytes)).toString('utf8')) === plan.hash;
}
module.exports = { expectedSubmission, matchesSubmission };
