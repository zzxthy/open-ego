'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const { connection } = require('../tools/host-readonly.cjs');
const { tools, service, valid } = require('../tools/host-browser.cjs');
const { sleep } = require('../packages/policy/index.cjs');

test('MCP browser catalog exposes complete schema and MCP tool annotations for every tool', () => {
  a.ok(tools.length >= 66, `Expected >= 66 tools, got ${tools.length}`);
  const names = new Set();
  for (const tool of tools) {
    a.ok(tool.name.startsWith('open_ego_'));
    a.equal(names.has(tool.name), false, `Duplicate tool: ${tool.name}`);
    names.add(tool.name);
    a.equal(tool.inputSchema.type, 'object');
    a.equal(tool.inputSchema.additionalProperties, false);
    a.equal(typeof tool.annotations?.readOnlyHint, 'boolean', `Missing readOnlyHint on ${tool.name}`);
    a.equal(typeof tool.annotations?.destructiveHint, 'boolean', `Missing destructiveHint on ${tool.name}`);
    a.equal(typeof tool.annotations?.idempotentHint, 'boolean', `Missing idempotentHint on ${tool.name}`);
    a.equal(typeof tool.annotations?.openWorldHint, 'boolean', `Missing openWorldHint on ${tool.name}`);
  }
  // Verify newly added / fixed tool schemas
  a.ok(names.has('open_ego_download_cancel'));
  const eventsTool = tools.find((t) => t.name === 'open_ego_events');
  a.ok(eventsTool.inputSchema.properties.after);
  const clickTool = tools.find((t) => t.name === 'open_ego_click');
  a.ok(clickTool.inputSchema.properties.frame);
  const waitControl = tools.find((t) => t.name === 'open_ego_waitForControl');
  a.equal(waitControl.inputSchema.properties.timeout.maximum, 120000);
  const createTool = tools.find((t) => t.name === 'open_ego_createTaskSpace');
  a.equal(createTool.inputSchema.properties.timeout.maximum, 120000);
  // Read-only vs destructive annotations sanity
  a.equal(tools.find((t) => t.name === 'open_ego_snapshot').annotations.readOnlyHint, true);
  a.equal(tools.find((t) => t.name === 'open_ego_click').annotations.readOnlyHint, false);
  a.equal(tools.find((t) => t.name === 'open_ego_click').annotations.destructiveHint, true);
  // New parity & clarity checks
  a.equal(tools.length, 72);
  a.ok(names.has('open_ego_adapter_capabilities'));
  a.ok(names.has('open_ego_adapter_execute'));
  a.ok(names.has('open_ego_clearOriginData'));
  a.ok(names.has('open_ego_deleteCookie'));
  a.ok(names.has('open_ego_setPermission'));
  a.match(tools.find((t) => t.name === 'open_ego_fetch').description, /does NOT send HTTP/i);
  a.ok(tools.find((t) => t.name === 'open_ego_reload').inputSchema.properties.ignoreCache);
  a.ok(tools.find((t) => t.name === 'open_ego_click').inputSchema.properties.label);
  a.ok(tools.find((t) => t.name === 'open_ego_waitForURL').inputSchema.properties.match);
});

test('MCP schema validator accepts origin storage, cookie, and permission presets', () => {
  const clearTool = tools.find((t) => t.name === 'open_ego_clearOriginData');
  a.equal(valid(clearTool.inputSchema, { spaceId: 's1', types: ['cookies', 'localStorage'] }), true);
  a.equal(valid(clearTool.inputSchema, { spaceId: 's1', types: ['all'] }), false);

  const cookieTool = tools.find((t) => t.name === 'open_ego_deleteCookie');
  a.equal(valid(cookieTool.inputSchema, { spaceId: 's1', name: 'sid', url: 'https://example.org', path: '/' }), true);
  a.equal(valid(cookieTool.inputSchema, { spaceId: 's1' }), false);

  const permTool = tools.find((t) => t.name === 'open_ego_setPermission');
  a.equal(valid(permTool.inputSchema, { spaceId: 's1', permission: 'geolocation', setting: 'granted' }), true);
  a.equal(valid(permTool.inputSchema, { spaceId: 's1', permission: 'usb', setting: 'granted' }), false);
});

