'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const { connection, total } = require('../tools/host-readonly.cjs');
const line = (id, method, params = {}) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const hello = { protocolVersion: '2025-11-25', clientInfo: { name: 'internal-only', version: '1' }, capabilities: {} };
test('H03 • local stdio defaults to build-only; malformed, unknown and status operations do not expose data', async () => {
  const send = connection();
  a.equal((await send('not json')).error.code, -32700);
  a.equal((await send('[]')).error.code, -32600);
  a.equal((await send(line(1, 'tools/list'))).error.code, -32002);
  const response = await send(line(2, 'initialize', hello));
  a.equal(response.result.protocolVersion, hello.protocolVersion);
  a.deepEqual(response.result.capabilities, { tools: { listChanged: false } });
  a.equal(await send(line(undefined, 'notifications/initialized')), undefined);
  const list = (await send(line(3, 'tools/list'))).result.tools;
  a.deepEqual(
    list.map((t) => t.name),
    ['open_ego_runtime']
  );
  a.equal(list[0].inputSchema.additionalProperties, false);
  for (const req of [
    { name: 'open_ego_task_summary' },
    { name: 'open_ego_runtime', arguments: { path: 'not-used' } },
    { name: 'open_ego_runtime', arguments: [] },
    { name: 'open_ego_runtime', command: 'unused' },
  ]) {
    a.equal((await send(line(4, 'tools/call', req))).error.code, -32602);
  }
  a.equal((await send(line(5, 'resources/list'))).error.code, -32601);
  a.equal((await send(line(6, 'initialize', hello))).error.code, -32602);
  const build = (await send(line(7, 'tools/call', { name: 'open_ego_runtime', arguments: {} }))).result;
  a.equal(build.isError, false);
  a.deepEqual(JSON.parse(build.content[0].text), {
    version: require('../package.json').version,
    revision: require('../tools/inputs.cjs').verify().manifest.slice(0, 10),
    sdk: 1,
    readOnly: true,
  });
});
test('H03 • optional state summary retains only approved aggregate categories; no task transmission', async () => {
  const send = connection({ paired: true });
  const negotiated = await send(line(1, 'initialize', { ...hello, protocolVersion: 'unrecognised' }));
  a.equal(negotiated.result.protocolVersion, hello.protocolVersion);
  await send(line(undefined, 'notifications/initialized'));
  const list = (await send(line(2, 'tools/list'))).result.tools;
  a.deepEqual(
    list.map((x) => x.name),
    ['open_ego_runtime', 'open_ego_task_summary']
  );
  a.ok(
    list.every(
      (t) => t.annotations.readOnlyHint && !t.annotations.openWorldHint && t.inputSchema.additionalProperties === false
    )
  );
  const result = total([
    { name: 'private-marker', state: 'manual', spaceId: 'private-id', ownership: { owner: 'irrelevant' } },
    { state: 'waiting', reason: 'sensitive' },
  ]);
  a.deepEqual(result, {
    total: 2,
    counts: { running: 0, waiting: 1, manual: 1, review: 0, cancelled: 0, finished: 0, failed: 0, archived: 0 },
  });
  for (const value of [[{ state: 'personal' }], [{ state: 'unknown' }], null, Array(129).fill({ state: 'running' })])
    a.throws(() => total(value));
});
