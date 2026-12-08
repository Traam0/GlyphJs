import { freeze, report } from './state.js';

/**
 * A component's or store's `middleware` list. A function is a pure `update`
 * hook; an object may also carry impure `start` (on mount / store creation)
 * and `commit` (after each committed change) hooks, e.g. persistence.
 */
export const hooksOf = mod => (mod.middleware ?? []).map(m => (typeof m === 'function' ? { update: m } : m));

/**
 * Every event key owned by the hooks' `keys` fields: keys the middleware
 * handles itself, with no reducer needed.
 */
export const ownedKeys = (hooks = []) => new Set(hooks.flatMap(h => h.keys ?? []));

/**
 * Pure: pass a proposed update through the `update` hooks in order.
 * Each returns `next` (approve), `prev` (reject) or a new state (adjust).
 * `wrap` hands hooks guarded proxies so they cannot mutate either state.
 */
export function pipe(hooks = [], next, prev, ev, key, wrap, where) {
  for (const h of hooks) {
    if (!h.update) continue;
    const out = h.update(wrap(next), wrap(prev), ev, key);
    if (out === undefined) throw new Error(`[glyph] ${where}: middleware returned undefined; return next (approve), prev (reject) or a new state`);
    next = freeze(out);
  }
  return next;
}

const each = (hooks = [], name, call) => {
  for (const h of hooks) {
    if (!h[name]) continue;
    try { call(h); } catch (err) { report(err); }
  }
};

export const start = (hooks, ctl) => each(hooks, 'start', h => h.start(ctl));
export const commit = (hooks, state, prev, ctl) => each(hooks, 'commit', h => h.commit(state, prev, ctl));
