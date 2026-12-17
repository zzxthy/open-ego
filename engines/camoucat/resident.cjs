'use strict';

const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { fault } = require('../../packages/policy/index.cjs');
const runtime = require('./runtime.cjs');

async function resident(host, { hidden = false, transient = false } = {}) {
  const { personal, engine, broker, logger } = host;
  let tray;
  let closing = false;
  let ended = false;
  let retries = 0;
  let stabilityTimer = null;
  let memory = [0, 0];
  let enabled = host.store.get('preheat', true);
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  // Closing the last visible window never ends the host. Only this private
  // helper channel (not the activation pipe) can request full shutdown.
  const send = (command) => {
    if (tray?.stdin.writable && !ended) tray.stdin.write(command + '\n');
  };

  async function open() {
    if (closing || ended) return false;
    await personal.open(personal.current);
    return true;
  }

  async function quit() {
    if (closing || ended) return;
    closing = true;
    personal.quitting = true;
    if (personal.live.size) {
      send('close');
      const exited = Promise.all([...personal.live.values()].map((entry) => entry.exit));
      let timeout;
      await Promise.race([
        exited,
        new Promise((r) => {
          timeout = setTimeout(r, 10000);
        }),
      ]);
      clearTimeout(timeout);
      // Respect a browser prompt or unsaved document. Never terminate by PID.
      if (personal.live.size) {
        closing = false;
        personal.quitting = false;
        await open();
        send('error');
        return;
      }
    }
    resolveDone();
  }

  const seen = new WeakSet();
  const notices = new WeakMap();
  function notify() {
    for (const req of broker.pending.values()) {
      if (!req.done && !seen.has(req)) {
        seen.add(req);
        send('request');
        if (!engine.sessions.size) engine.standby?.prepare();
      }
    }
    for (const space of broker.spaces.values()) {
      if (space.state === 'waiting' && notices.get(space) !== space.epoch) {
        notices.set(space, space.epoch);
        send('handoff');
      }
    }
  }

  async function attach() {
    const child = (tray = spawn(runtime.shieldPath(), [transient ? 'switcher' : 'tray', runtime.exe], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }));
    child.stdin.on('error', () => {});
    createInterface({ input: child.stderr }).on('line', (line) => {
      if (line.trim()) logger?.warn('tray.stderr', { line });
    });

    await new Promise((resolve, reject) => {
      let ready = false;
      const timeout = setTimeout(() => reject(fault('TRAY_TIMEOUT')), 12000);
      child.once('error', (e) => {
        clearTimeout(timeout);
        logger?.error('tray.spawn_error', { err: e });
        reject(e);
      });
      child.once('exit', (code, signal) => {
        clearTimeout(timeout);
        clearTimeout(stabilityTimer);
        if (!ready) return reject(fault('TRAY_EXIT'));
        if (!ended && !closing) {
          logger?.warn('tray.exited_unexpectedly', { code, signal, retries });
          if (++retries > 2) return rejectDone(fault('TRAY_EXIT'));
          attach().catch(rejectDone);
        }
      });
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (ended || child !== tray) return;
        if (line.startsWith('preview ')) {
          const [, pid, jpeg] = line.split(' ');
          if (jpeg) personal.rememberPreview(Number(pid), jpeg);
        } else if (/^bound \d+ \d+$/.test(line)) {
          const [, launcherPid, browserPid] = line.split(' ');
          personal.rememberBrowserPid(Number(launcherPid), Number(browserPid));
        } else if (line === 'split') {
          host.arrangeWindows?.('split').catch((err) => {
            logger?.warn('tray.split_failed', { err });
          });
        } else if (/^memory \d+ \d+$/.test(line)) {
          memory = line.split(' ').slice(1).map(Number);
          engine.standby?.memory(...memory);
        } else if (line === 'enable' || line === 'disable') {
          enabled = line === 'enable';
          host.store.set('preheat', enabled);
          if (engine.standby) {
            engine.standby.enabled = enabled;
            engine.standby.prepare();
          }
        } else if (line === 'ready') {
          ready = true;
          clearTimeout(timeout);
          // Reset retry counter after 30s of healthy uptime so long-running sessions tolerate Explorer restarts
          clearTimeout(stabilityTimer);
          stabilityTimer = setTimeout(() => {
            retries = 0;
          }, 30000);
          stabilityTimer.unref();
          send(enabled ? 'enable' : 'disable');
          for (const item of personal.live.values()) send('watch ' + item.pid);
          if (retries && personal.live.size) personal.select(personal.current);
          if (engine.standby) send(engine.standby.state);
          resolve();
        } else if (line === 'open') {
          open().catch((err) => {
            logger?.warn('tray.open_failed', { err });
            send('error');
          });
        } else if (line === 'quit') {
          quit().catch(rejectDone);
        }
      });
    });
  }

  async function stop() {
    if (ended) return;
    ended = true;
    clearTimeout(stabilityTimer);
    broker.off('change', notify);
    personal.tray = null;
    if (tray?.stdin.writable) {
      try {
        tray.stdin.end('exit\n');
      } catch {}
    }
    if (tray && tray.exitCode === null && tray.pid) {
      let timer;
      await Promise.race([
        once(tray, 'exit').catch(() => {}),
        new Promise((r) => {
          timer = setTimeout(() => {
            try {
              tray.kill();
            } catch {}
            r();
          }, 3000);
        }),
      ]);
      clearTimeout(timer);
    }
  }

  try {
    await attach();
    personal.openUrl = (key) => host.openUrl(key);
    personal.tray = { send };
    personal.transient = transient;
    if (!transient) {
      broker.on('change', notify);
      if (!hidden) await open();
      engine.enableStandby(send, enabled, memory);
    }
    return {
      done,
      stop,
      open,
      quit,
      send,
      get closing() {
        return closing || ended;
      },
      get pid() {
        return tray.pid;
      },
    };
  } catch (e) {
    await stop();
    throw e;
  }
}

module.exports = { resident };
