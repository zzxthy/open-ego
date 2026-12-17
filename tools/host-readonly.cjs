#!/usr/bin/env node
'use strict';

// Local MCP over stdio, no network port. Not a remote browser or raw CDP proxy.
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { userDataRoot } = require('./runtime.cjs');

const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const methods = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const states = ['running', 'waiting', 'manual', 'review', 'cancelled', 'finished', 'failed', 'archived'];
const MAX_FRAME_BYTES = 262144;
const MAX_CONCURRENT = 32;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const empty = (x) => x === undefined || (isObj(x) && Object.keys(x).length === 0);

function total(rows) {
  if (!Array.isArray(rows) || rows.length > 128 || rows.some((x) => !isObj(x) || !states.includes(x.state))) {
    throw new Error('Unavailable');
  }
  const counts = Object.fromEntries(states.map((s) => [s, 0]));
  for (const row of rows) counts[row.state]++;
  return { total: rows.length, counts };
}

async function taskSummary() {
  const dataRoot = userDataRoot();
  if (!path.isAbsolute(dataRoot)) throw new Error('Unavailable');
  const env =
    process.platform === 'win32'
      ? {
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          LOCALAPPDATA: process.env.LOCALAPPDATA,
          OPEN_EGO_HOME: process.env.OPEN_EGO_HOME || '',
        }
      : {
          HOME: process.env.HOME,
          XDG_DATA_HOME: process.env.XDG_DATA_HOME || '',
          OPEN_EGO_HOME: process.env.OPEN_EGO_HOME || '',
        };
  const opts = { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 128 * 1024, timeout: 6000, env };
  const r = await promisify(execFile)(process.execPath, [path.join(root, 'apps/cli/index.cjs'), 'status'], opts);
  return total(JSON.parse(r.stdout));
}

function catalog(paired) {
  const tool = (name, description) => ({
    name,
    description,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  });
  const tools = [
    tool(
      'open_ego_runtime',
      'Check the local Open Ego build and SDK revision, without opening any page or reading a user profile.'
    ),
  ];
  if (paired) {
    tools.push(
      tool(
        'open_ego_task_summary',
        'Count states of tasks already approved for this paired local CLI. No identities, pages, contents or task handles.'
      )
    );
  }
  return tools;
}

function connection({ paired = false, signal = () => {}, service } = {}) {
  let handshake = false;
  let initialized = false;
  const tools = service?.tools || catalog(paired);
  const inflight = new Map();

  return async (input) => {
    let request;
    const err = (code, message, id = null) => ({ jsonrpc: '2.0', id, error: { code, message } });
    try {
      request = JSON.parse(input);
    } catch {
      return err(-32700, 'Parse error');
    }
    if (!isObj(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return err(-32600, 'Invalid request');
    }
    const { id, method } = request;
    const params = request.params === undefined || request.params === null ? {} : request.params;

    if (id === undefined) {
      if (method === 'notifications/initialized' && handshake) {
        initialized = true;
        signal('ready');
      } else if (method === 'notifications/cancelled' && isObj(params) && params.requestId !== undefined) {
        const controller = inflight.get(params.requestId);
        if (controller) {
          controller.abort();
          inflight.delete(params.requestId);
        }
      }
      return;
    }

    if (!((typeof id === 'string' && id.length <= 256) || Number.isSafeInteger(id))) {
      return err(-32600, 'Invalid request');
    }
    const ok = (result) => ({ jsonrpc: '2.0', id, result });
    const invalid = () => err(-32602, 'Invalid parameters', id);
    if (!isObj(params)) return invalid();

    if (method === 'initialize') {
      if (
        handshake ||
        typeof params.protocolVersion !== 'string' ||
        !isObj(params.capabilities) ||
        !isObj(params.clientInfo) ||
        typeof params.clientInfo.name !== 'string'
      ) {
        return invalid();
      }
      const protocolVersion = methods.includes(params.protocolVersion) ? params.protocolVersion : methods[0];
      handshake = true;
      signal('initialize');
      return ok({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: service ? 'open-ego-browser' : 'open-ego-readonly', version },
      });
    }
    if (method === 'ping') return ok({});
    if (!initialized) return err(-32002, 'Not initialized', id);
    if (method === 'tools/list') {
      signal('list');
      return ok({ tools });
    }
    if (method !== 'tools/call') return err(-32601, 'Method not found', id);
    if (
      !tools.some((t) => t.name === params.name) ||
      Object.keys(params).some((k) => !['name', 'arguments', '_meta'].includes(k))
    ) {
      return invalid();
    }

    const controller = new AbortController();
    inflight.set(id, controller);
    try {
      if (service) {
        if (params.arguments !== undefined && !isObj(params.arguments)) return invalid();
        try {
          const result = await service.call(params.name, params.arguments || {}, { signal: controller.signal });
          if (controller.signal.aborted) return;
          return ok(result);
        } catch (e) {
          if (controller.signal.aborted) return;
          return ok({
            isError: true,
            content: [{ type: 'text', text: JSON.stringify(require('../packages/policy/index.cjs').safeError(e)) }],
          });
        }
      }
      if (!empty(params.arguments)) return invalid();
      try {
        const proof = require('./inputs.cjs').verify();
        const value =
          params.name === 'open_ego_runtime'
            ? { version, revision: proof.manifest.slice(0, 10), sdk: 1, readOnly: true }
            : await taskSummary();
        if (controller.signal.aborted) return;
        signal(params.name === 'open_ego_runtime' ? 'build' : 'counts');
        return ok({ content: [{ type: 'text', text: JSON.stringify(value) }], isError: false });
      } catch {
        if (controller.signal.aborted) return;
        return ok({
          content: [
            {
              type: 'text',
              text: 'Local status unavailable. Check the build and, for task counts, pair the CLI manually.',
            },
          ],
          isError: true,
        });
      }
    } finally {
      inflight.delete(id);
    }
  };
}

