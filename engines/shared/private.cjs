'use strict';
// Identity and lifetime follow the domain tab, not a reusable numeric host id.
// Frame keys, isolated-world references, outstanding chooser, pressed key state
// and transaction approvals never escape into a Space, SDK or persistence DTO.
const nodes = new WeakMap();
function privateState(page) {
  let state = nodes.get(page);
  if (!state) {
    state = { refs: new Map(), keys: new Set(), observed: null, chooser: null, held: null, allowWrite: null };
    nodes.set(page, state);
  }
  return state;
}
function forget(page) {
  nodes.delete(page);
}
module.exports = { privateState, forget };
