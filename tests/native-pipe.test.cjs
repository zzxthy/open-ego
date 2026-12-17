'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { connect } = require('../packages/sdk/index.cjs');

test(
  'SDK resolves on the response delimiter, rejects truncated replies, never retries writes',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-pipe-'));
    const endpoint = '\\\\.\\pipe\\open-ego-' + randomBytes(12).toString('base64url');
    const requests = [];
    const sockets = new Set();
    const server = net.createServer((sock) => {
      sockets.add(sock);
      sock.on('close', () => sockets.delete(sock));
      sock.on('error', () => {});
      sock.once('data', (data) => {
        const op = JSON.parse(data.toString()).body.request.op;
        requests.push(op);
        if (op === 'hello') {
          const b = Buffer.from('{"ok":true,"result":{"name":"本地","version":1}}\n');
          const split = b.indexOf(Buffer.from('本')) + 1;
          sock.write(b.subarray(0, split));
          setImmediate(() => sock.write(b.subarray(split)));
        } else if (op === 'status') sock.write('{"ok":false,"code":"CONTROL_LOST"}\n');
        else sock.end('{"ok":true,"result":1}');
      });
    });
    t.after(() => {
      for (const s of sockets) s.destroy();
      server.close();
      fs.unlinkSync(path.join(folder, 'active.json'));
      fs.rmdirSync(folder);
    });
    server.listen(endpoint);
    await once(server, 'listening');
    fs.writeFileSync(path.join(folder, 'active.json'), JSON.stringify({ endpoint, version: 1 }));
    const deadline = AbortSignal.timeout(3000);
    const api = await Promise.race([
      connect({ folder, credentials: { secret: 'test-only', client: 'qa', endpoint, expires: Date.now() + 30000 } }),
      new Promise((_, reject) =>
        deadline.addEventListener('abort', () => reject(Error('SDK waited for pipe close')), { once: true })
      ),
    ]);
    await a.rejects(api.rpc({ op: 'status' }), { code: 'CONTROL_LOST' });
    await a.rejects(api.rpc({ op: 'click' }), { code: 'OUTCOME_UNKNOWN' });
    a.deepEqual(requests, ['hello', 'status', 'click']);
  }
);
