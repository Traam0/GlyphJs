import { freeze, report } from './state.js';
import { guardCtx } from './track.js';
import { bind, handle, owner, synthetic } from './event.js';
import { enqueue, run, scopes, deliver } from './dispatch.js';
import { schedule, stats } from './render.js';
import { useStore } from './store.js';
import { createRunner } from './task.js';
import { makeIo } from './io.js';
import { release } from './replay.js';
import { hooksOf, start } from './middleware.js';

const toQueue = (scope, key, ev) => enqueue({ scope, key, ev });

/**
 * What impure middleware hooks get. `update(fn)` queues `fn(state) → state`
 * as an internal update: it still passes through the `update` hooks, so
 * restored data is validated like any other change.
 */
const ctlFor = (name, props, signal, update) => Object.freeze({ name, props, signal, update });

/** Refs that belong to `root`: not inside a nested scope, not inside a list item. */
function collectRefs(root) {
  const refs = {};
  for (const el of root.querySelectorAll('[data-ref]')) {
    const item = el.closest('[data-key]');
    if (owner(el) !== root || (item && item !== root && root.contains(item))) continue;
    refs[el.dataset.ref] ??= el;
  }
  return Object.freeze(refs);
}

export function mount(root, mod) {
  if (scopes.has(root)) return scopes.get(root);
  const name = root.dataset.c;
  const ctl = new AbortController();
  const scope = {
    name, root, mod, alive: true, ctl, signal: ctl.signal,
    refs: collectRefs(root), ctx: guardCtx(name),
    stores: {}, last: {}, deps: {}, rendered: null,
  };
  const { c, load, ref, ...props } = root.dataset;
  scope.props = Object.freeze(props);
  try {
    scope.state = freeze(mod.init ? mod.init({ root, refs: scope.refs, props: scope.props }) : {});
  } catch (err) {
    report(new Error(`[glyph] ${name}: init failed: ${err.message}`, { cause: err }));
    return null;
  }
  for (const m of mod.uses ?? []) {
    const st = useStore(m);
    st.subs.add(scope);
    scope.stores[st.name] = st;
    if (st.fresh) {
      st.fresh = false;
      st.mwCtl = ctlFor(st.name, {}, new AbortController().signal, fn => enqueue({ store: st, key: '#update', ev: synthetic('#update'), reducer: fn }));
      start(st.mw, st.mwCtl);
    }
  }
  scope.mw = hooksOf(mod);
  scope.mwCtl = ctlFor(name, scope.props, ctl.signal, fn => enqueue({ scope, key: '#update', ev: synthetic('#update'), reducer: fn }));
  scope.task = createRunner(
    ctl.signal,
    signal => makeIo(signal, m => deliver(scope, m)),
    (err, key) => report(new Error(`[glyph] ${name}: task "${key}" failed: ${err?.message ?? err}`, { cause: err })),
    stats,
    globalThis,
    name,
  );
  bind(scope, toQueue);
  scopes.set(root, scope);
  schedule(scope);
  start(scope.mw, scope.mwCtl);
  enqueue({ scope, key: 'mount', ev: synthetic('mount') });
  release(root, scope);
  return scope;
}

/** Replay a held DOM event record against a freshly mounted scope. */
export const replayDom = (scope, rec) => handle(scope, rec, toQueue);

export function unmount(root) {
  const scope = scopes.get(root);
  if (!scope) return;
  run({ scope, key: 'unmount', ev: synthetic('unmount') });
  scopes.delete(root);
  scope.alive = false;
  scope.ctl.abort();
  scope.ctx.alive = false;
  for (const n in scope.stores) scope.stores[n].subs.delete(scope);
}
