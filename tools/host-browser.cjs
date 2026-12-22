#!/usr/bin/env node
'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connect, discover, defaultFolder } = require('../packages/sdk/index.cjs');
const { check, safeError } = require('../packages/policy/index.cjs');
const { readSecretJson } = require('../packages/storage/dpapi.cjs');
const { serve: stdio } = require('./host-readonly.cjs');
const { version } = require('../engines/camoucat/runtime.cjs');

const str = { type: 'string' };
const num = { type: 'number' };
const flag = { type: 'boolean' };
const strings = { type: 'array', items: str };
const target = {
  anyOf: [str, { type: 'object' }],
  description:
    'Snapshot ref (@...), CSS selector, text=... / text="...", loc=role:<role>[name*="..."], trailing >> nth=N (incl. -1), or semantic object ({role, name, nameContains, text, textContains, css, nth}).',
};
const actionLabel = {
  type: 'string',
  maxLength: 48,
  description: 'Optional 3-6 word label shown on the live Agent cursor HUD.',
};
const richPasteValue = {
  anyOf: [
    str,
    {
      type: 'object',
      properties: { text: str, html: str },
      required: ['text'],
      additionalProperties: false,
    },
  ],
};
const frameOpt = { type: 'integer', minimum: 0, maximum: 64 };
const { spaceId, page, timeout, url, key, value, point } = {
  spaceId: str,
  page: { ...str, description: 'Permanent tab label, defaults to p1.' },
  timeout: { type: 'integer', minimum: 0, maximum: 60000 },
  url: str,
  key: str,
  value: str,
  point: { type: 'object', properties: { x: num, y: num }, required: ['x', 'y'], additionalProperties: false },
};
const options = {
  name: str,
  allowed: strings,
  resources: {
    type: 'array',
    items: str,
    description: 'Optional read-only subresource origins or subdomain patterns (e.g. https://*.static.example.com).',
  },
  taskProfile: {
    type: 'string',
    description:
      'Optional isolated persistent task profile slug (e.g. "my-app") kept separate from personal spaces across restarts.',
  },
  adapters: {
    type: 'array',
    items: str,
    description: 'Optional host-configured trusted site adapter IDs (e.g. ["example"]) requiring explicit approval.',
  },
  url,
  proxy: {
    type: 'string',
    description:
      'Optional public proxy (http://host:port or socks5://host:port without credentials; loopback/private targets are rejected for agents). User can edit at approval. Immutable on claim.',
  },
  capabilities: { type: 'array', items: { enum: ['read', 'navigate', 'interact', 'capture', 'files'] } },
  ttl: { type: 'integer', minimum: 1000, maximum: 28800000 },
  timeout: { type: 'integer', minimum: 1000, maximum: 120000 },
  identity: str,
  profile: str,
};

const READ_ONLY_OPS = new Set([
  'runtime',
  'profiles',
  'listTaskSpaces',
  'status',
  'pages',
  'tabs',
  'page',
  'userPage',
  'waitForControl',
  'info',
  'title',
  'url',
  'events',
  'snapshot',
  'screenshot',
  'waitForFileChooser',
  'download.path',
  'download.failure',
  'waitForURL',
  'waitForEvent',
  'waitForLoadState',
  'waitForTimeout',
  'waitForSelector',
  'waitForFunction',
  'evaluate',
  'fetch',
  'adapter.capabilities',
]);

const DESTRUCTIVE_OPS = new Set([
  'cancel',
  'finish',
  'close',
  'download.delete',
  'download.cancel',
  'click',
  'dblclick',
  'dragAndDrop',
  'fill',
  'press',
  'selectOption',
  'setInputFiles',
  'fileChooser.setFiles',
  'acceptDialog',
  'mouse.click',
  'mouse.down',
  'mouse.up',
  'keyboard.press',
  'keyboard.down',
  'keyboard.up',
  'keyboard.insertText',
  'keyboard.type',
  'keyboard.paste',
  'clearOriginData',
  'deleteCookie',
  'setPermission',
  'adapter.execute',
  'batch',
]);

const specs = new Map();
const tools = [];

