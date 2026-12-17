'use strict';
const { check } = require('../policy/index.cjs');
// This file is the whole operating-system-independent browser port. There is no
// escape hatch to a native window, session, debugger or unbounded script API.
const capabilityNames = Object.freeze([
  'connect',
  'openTab',
  'movePersonalTab',
  'closeTab',
  'navigate',
  'inspect',
  'snapshot',
  'screenshot',
  'exportPdf',
  'execute',
  'pause',
  'resume',
  'disposeProfile',
]);
const eventNames = Object.freeze([
  'requestHuman',
  'manualInput',
  'openPopup',
  'invalidatePreview',
  'rememberVisit',
  'readPermissions',
]);
function createBrowserPort(adapter, sink) {
  check(typeof adapter?.name === 'string' && typeof adapter.embedded === 'boolean', 'INVALID_ENGINE');
  for (const k of capabilityNames) check(typeof adapter[k] === 'function', 'MISSING_ENGINE_CAPABILITY', k);
  for (const k of eventNames) check(typeof sink?.[k] === 'function', 'MISSING_BROWSER_EVENT', k);
  // Bind a narrow port and discard the ambient object. Services such as installing
  // a native view, moving window chrome or issuing IPC are not reachable here.
  adapter.connect(Object.freeze(Object.fromEntries(eventNames.map((k) => [k, sink[k]]))));
  const port = { name: adapter.name, embedded: adapter.embedded, version: 1 };
  for (const k of capabilityNames.filter((k) => k !== 'connect')) port[k] = (...args) => adapter[k](...args);
  return Object.freeze(port);
}
module.exports = { capabilityNames, eventNames, createBrowserPort };
