'use strict';
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const a = require('node:assert/strict');
const { once } = require('node:events');
const { promisify } = require('node:util');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const load = (name) => require(path.join(dir, name));
const { createHost } = load('engines/camoucat/host.cjs');
const { resident } = load('engines/camoucat/resident.cjs');
const { connect } = load('packages/sdk/index.cjs');
const { sleep } = load('packages/policy/index.cjs');
const { verify } = load('tools/inputs.cjs');
const origin = 'http://workspace.test';
const log = [];
const servers = [];
async function room() {
  const result = await promisify(require('node:child_process').execFile)(
    'powershell.exe',
    ['-NoProfile', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'],
    { encoding: 'utf8', windowsHide: true }
  );
  const minRam = process.env.CI ? 1.5 * 1024 ** 3 : 2 * 1024 ** 3;
  a.ok(os.freemem() > minRam && Number(result.stdout) > 3 * 1024 ** 2, 'Insufficient memory for native QA');
}
async function wait(fn, reason, limit = 30000) {
  const end = Date.now() + limit;
  while (!fn()) {
    if (Date.now() > end) throw Error(reason);
    await sleep(80);
  }
}
function handler(route) {
  return (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.host !== 'workspace.test') {
      res.writeHead(403);
      res.end();
      return;
    }
    const url = new URL(req.url, origin);
    if (url.origin !== origin) {
      res.writeHead(403);
      res.end();
      return;
    }
    const marker = url.searchParams.get('id');
    if (!/^[A-Z0-9]{1,8}$/.test(marker || '')) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (url.pathname === '/check') {
      const old = (req.headers.cookie || '').match(/(?:^|; )qa=([A-Z0-9]+)/)?.[1] || '';
      res.setHeader('Content-Type', 'text/html;charset=utf-8');
      res.setHeader('Set-Cookie', 'qa=' + marker + '; Path=/; Max-Age=900; HttpOnly; SameSite=Lax');
      res.end(
        '<!doctype html><title>Space QA</title><p id="state">Loading</p><script>(' +
          pageProof.toString() +
          ')(' +
          JSON.stringify(marker) +
          ',' +
          JSON.stringify(old) +
          ')</script>'
      );
    } else if (url.pathname === '/proof') {
      const current = (req.headers.cookie || '').match(/(?:^|; )qa=([A-Z0-9]+)/)?.[1] || '';
      log.push({
        route,
        marker,
        cookie: url.searchParams.get('cookie'),
        local: url.searchParams.get('local'),
        indexed: url.searchParams.get('indexed'),
        session: url.searchParams.get('session'),
        current,
      });
      res.end('READY ' + route);
    } else {
      res.writeHead(404);
      res.end();
    }
  };
}
function pageProof(id, cookie) {
  const local = localStorage.getItem('test') || '';
  const session = sessionStorage.getItem('test') || '';
  localStorage.setItem('test', id);
  sessionStorage.setItem('test', id);
  const opening = indexedDB.open('space-test', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore('markers');
  opening.onsuccess = () => {
    const db = opening.result;
    const tx = db.transaction('markers', 'readwrite');
    const store = tx.objectStore('markers');
    const read = store.get('previous');
    store.put(id, 'previous');
    tx.oncomplete = () => {
      db.close();
      const values = new URLSearchParams({ id, cookie, local, session, indexed: read.result || '' });
      fetch('/proof?' + values)
        .then((r) => r.text())
        .then((text) => (document.querySelector('#state').textContent = text));
    };
  };
}
// Two local protocol fixtures. They only serve the synthetic origin and
// never forward requests or open an upstream socket.
async function listen(label, socks = false) {
  const app = http.createServer(handler(label));
  app.on('connect', (_req, s) => s.destroy());
  const sockets = new Set();
  const server = socks
    ? net.createServer((s) => {
        let state = 0;
        let buf = Buffer.alloc(0);
        function receive(chunk) {
          buf = Buffer.concat([buf, chunk]);
          if (buf.length > 2048 || buf[0] !== 5) return s.destroy();
          if (!state) {
            if (buf.length < 2 || buf.length < 2 + buf[1]) return;
            buf = buf.subarray(2 + buf[1]);
            state = 1;
            s.write(Buffer.from([5, 0]));
          }
          if (buf.length < 5) return;
          if (buf[1] !== 1 || buf[3] !== 3) return s.destroy();
          const end = 5 + buf[4];
          if (buf.length < end + 2) return;
          if (buf.toString('ascii', 5, end) !== 'workspace.test' || buf.readUInt16BE(end) !== 80) return s.destroy();
          s.removeListener('data', receive);
          s.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]));
          app.emit('connection', s);
          if (buf.length > end + 2) s.unshift(buf.subarray(end + 2));
        }
        s.on('data', receive);
      })
    : app;
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const stop = () => {
    for (const s of sockets) s.destroy();
    if (server.listening) server.close();
  };
  servers.push(stop);
  return { proxy: (socks ? 'socks5' : 'http') + '://127.0.0.1:' + server.address().port, stop };
}
async function main() {
  await room();
  const revision = verify().inputs.sha256;
  const A = await listen('A');
  const B = await listen('B');
  const S = await listen('S', true);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-proxy-'));
  const host = await createHost({ folder, allowPrivateProxy: true });
  const { personal, engine } = host;
  host.store.set('preheat', false);
  const tray = await resident(host, { hidden: true });
  function url(key) {
    return origin + '/check?id=' + key;
  }
  async function proof(marker, route, old = '', session = '') {
    await wait(() => log.some((r) => r.marker === marker), 'Missing receipt: ' + marker);
    const rows = log.filter((x) => x.marker === marker);
    a.deepEqual(rows, [{ route, marker, local: old, cookie: old, indexed: old, session, current: marker }]);
    console.log('PASS', marker, 'proxy', route, 'prior', old || 'empty');
  }
  async function closePersonal(key) {
    const entry = personal.live.get(key);
    tray.send('close ' + entry.pid);
    await wait(() => !personal.live.has(key), 'Personal window did not close');
  }
  try {
    // Native windows use the actual persistent profile and user.js.
    const second = personal.change('create', null, { name: 'B', proxy: B.proxy });
    personal.change('proxy', 'home', A.proxy);
    for (const [key, marker, route] of [
      ['home', 'PA', 'A'],
      [second, 'PB', 'B'],
    ]) {
      await room();
      personal.url = url(marker) + '#qa';
      await personal.open(key);
      await proof(marker, route);
      if (key === second) {
        personal.change('proxy', second, A.proxy);
        a.ok(personal.list().find((s) => s.id === key).proxyPending);
        personal.url = url('PB2') + '#qa';
        await personal.restart(second);
        await proof('PB2', 'A', 'PB');
      }
      await closePersonal(key);
    }
    personal.url = url('PA2') + '#qa';
    await personal.open('home');
    await proof('PA2', 'A', 'PA');
    await closePersonal('home');
    await room();
    // A warmed task has its own pristine context; the concurrent task gets
    // another browser. Exercise the real ticket and approval protocol.
    engine.standby.enabled = true;
    engine.standby.prepare();
    await wait(() => engine.standby.state === 'warm', 'No standby browser', 45000);
    const api = await connect({ code: host.pipe.issue().code, folder: host.pipe.folder, label: 'Test client' });
    const grant = async (marker, endpoint, override) => {
      const { ticket } = await api.rpc({
        op: 'createTaskSpace',
        name: marker,
        allowed: [origin],
        capabilities: ['read', 'navigate'],
        url: url(marker),
        proxy: endpoint,
      });
      await host.action({ op: 'accept', key: ticket, value: override });
      const result = await api.rpc({ op: 'ticket', ticket });
      return api.useTaskSpace(result);
    };
    const first = await grant('TA', A.proxy);
    await proof('TA', 'A');
    await room();
    const other = await grant('TB', A.proxy, B.proxy);
    await proof('TB', 'B');
    const left = await engine.sessions.get(first.spaceId);
    const right = await engine.sessions.get(other.spaceId);
    a.equal(left.warm, true);
    a.notEqual(left.shield.state.pid, right.shield.state.pid);
    await first.page().goto(url('TA2'));
    await proof('TA2', 'A', 'TA', 'TA');
    await other.page().goto(url('TB2'));
    await proof('TB2', 'B', 'TB', 'TB');
    engine.standby.enabled = false;
    await first.cancel();
    await other.cancel();
    await wait(() => engine.sessions.size === 0, 'Task cleanup');
    await room();
    const socks = await grant('TS', S.proxy);
    await proof('TS', 'S');
    S.stop();
    await a.rejects(socks.page().goto(url('DOWN'), { timeout: 4000 }), (e) =>
      ['LOAD_FAILED', 'LOAD_TIMEOUT'].includes(e.code)
    );
    a.equal(
      log.some((row) => row.marker === 'DOWN'),
      false
    );
    await socks.cancel();
    await wait(() => engine.sessions.size === 0, 'SOCKS cleanup');
    fs.mkdirSync('out', { recursive: true });
    fs.writeFileSync(
      'out/space-proxy.json',
      JSON.stringify(
        { revision, origin, log, independentTaskProcesses: true, failedProxyNavigationRejected: true },
        null,
        2
      )
    );
    console.log('PASS proxy disconnected, navigation rejected');
  } finally {
    await tray.quit();
    await tray.stop();
    await host.close();
    if (!personal.live.size && path.dirname(folder) === os.tmpdir() && path.basename(folder).startsWith('oe-proxy-'))
      await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 4 });
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const stop of servers) stop();
  });