function annotationsFor(op) {
  const readOnlyHint = READ_ONLY_OPS.has(op);
  const destructiveHint = !readOnlyHint && DESTRUCTIVE_OPS.has(op);
  const idempotentHint = readOnlyHint || ['focus', 'hover', 'cancel', 'release', 'handOff'].includes(op);
  const openWorldHint = !['runtime', 'profiles', 'listTaskSpaces', 'status', 'pages', 'tabs'].includes(op);
  return { readOnlyHint, destructiveHint, idempotentHint, openWorldHint };
}

function add(op, description, properties = {}, required = [], kind = 'root') {
  const name = 'open_ego_' + op.replaceAll('.', '_');
  const inputSchema = { type: 'object', properties, required, additionalProperties: false };
  const annotations = annotationsFor(op);
  specs.set(name, { op, kind, inputSchema });
  tools.push({ name, description, inputSchema, annotations });
}

function task(op, description, fields = {}, need = []) {
  add(op, description, { spaceId, ...fields }, ['spaceId', ...need], 'task');
}

function tab(op, desc, fields = {}, required = []) {
  add(op, desc, { spaceId, page, ...fields }, ['spaceId', ...required], 'page');
}

add('runtime', 'Engine, supported APIs and limitations. Requires no pairing.');
add('profiles', 'List profiles authorized for this local client.');
add('listTaskSpaces', 'List your approved tasks, states and current control epochs.');
for (const op of ['taskSpace', 'createTaskSpace']) {
  add(
    op,
    'Request one isolated task. Supply exact allowed origins. The user approves in the task center. Reuse p1.',
    options,
    ['name', 'allowed']
  );
}
add('claimTaskSpace', 'Ask the user to transfer a task to this client.', { ...options, spaceId }, [
  'spaceId',
  'name',
  'allowed',
]);
for (const op of ['status', 'pages', 'tabs', 'handOff', 'cancel']) {
  task(
    op,
    'TaskSpace.' + op + '()' + (op === 'handOff' ? ' Pause for a human. Wait for control before continuing.' : '')
  );
}
task('waitForControl', 'Wait until the user returns control and refresh the ownership epoch.', {
  timeout: { type: 'integer', minimum: 0, maximum: 120000 },
});
task('newPage', 'Create a native tab. Use the returned permanent label.', { url });
for (const op of ['page', 'userPage', 'adopt', 'release']) {
  task(
    op,
    'TaskSpace.' +
      op +
      '(page). User tabs need explicit read-only sharing during manual control. Release does not close the tab.',
    { page },
    ['page']
  );
}
task('finish', 'Finish and close agent tabs except the labels in keep.', { keep: strings });

