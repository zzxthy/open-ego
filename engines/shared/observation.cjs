'use strict';
const { check, origin, digest } = require('../../packages/policy/index.cjs');
const { privateState } = require('./private.cjs');
const { randomBytes } = require('node:crypto');
const SAFE_NAMED_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
]);
const SAFE_MODIFIER_KEYS = new Set(['a', 'b', 'i', 'u', 'z', 'y', 'k', 'home', 'end', 'backspace', 'delete', 'enter']);

function normalizeSafeKey(rawKey) {
  const parts = String(rawKey || '')
    .split('+')
    .map((part) => (part === 'ControlOrMeta' ? (process.platform === 'darwin' ? 'Meta' : 'Control') : part));
  const key = parts.pop();
  const modifiers = parts;
  check(
    (key.length === 1 || SAFE_NAMED_KEYS.has(key)) &&
      modifiers.every((x) => ['Shift', 'Control', 'Alt', 'Meta'].includes(x)),
    'UNSAFE_KEY'
  );
  check(
    !(modifiers.includes('Control') || modifiers.includes('Meta')) || SAFE_MODIFIER_KEYS.has(key.toLowerCase()),
    'UNSAFE_KEY'
  );
  return { key, modifiers, chord: [...modifiers, key].join('+') };
}

// Host-specific transports supply frame identity and a fixed observation probe.
function createObserver({ ask, frames, frameKey, nativeLinks = false }) {
  function findFrame(wc, s, p, args = {}) {
    const all = frames(wc, s);
    const fromTarget = (t) => {
      const key = typeof t === 'string' && t.startsWith('@') ? t : t?.ref;
      if (!key) return { target: t };
      const r = privateState(p).refs?.get(key);
      check(r && r.doc === p.doc && r.epoch === s.epoch, 'STALE_REFERENCE');
      const row = all.find((f) => f.key === r.frame);
      check(row?.allowed, 'STALE_REFERENCE');
      return { target: { rid: r.rid }, row };
    };
    const t = fromTarget(args.target);
    const d = fromTarget(args.to);
    const row = t.row || all[args.frame ?? 0];
    check(row && row.allowed, 'UNOBSERVABLE');
    check(!d.row || d.row.key === row.key, 'CROSS_FRAME_DRAG_DENIED');
    return { frame: row.frame, target: t.target, to: d.target, index: row.index };
  }
  async function inspect(wc, s, p, args = {}) {
    const all = frames(wc, s);
    let identity = '';
    let sensitive = false;
    let protectedContent = false;
    let opaque = 0;
    const action =
      /^(click|dblclick|hover|focus|fill|selectOption|press|keyboard\.|mouse\.|dragAndDrop|setInputFiles|fileChooser\.)/.test(
        args.op
      );
    // The isolated describe probe checks the verification wall before it touches
    // the target. A single-frame action need not repeat that same scan in an
    // earlier IPC request. Multi-frame checks still precede any interaction.
    const singleAction = action && all.length === 1 && all[0].allowed;
    if (!singleAction)
      for (const row of all) {
        if (!row.allowed) {
          opaque++;
          continue;
        }
        let m;
        try {
          m = await ask(row.frame, { op: 'verify' });
        } catch (e) {
          if (row.index === 0) throw e;
          opaque++;
          continue;
        }
        sensitive = sensitive || m.sensitive;
        protectedContent = protectedContent || m.protected;
        if (row.index === 0) identity = m.identity;
      }
    const summary = { identity, sensitive, protected: protectedContent, opaque };
    if (sensitive || protectedContent) return summary;
    if (!action) return summary;
    const { frame, target } = findFrame(wc, s, p, args);
    const point = args.op.startsWith('mouse.') ? args.point : null;
    const meta = await ask(frame, {
      op: 'describe',
      target,
      point,
      key: args.key,
      action: args.op,
      requireHit: true,
      verifyMeta: true,
    });
    if (singleAction) identity = meta.identity;
    if (meta.sensitive || meta.protected) return { ...summary, ...meta, identity };
    const rawHash = meta.formHash;
    meta.formHash = digest(rawHash);
    const plan =
      frame === wc.mainFrame
        ? require('../../packages/policy/approval.cjs').expectedSubmission(meta.plan, p.url)
        : null;
    meta.plan = undefined;
    meta.submission = plan;
    privateState(p).observed = {
      frame: frameKey(frame),
      doc: p.doc,
      rawHash,
      expected: meta.rid,
      epoch: s.epoch,
      bounds: meta.bounds || null,
    };
    return { ...summary, ...meta, identity };
  }
  async function snapshot(wc, s, p, args, guard) {
    const records = [];
    const omitted = [];
    let count = 0;
    let remaining = Math.min(1000, Math.max(1, Number(args.limit) || 300));
    let truncated = false;
    const mode = args.target ? 'subtree' : args.mode === 'full' ? 'full' : 'viewport';
    const focus = args.target || args.frame !== undefined ? findFrame(wc, s, p, args) : null;
    const doc = p.doc;
    privateState(p).refs ??= new Map();
    for (const row of frames(wc, s)) {
      guard();
      check(p.doc === doc, 'STALE_DOCUMENT');
      if (focus && focus.index !== row.index) continue;
      if (!row.allowed) {
        omitted.push({ index: row.index, reason: 'origin-not-approved' });
        continue;
      }
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      let r;
      try {
        r = await ask(row.frame, { op: 'snapshot', mode, limit: remaining, target: focus?.target });
      } catch (e) {
        if (!row.index || focus || e.code === 'HUMAN_REQUIRED') throw e;
        omitted.push({ index: row.index, reason: 'frame-changed' });
        continue;
      }
      check(p.doc === doc, 'STALE_DOCUMENT');
      guard();
      const entropy = randomBytes(r.items.length * 12);
      const references = privateState(p).refs;
      for (let i = 0; i < r.items.length; i++) {
        const item = r.items[i];
        const ref = '@e' + entropy.toString('base64url', i * 12, (i + 1) * 12);
        references.set(ref, { rid: item.rid, frame: row.key, doc, epoch: s.epoch });
        item.ref = ref;
        item.rid = undefined;
      }
      count += r.items.length;
      remaining -= r.items.length;
      truncated = truncated || r.truncated;
      records.push({ index: row.index, origin: origin(row.frame.url), ...r });
    }
    while (privateState(p).refs.size > 8000) privateState(p).refs.delete(privateState(p).refs.keys().next().value);
    return {
      mode,
      page: p.label,
      moreBelow: records.some((r) => r.moreBelow),
      document: doc,
      frames: records,
      omitted,
      count,
      truncated,
      limitations: ['closed-shadow-roots', 'canvas-is-visual-only', 'role-name-derived-from-visible-DOM'],
    };
  }
  async function act(wc, s, p, op, args, guard) {
    const { frame, target, to } = findFrame(wc, s, p, args);
    let action = op;
    let key = args.key;
    let phase;
    let modifiers = [];
    let value = args.value;
    let point;
    if (op.startsWith('keyboard.') || op === 'press') {
      if (['keyboard.insertText', 'keyboard.paste', 'keyboard.type'].includes(op)) action = 'insert';
      else {
        const parsed = normalizeSafeKey(key);
        key = parsed.key;
        modifiers = parsed.modifiers;
        phase = op.split('.')[1] || 'press';
        action = 'key';
        value = key;
      }
    }
    if (op.startsWith('mouse.')) {
      action = {
        'mouse.click': 'click',
        'mouse.move': 'mousemove',
        'mouse.down': 'mousedown',
        'mouse.up': 'mouseup',
        'mouse.wheel': 'wheel',
      }[op];
      point = args.point;
      check(point && [point.x, point.y].every((v) => Number.isFinite(v) && v >= 0 && v < 32000), 'BAD_ARGUMENT');
    }
    const proof = privateState(p).observed;
    check(proof?.epoch === s.epoch && proof.doc === p.doc && proof.frame === frameKey(frame), 'STALE_REFERENCE');
    guard();
    const r = await ask(frame, {
      op: 'act',
      action,
      target,
      to,
      value,
      point,
      key,
      phase,
      modifiers,
      nativeLinks,
      expected: proof.expected,
      formHash: proof.rawHash,
      dx: Math.min(6000, Math.max(-6000, +args.dx || 0)),
      dy: Math.min(6000, Math.max(-6000, +args.dy || 0)),
    });
    return r;
  }
  return { frames, findFrame, frameKey, ask, inspect, snapshot, act };
}
module.exports = { createObserver, normalizeSafeKey };