async function serve(options = {}) {
  // Isolate JSON-RPC stdout from accidental console.log calls by routing console.log to stderr
  const rawWrite = process.stdout.write.bind(process.stdout);
  const origLog = console.log;
  console.log = (...args) => process.stderr.write(args.map(String).join(' ') + '\n');

  const reply = connection(options);
  let writeChain = Promise.resolve();
  const enqueueWrite = (obj) => {
    if (!obj) return;
    const payload = JSON.stringify(obj) + '\n';
    writeChain = writeChain.then(
      () =>
        new Promise((resolve) => {
          if (rawWrite(payload)) resolve();
          else process.stdout.once('drain', resolve);
        })
    );
  };

  const active = new Set();
  const dispatchLine = (raw, tooLarge) => {
    if (tooLarge) {
      enqueueWrite({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Frame too large' } });
      return;
    }
    if (!raw.trim()) return;
    if (active.size >= MAX_CONCURRENT) {
      enqueueWrite({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Server busy' } });
      return;
    }
    const job = Promise.resolve()
      .then(() => reply(raw))
      .then((res) => {
        if (res) enqueueWrite(res);
      })
      .catch(() => {
        enqueueWrite({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error' } });
      })
      .finally(() => active.delete(job));
    active.add(job);
  };

  let line = '';
  let large = false;
  process.stdin.setEncoding('utf8');
  try {
    for await (const chunk of process.stdin) {
      let cursor = 0;
      do {
        const pos = chunk.indexOf('\n', cursor);
        const token = chunk.slice(cursor, pos < 0 ? undefined : pos);
        if (!large && Buffer.byteLength(line) + Buffer.byteLength(token) <= MAX_FRAME_BYTES) line += token;
        else {
          large = true;
          line = '';
        }
        if (pos === -1) break;
        dispatchLine(line, large);
        line = '';
        large = false;
        cursor = pos + 1;
      } while (cursor < chunk.length);
    }
    // Flush trailing line if stream closed without trailing newline
    if (line.trim() || large) dispatchLine(line, large);
    await Promise.allSettled([...active]);
    await writeChain;
  } finally {
    console.log = origLog;
  }
}

module.exports = { serve, connection, total, MAX_FRAME_BYTES };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--paired-summary')) {
    console.error('Use stdio only. Optional: --paired-summary');
    process.exitCode = 2;
  } else {
    serve({ paired: args.length === 1 }).catch((err) => {
      process.stderr.write(String(err?.message || err) + '\n');
      process.exitCode = 1;
    });
  }
}