for (const op of ['info', 'title', 'url', 'close', 'back', 'forward', 'acceptDialog', 'dismissDialog']) {
  tab(op, 'Page.' + op + '()');
}
tab('reload', 'Page.reload(). Set ignoreCache=true to bypass browser HTTP cache.', { ignoreCache: flag });
tab('events', 'Read recent page events.', { after: { type: 'integer', minimum: 0 } });
tab('goto', 'Navigate to an approved URL.', { url, timeout }, ['url']);
tab('snapshot', 'Semantic snapshot with refs. Refresh after navigation or handback.', {
  scope: { enum: ['viewport', 'full_page', 'subtree'] },
  root: target,
  frame: frameOpt,
  limit: { type: 'integer', minimum: 1, maximum: 1000 },
});
tab('screenshot', 'Capture a PNG of the approved task page (blocked on password/OTP/protected pages).', {
  fullPage: flag,
  target,
});
tab(
  'setInputFiles',
  'Ask the user to pick a file for this input in the native file picker.',
  { target, frame: frameOpt },
  ['target']
);
tab('waitForFileChooser', 'Wait for a file input. Use after:0 to include earlier events.', {
  after: { type: 'integer', minimum: 0 },
  timeout,
});
tab('fileChooser.setFiles', 'Ask the user to select a file for this chooser.', { chooser: str }, ['chooser']);
for (const op of ['path', 'failure', 'saveAs', 'cancel', 'delete']) {
  tab('download.' + op, 'Download.' + op + ' using a task-local download ID.', { id: str }, ['id']);
}
tab('clearOriginData', 'Clear cookies and/or web storage strictly for one approved origin (never profile-wide).', {
  origin: str,
  types: {
    type: 'array',
    items: { enum: ['cookies', 'localStorage', 'sessionStorage', 'cacheStorage', 'indexedDB'] },
  },
});
tab(
  'deleteCookie',
  'Delete one named cookie (including HttpOnly) strictly for an approved origin.',
  { name: str, url, path: str },
  ['name']
);
tab(
  'setPermission',
  'Preset or clear a browser permission strictly for one approved origin.',
  {
    permission: {
      enum: ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read', 'clipboard-write'],
    },
    setting: { enum: ['granted', 'denied', 'default'] },
    origin: str,
  },
  ['permission', 'setting']
);
for (const op of ['click', 'dblclick', 'hover']) {
  tab(
    op,
    'Page.' + op + '(target). Returns inline {popups, dialog} when triggered.',
    {
      target,
      frame: frameOpt,
      label: actionLabel,
    },
    ['target']
  );
}
tab('focus', 'Page.focus(target)', { target, frame: frameOpt }, ['target']);
tab('dragAndDrop', 'Drag between targets in a frame.', { target, to: target, frame: frameOpt, label: actionLabel }, [
  'target',
  'to',
]);
tab('fill', 'Replace editable text.', { target, value, frame: frameOpt, label: actionLabel }, ['target', 'value']);
tab('press', 'Press a key on a target.', { target, key, frame: frameOpt }, ['target', 'key']);
tab(
  'selectOption',
  'Select by value, visible {label}, zero-based {index}, array (multi-select), or null to clear multi-select.',
  { target, value: { anyOf: [str, { type: 'object' }, { type: 'array' }, { type: 'null' }] }, frame: frameOpt },
  ['target', 'value']
);
for (const op of ['click', 'move', 'down', 'up', 'wheel']) {
  tab(
    'mouse.' + op,
    'Page.mouse.' + op + ' at viewport coordinates.',
    { point, dx: num, dy: num, label: actionLabel },
    ['point']
  );
}
for (const op of ['press', 'down', 'up']) tab('keyboard.' + op, 'Page.keyboard.' + op, { key }, ['key']);
for (const op of ['insertText', 'type']) {
  tab('keyboard.' + op, 'Insert literal text without reading the system clipboard.', { value }, ['value']);
}
tab(
  'keyboard.paste',
  'Paste literal text or sanitized {text, html} into editable targets without reading the system clipboard.',
  { value: richPasteValue },
  ['value']
);
tab(
  'waitForURL',
  'Wait for an approved URL (exact match by default, or match="prefix").',
  { url, match: { enum: ['exact', 'prefix'] }, timeout },
  ['url']
);
tab('waitForEvent', 'Wait for a page event.', { type: str, after: { type: 'integer', minimum: 0 }, timeout }, ['type']);
tab('waitForLoadState', 'Wait for document readiness.', {
  state: { enum: ['domcontentloaded', 'load', 'networkidle'] },
  timeout,
});
tab('waitForTimeout', 'Wait an interruptible number of milliseconds.', { ms: timeout }, ['ms']);
for (const op of ['waitForSelector', 'waitForFunction']) {
  tab(
    op,
    'Wait for an observable condition, without script execution.',
    {
      target,
      frame: frameOpt,
      condition: { enum: ['visible', 'hidden', 'text', 'enabled'] },
      value,
      minimum: { type: 'integer', minimum: 1, maximum: 1000 },
      timeout,
    },
    ['target']
  );
}
tab(
  'evaluate',
  'Named local read-only DOM extraction only (no arbitrary JS scripts).',
  {
    extractor: { enum: ['text', 'links', 'tables', 'ready', 'count', 'selection'] },
    target,
    frame: frameOpt,
    css: str,
  },
  ['extractor']
);
tab(
  'fetch',
  'Legacy alias for open_ego_evaluate: local read-only DOM extraction ONLY (does NOT send HTTP/network requests).',
  {
    extractor: { enum: ['text', 'links', 'tables', 'ready', 'count', 'selection'] },
    target,
    frame: frameOpt,
    css: str,
  },
  ['extractor']
);
tab('adapter.capabilities', 'Inspect host-configured trusted site adapters approved for this TaskSpace.', {
  site: str,
});
tab(
  'adapter.execute',
  'Run a semantic action on a host-trusted site adapter approved for this TaskSpace.',
  { site: str, action: str, input: { type: 'object' }, autoHandoff: flag },
  ['action']
);