test('MCP schema validator accepts new reload, label, selectOption, waitForURL, and rich paste shapes', () => {
  const clickTool = tools.find((t) => t.name === 'open_ego_click');
  a.equal(
    valid(clickTool.inputSchema, {
      spaceId: 's1',
      target: 'loc=role:button[name*="Save"]',
      label: 'Click Save button',
    }),
    true
  );
  a.equal(valid(clickTool.inputSchema, { spaceId: 's1', target: '#btn', label: 'x'.repeat(49) }), false);

  const reloadTool = tools.find((t) => t.name === 'open_ego_reload');
  a.equal(valid(reloadTool.inputSchema, { spaceId: 's1', ignoreCache: true }), true);

  const selectTool = tools.find((t) => t.name === 'open_ego_selectOption');
  a.equal(valid(selectTool.inputSchema, { spaceId: 's1', target: 'select', value: { index: 1 } }), true);
  a.equal(valid(selectTool.inputSchema, { spaceId: 's1', target: 'select', value: null }), true);

  const pasteTool = tools.find((t) => t.name === 'open_ego_keyboard_paste');
  a.equal(valid(pasteTool.inputSchema, { spaceId: 's1', value: { text: 'Hello', html: '<b>Hello</b>' } }), true);
  a.equal(valid(pasteTool.inputSchema, { spaceId: 's1', value: { html: '<b>no text</b>' } }), false);
  a.equal(valid(pasteTool.inputSchema, { spaceId: 's1', value: { text: 'ok', extra: 1 } }), false);

  const waitUrlTool = tools.find((t) => t.name === 'open_ego_waitForURL');
  a.equal(valid(waitUrlTool.inputSchema, { spaceId: 's1', url: 'https://example.org/app', match: 'prefix' }), true);
  a.equal(valid(waitUrlTool.inputSchema, { spaceId: 's1', url: 'https://example.org/app', match: 'regex' }), false);
});

test('MCP schema validator rejects invalid types, extra properties, out-of-range ints, and empty batch', () => {
  const batchTool = tools.find((t) => t.name === 'open_ego_batch');
  a.equal(valid(batchTool.inputSchema, { spaceId: 's1', steps: [] }), false);
  a.equal(valid(batchTool.inputSchema, { spaceId: 's1', steps: [{ op: 'title' }] }), true);
  a.equal(valid(batchTool.inputSchema, { spaceId: 's1', steps: [{ op: 'evalArbitrary' }] }), false);
  a.equal(valid(batchTool.inputSchema, { spaceId: 's1', steps: [{ op: 'title' }], extra: 1 }), false);

  const clickTool = tools.find((t) => t.name === 'open_ego_click');
  a.equal(valid(clickTool.inputSchema, { spaceId: 's1', target: '#btn', frame: 0 }), true);
  a.equal(valid(clickTool.inputSchema, { spaceId: 's1', target: '#btn', frame: -1 }), false);
  a.equal(valid(clickTool.inputSchema, { spaceId: 's1', target: '#btn', frame: 1.5 }), false);
});

test('MCP server supports concurrent requests without head-of-line blocking and handles notifications/cancelled', async () => {
  let aborted = false;
  let releaseSlow;
  const mockService = {
    tools: [
      {
        name: 'open_ego_slow',
        description: 'slow mock',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      {
        name: 'open_ego_fast',
        description: 'fast mock',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
    ],
    async call(name, _args, ctx) {
      if (name === 'open_ego_fast') {
        return { content: [{ type: 'text', text: '"fast-ok"' }], isError: false };
      }
      return new Promise((resolve) => {
        ctx.signal?.addEventListener('abort', () => {
          aborted = true;
          resolve({ content: [{ type: 'text', text: '"aborted"' }], isError: true });
        });
        releaseSlow = () => resolve({ content: [{ type: 'text', text: '"slow-done"' }], isError: false });
      });
    },
  };

  const rpc = connection({ service: mockService });
  const init = await rpc(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test-client' } },
    })
  );
  a.equal(init.result.serverInfo.name, 'open-ego-browser');
  await rpc(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));

  // Start slow request without awaiting
  const slowPromise = rpc(
    JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'open_ego_slow', arguments: {} } })
  );

  // Concurrent ping and fast call resolve immediately while slow call is still pending
  const ping = await rpc(JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'ping', params: null }));
  a.deepEqual(ping.result, {});
  const fast = await rpc(
    JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'open_ego_fast', arguments: {} } })
  );
  a.equal(fast.result.content[0].text, '"fast-ok"');

  // Cancel slow request via notifications/cancelled
  await rpc(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 10 } }));
  await sleep(10);
  a.equal(aborted, true);
  const slowResult = await slowPromise;
  a.equal(slowResult, undefined); // Cancelled requests must not emit a response
  releaseSlow?.();
});

test('MCP open_ego_runtime requires no pairing and reports accurate tool count', async () => {
  const srv = service('nonexistent-folder');
  const res = await srv.call('open_ego_runtime', {});
  a.equal(res.isError, false);
  const info = JSON.parse(res.content[0].text);
  a.equal(info.tools, tools.length);
  a.equal(info.protocol, 1);
  a.ok(info.limits.includes('no-CDP'));
});
