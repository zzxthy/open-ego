'use strict';

const os = require('node:os');
const runtime = require('./runtime.cjs');
const { check, fault } = require('../../packages/policy/index.cjs');

const STANDBY_FIREFOX_PREFS = Object.freeze({
  'dom.ipc.processPrelaunch.enabled': false,
  'browser.newtab.preload': false,
  'media.peerconnection.enabled': false,
  'network.dns.disablePrefetch': true,
  'network.prefetch-next': false,
  'network.http.speculative-parallel-limit': 0,
});

// A single spare browser, never a spare page or an authenticated profile.
// A process is checked out exactly once. Two live tasks never share a PID.
class Standby {
  constructor(notify, idle, enabled, options = {}) {
    this.notify = notify;
    this.state = 'cold';
    this.slot = null;
    this.closed = false;
    this.backoff = 2000;
    this.idle = idle;
    this.enabled = enabled;
    this.limited = true;
    this.releasing = null;
    this.logger = options.logger;
  }

  set(state) {
    if (this.state === state) return;
    this.state = state;
    if (!this.closed) this.notify(state);
  }

  // Fallback platform-independent memory probe when no native tray monitor is attached
  sampleMemoryFallback() {
    const freeMiB = Math.floor(os.freemem() / (1024 * 1024));
    this.memory(freeMiB, freeMiB * 2);
  }

  memory(physical, commit) {
    if (this.closed) return;
    // MiB. Leave headroom for both the user's desktop and the Windows commit
    // limit. Use different stop/restart levels to avoid repeated launches.
    if (physical < 1536 || commit < 3072) this.limited = true;
    else if (physical >= 3072 && commit >= 5120) this.limited = false;
    this.prepare();
  }

  release() {
    if (!this.slot) return this.releasing;
    const slot = this.slot;
    this.slot = null;
    this.releasing = Promise.race([
      slot.ready.then((browser) => browser?.close()).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 5000).unref()),
    ]).finally(() => {
      this.releasing = null;
      if (!this.closed) this.prepare();
    });
    return this.releasing;
  }

  launch() {
    return require(runtime.driver).firefox.launch({
      executablePath: runtime.exe,
      headless: false,
      timeout: 45000,
      firefoxUserPrefs: STANDBY_FIREFOX_PREFS,
    });
  }

  prepare() {
    if (this.closed || !this.idle()) return;
    if (!this.enabled || this.limited) {
      clearTimeout(this.retry);
      this.retry = null;
      this.set(this.enabled ? 'limited' : 'off');
      this.release();
      return;
    }
    if (this.slot || this.retry || this.releasing) return;
    this.set('warming');
    const slot = (this.slot = {});
    const lost = (err) => {
      if (err) this.logger?.warn('standby.launch_failed', { err, nextBackoffMs: this.backoff });
      if (this.closed || this.slot !== slot) return;
      this.slot = null;
      this.set('cold');
      this.retry = setTimeout(() => {
        this.retry = null;
        this.prepare();
      }, this.backoff);
      this.retry.unref();
      this.backoff = Math.min(60000, 2 * this.backoff);
    };
    slot.ready = this.launch()
      .then(async (browser) => {
        if (this.slot === slot) {
          browser.once('disconnected', () => lost());
          if (!browser.isConnected()) {
            lost();
            return null;
          }
          this.backoff = 2000;
          this.set('warm');
        }
        return browser;
      })
      .catch((err) => {
        lost(err);
        return null;
      });
  }

  async take() {
    check(!this.closed, 'APP_CLOSED');
    const slot = this.slot;
    this.slot = null;
    clearTimeout(this.retry);
    this.retry = null;
    this.set('busy');
    let browser = await slot?.ready;
    if (!browser?.isConnected() && !this.closed) browser = await this.launch();
    if (this.closed) {
      await browser?.close().catch(() => {});
      throw fault('APP_CLOSED');
    }
    return browser;
  }

  async close() {
    this.closed = true;
    clearTimeout(this.retry);
    this.retry = null;
    await this.release();
  }
}

module.exports = { Standby };
