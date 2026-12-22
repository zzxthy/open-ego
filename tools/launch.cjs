'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { fork } = require('node:child_process');
const { appDataDir } = require('./runtime.cjs');
const runtime = require('../engines/camoucat/runtime.cjs');
const { createHost } = require('../engines/camoucat/host.cjs');
const { resident } = require('../engines/camoucat/resident.cjs');
const { Logger } = require('../packages/storage/logger.cjs');
const { digest, check, sleep } = require('../packages/policy/index.cjs');
const { validateServerName } = require('../packages/sdk/index.cjs');

function lockEndpoint(folder, platform = process.platform) {
  const hash = digest(folder).slice(0, 24);
  if (platform === 'win32') return '\\\\.\\pipe\\open-ego-native-' + hash;
  return path.join(folder, `open-ego-lock-${hash}.sock`);
}

async function activate(endpoint) {
  const client = net.createConnection(endpoint);
  try {
    client.setTimeout(5000, () => client.destroy(new Error('ACTIVATION_TIMEOUT')));
    client.write('open\n');
    let reply = '';
    client.setEncoding('utf8');
    for await (const chunk of client) {
      reply += chunk;
      if (reply.includes('\n') || reply === 'ok' || reply === 'closing') break;
    }
    const status = reply.trim();
    if (status === 'closing') return 'closing';
    check(status === 'ok', 'ACTIVATION_FAILED');
    return 'ok';
  } finally {
    client.destroy();
  }
}

async function launch(args = process.argv.slice(2), ready = () => {}) {
  const flags = [];
  let serverName = '';
  for (const arg of args) {
    if (arg.startsWith('--server-name=')) {
      check(!serverName, 'INVALID_MODE');
      serverName = validateServerName(arg.slice('--server-name='.length));
    } else {
      flags.push(arg);
    }
  }
  const demo = flags.includes('--demo');
  const guest = flags.includes('--guest');
  const hidden = flags.includes('--tray');
  check(flags.length <= 1 && flags.every((x) => ['--demo', '--guest', '--tray'].includes(x)), 'INVALID_MODE');
  runtime.ready();
  const modeSuffix = demo ? 'demo' : guest ? 'guest' : '';
  const folder = serverName ? path.join(appDataDir(modeSuffix), 'instances', serverName) : appDataDir(modeSuffix);
  fs.mkdirSync(folder, { recursive: true });
  const logger = new Logger(demo || guest ? ':memory:' : folder, { component: 'launcher' });
  const endpoint = lockEndpoint(folder);

  let host;
  let app;
  let requested = false;
  let shuttingDown = false;
  let lock;

  for (let attempt = 0; attempt < 6; attempt++) {
    lock = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.setTimeout(5000, () => socket.destroy());
      socket.setEncoding('utf8');
      let buf = '';
      socket.on('data', (chunk) => {
        buf += chunk;
        if (buf.length > 64) {
          socket.destroy();
          return;
        }
        if (!buf.includes('\n')) return;
        const cmd = buf.split('\n')[0].trim();
        if (cmd !== 'open') {
          socket.destroy();
          return;
        }
        if (shuttingDown || app?.closing) {
          socket.end('closing\n');
          return;
        }
        const replyOk = () => {
          if (!socket.destroyed) socket.end('ok\n');
        };
        if (app) {
          app
            .open()
            .catch(() => app.send('error'))
            .finally(replyOk);
        } else if (host && (demo || guest)) {
          host.personal
            .open('home')
            .catch(() => {})
            .finally(replyOk);
        } else {
          requested = true;
          replyOk();
        }
      });
    });

    lock.listen(endpoint);
    try {
      await once(lock, 'listening');
      break;
    } catch (e) {
      lock.close();
      if (e.code !== 'EADDRINUSE') throw e;
      if (hidden) {
        ready('existing');
        return;
      }
      try {
        const res = await activate(endpoint);
        if (res === 'ok') {
          ready('existing');
          return;
        }
        // Existing instance is shutting down; wait briefly and retry acquiring lock
        await sleep(500);
      } catch (actErr) {
        if (actErr.code === 'ENOENT' && attempt < 5) {
          await sleep(250);
          continue;
        }
        throw actErr;
      }
    }
  }

  let signalHandled = false;
  const onSignal = (sig) => {
    if (signalHandled) return;
    signalHandled = true;
    shuttingDown = true;
    logger.info('launcher.signal', { sig });
    if (app) app.quit().catch(() => {});
    else host?.close().catch(() => {});
  };
  const onFatal = (kind, err) => {
    logger.error('launcher.' + kind, { err });
    shuttingDown = true;
    Promise.resolve()
      .then(() => app?.stop())
      .then(() => host?.close())
      .finally(() => process.exit(1));
  };
  const sigInt = () => onSignal('SIGINT');
  const sigTerm = () => onSignal('SIGTERM');
  const onUncaught = (err) => onFatal('uncaughtException', err);
  const onUnhandled = (err) => onFatal('unhandledRejection', err);
  process.on('SIGINT', sigInt);
  process.on('SIGTERM', sigTerm);
  process.on('uncaughtException', onUncaught);
  process.on('unhandledRejection', onUnhandled);

  try {
    const site = demo ? await require('../fixtures/site.cjs').fixture() : undefined;
    host = await createHost({ folder, site, guest });
    if (demo || guest) {
      if (demo) app = await resident(host, { transient: true });
      host.personal.openUrl = (key) => host.openUrl(key);
      process.exitCode = await host.personal.run();
    } else {
      app = await resident(host, { hidden: hidden && !requested });
      if (requested && hidden && !host.personal.live.size) await app.open();
      ready('started', { host, app });
      await app.done;
    }
  } finally {
    shuttingDown = true;
    process.off('SIGINT', sigInt);
    process.off('SIGTERM', sigTerm);
    process.off('uncaughtException', onUncaught);
    process.off('unhandledRejection', onUnhandled);
    // Keep the single-instance lock held until resident & SQLite host fully close
    try {
      await app?.stop();
    } catch (err) {
      logger.error('launcher.stop_error', { err });
    }
    try {
      await host?.close();
    } catch (err) {
      logger.error('launcher.host_close_error', { err });
    }
    lock?.close();
  }
}

function background(args) {
  const worker = fork(__filename, args, {
    windowsHide: true,
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        worker.kill();
      } catch {}
      reject(new Error('HOST_START_TIMEOUT'));
    }, 20000);
    const done = (fn, value) => {
      clearTimeout(timer);
      fn(value);
    };
    worker.once('error', (err) => done(reject, err));
    worker.once('exit', () => done(reject, new Error('HOST_EXIT')));
    worker.once('message', (message) => {
      if (worker.connected) worker.disconnect();
      worker.unref();
      if (message.error) done(reject, new Error(message.error));
      else done(resolve, message);
    });
  });
}

module.exports = { launch, activate, background, lockEndpoint };

if (require.main === module) {
  const args = process.argv.slice(2);
  const attached = typeof process.send === 'function';
  const run =
    attached || args.includes('--demo') || args.includes('--guest')
      ? launch(args, (status) => process.send?.({ status }))
      : background(args);
  run.catch((e) => {
    if (process.connected) process.send({ error: e.code || e.message });
    else console.error('Open Ego failed to start: ' + (e.code || e.message) + '. Run `npm run doctor` to diagnose.');
    process.exitCode = 1;
  });
}
