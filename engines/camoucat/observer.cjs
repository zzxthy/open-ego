'use strict';

const { probe, releaseInputs, captureCleanNatives } = require('../../packages/observe/probe.cjs');
const { fault, check, origin } = require('../../packages/policy/index.cjs');
const { createObserver } = require('../shared/observation.cjs');

// Each navigation gets a fresh identity even if the underlying Frame survives.
const identities = new WeakMap();

function frameKey(frame) {
  if (!identities.has(frame)) identities.set(frame, Symbol());
  return identities.get(frame);
}

function invalidate(frame) {
  identities.delete(frame);
}

function frames(view, s) {
  return view.page.frames().map((source, index) => ({
    index,
    key: frameKey(source),
    frame: source === view.mainFrame.source ? view.mainFrame : wrap(source),
    allowed: s.origins.includes(origin(source.url())),
  }));
}

function wrap(source) {
  return {
    source,
    get url() {
      return source.url();
    },
  };
}

function view(page) {
  return { page, mainFrame: wrap(page.mainFrame()) };
}

async function ask(frame, request) {
  let timer;
  const action = request.op === 'act';
  try {
    const result = await Promise.race([
      frame.source.evaluate(probe, {
        ...request,
        explicitHandoff: true,
        ...(action ? { issuedAt: Date.now() } : {}),
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(fault(action ? 'OUTCOME_UNKNOWN' : 'UNOBSERVABLE')), 8000);
      }),
    ]);
    check(result?.ok, result?.error || 'UNOBSERVABLE');
    if (result.value?.protected) {
      check(request.op === 'verify' || request.verifyMeta, 'PROTECTED_CONTENT');
    }
    return result.value;
  } catch (error) {
    if (error.code) throw error;
    throw fault(action ? 'OUTCOME_UNKNOWN' : 'UNOBSERVABLE');
  } finally {
    clearTimeout(timer);
  }
}

function release(page) {
  for (const frame of page.frames()) {
    frame.evaluate(releaseInputs).catch(() => {});
  }
}

module.exports = {
  view,
  release,
  invalidate,
  captureCleanNatives,
  ...createObserver({ ask, frames, frameKey: (f) => frameKey(f.source), nativeLinks: true }),
};