const pageOps = [...specs.values()].filter((t) => t.kind === 'page').map((t) => t.op);
task(
  'batch',
  'Run up to 40 Page steps in order. Stop on first error. Completed actions are never replayed.',
  {
    steps: {
      type: 'array',
      minItems: 1,
      maxItems: 40,
      items: {
        type: 'object',
        properties: { op: { enum: pageOps }, page, args: { type: 'object' } },
        required: ['op'],
        additionalProperties: false,
      },
    },
  },
  ['steps']
);

function valid(schema, v) {
  if (schema.anyOf) return schema.anyOf.some((s) => valid(s, v));
  if (schema.enum) return schema.enum.includes(v);
  if (schema.type === 'array') {
    return (
      Array.isArray(v) &&
      v.length >= (schema.minItems ?? 0) &&
      v.length <= (schema.maxItems ?? 1000) &&
      (!schema.items || v.every((x) => valid(schema.items, x)))
    );
  }
  if (schema.type === 'object') {
    return (
      !!v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      (schema.required || []).every((k) => Object.hasOwn(v, k)) &&
      (!schema.properties ||
        Object.keys(v).every((k) => Object.hasOwn(schema.properties, k) && valid(schema.properties[k], v[k])))
    );
  }
  if (schema.type === 'integer') {
    return (
      Number.isSafeInteger(v) &&
      v >= (schema.minimum ?? Number.NEGATIVE_INFINITY) &&
      v <= (schema.maximum ?? Number.POSITIVE_INFINITY)
    );
  }
  if (schema.type === 'number') {
    return typeof v === 'number' && Number.isFinite(v);
  }
  if (schema.type === 'null') return v === null;
  if (schema.type === 'string')
    return typeof v === 'string' && v.length <= (schema.maxLength ?? Number.POSITIVE_INFINITY);
  if (schema.type === 'boolean') return typeof v === 'boolean';
  return false;
}

const text = (value) => ({ type: 'text', text: JSON.stringify(value ?? null) });

function service(folder = defaultFolder()) {
  const handles = new Map();
  let session;

  async function client() {
    const file = path.join(folder, 'client.json');
    check(fs.existsSync(file), 'PAIR_CLI_FIRST');
    const parsed = readSecretJson(file);
    const { credentials } = parsed;
    check(credentials && typeof credentials.client === 'string', 'PAIR_CLI_FIRST');
    const currentEndpoint = discover(folder);
    const expired = !session || session.credentials.expires <= Date.now();
    const endpointChanged = session && session.credentials.endpoint !== currentEndpoint;
    if (!session || expired || endpointChanged || session.credentials.client !== credentials.client) {
      handles.clear();
      session = await connect({ credentials, folder });
    }
    return session;
  }

  async function pageStep(taskHandle, op, pageLabel, args, images) {
    const spec = specs.get('open_ego_' + op.replaceAll('.', '_'));
    check(
      spec?.kind === 'page' &&
        spec.op === op &&
        valid(spec.inputSchema, { spaceId: taskHandle.spaceId, page: pageLabel, ...args }),
      'BAD_ARGUMENT'
    );
    if (op === 'snapshot') {
      check(args.scope !== 'subtree' || args.root, 'BAD_ARGUMENT');
      args = {
        mode: args.scope === 'full_page' ? 'full' : 'viewport',
        target: args.root,
        frame: args.frame,
        limit: args.limit,
      };
    }
    const out = await taskHandle.page(pageLabel).invoke(op, args);
    if (op === 'screenshot') {
      check(
        /^file_[\w-]{16}$/.test(out.id) && out.name === 'capture.png' && out.size <= 6 * 1024 * 1024,
        'CAPTURE_SIZE'
      );
      const file = path.join(path.dirname(folder), 'artifacts', out.id, out.name);
      const st = fs.lstatSync(file);
      check(st.isFile() && !st.isSymbolicLink() && st.size <= 6 * 1024 * 1024, 'CAPTURE_SIZE');
      const buf = fs.readFileSync(file);
      check(crypto.createHash('sha256').update(buf).digest('hex') === out.sha256, 'FILE_CHANGED');
      images.push({ type: 'image', mimeType: 'image/png', data: buf.toString('base64') });
    }
    return out;
  }

  async function call(name, input, ctx = {}) {
    const spec = specs.get(name);
    check(spec && valid(spec.inputSchema, input), 'BAD_ARGUMENT');
    const { op, kind } = spec;
    const { spaceId: sid, page: pageLabel = 'p1', ...args } = input;
    const result = (v, images = []) => ({ content: [text(v), ...images], isError: false });
    if (op === 'runtime') {
      return result({
        engine: 'Camoucat',
        version,
        protocol: 1,
        tools: tools.length,
        pageOps,
        handoff: 'Agent calls handOff or user takes control. Check the result before repeating any action.',
        limits: ['isolated-task-profile', 'named-extractors-only', 'no-CDP', 'user-selected-files-only'],
      });
    }
    const api = await client();
    if (op === 'profiles' || op === 'listTaskSpaces') return result(await api[op]());
    if (kind === 'root') {
      const taskHandle = await api[op === 'claimTaskSpace' ? op : 'createTaskSpace'](input);
      handles.set(taskHandle.spaceId, taskHandle);
      return result({ spaceId: taskHandle.spaceId, name: taskHandle.name, ownership: taskHandle.ownership });
    }
    const taskHandle = handles.get(sid);
    check(taskHandle, 'TASK_HANDLE_REQUIRED');
    if (op === 'batch') {
      const results = [];
      const images = [];
      let captures = 0;
      for (let i = 0; i < args.steps.length; i++) {
        check(!ctx.signal?.aborted, 'CANCELLED');
        const step = args.steps[i];
        try {
          if (step.op === 'screenshot') check(++captures <= 1, 'CAPTURE_LIMIT');
          results.push(await pageStep(taskHandle, step.op, step.page || 'p1', step.args || {}, images));
        } catch (e) {
          return {
            isError: true,
            content: [text({ failedStep: i, op: step.op, completed: results, ...safeError(e) }), ...images],
          };
        }
      }
      return result(results, images);
    }
    if (kind === 'page') {
      const images = [];
      return result(await pageStep(taskHandle, op, pageLabel, args, images), images);
    }
    if (op === 'adopt') return result(await taskHandle.send('userPage', { page: pageLabel }));
    if (op === 'release') return result(await taskHandle.release(pageLabel));
    if (op === 'waitForControl') return result(await taskHandle.waitForControl(args));
    if (op === 'newPage') {
      const opened = await taskHandle.newPage(args.url || '');
      return result({ label: opened.label, spaceId: opened.spaceId, targetId: opened.targetId, advice: opened.advice });
    }
    if (op === 'pages' || op === 'tabs') {
      return result(
        (await taskHandle.pages()).map((p) => ({
          label: p.label,
          spaceId: p.spaceId,
          targetId: p.targetId,
          openedBy: p.openedBy,
        }))
      );
    }
    if (op === 'finish') return result(await taskHandle.finish(args));
    return result(await taskHandle.send(op, op === 'page' || op === 'userPage' ? { page: pageLabel } : args));
  }

  return { tools, call };
}

function serve(folder) {
  return stdio({ service: service(folder) });
}

module.exports = { tools, service, serve, valid };

if (require.main === module) {
  serve().catch((err) => {
    process.stderr.write(String(err?.message || err) + '\n');
    process.exitCode = 1;
  });
}
