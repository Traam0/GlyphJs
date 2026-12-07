import { proxy, changed, prune, OWN } from './track.js';
import { applyPatch } from './patch.js';
import { report } from './state.js';

const dirty = new Set();
let queued = false;

/** Debug counters: view runs per `component.ref`, and running tasks. */
export const stats = { views: {}, tasks: 0 };

/** Render a scope once at the end of the current microtask, however many state changes. */
export function schedule(scope) {
  dirty.add(scope);
  if (queued) return;
  queued = true;
  queueMicrotask(flush);
}

function flush() {
  queued = false;
  const list = [...dirty];
  dirty.clear();
  for (const s of list) if (s.alive) render(s);
}

export function render(scope) {
  const { ctx } = scope;
  const src = { [OWN]: scope.state };
  for (const n in scope.stores) src[n] = scope.stores[n].state;
  const prev = scope.resync ? null : scope.rendered;
  scope.rendered = src;
  scope.resync = false;
  const stores = Object.freeze(Object.fromEntries(Object.keys(scope.stores).map(n => [n, proxy(ctx, src[n], n)])));

  for (const [ref, view] of Object.entries(scope.mod.view ?? {})) {
    if (prev && !changed(scope.deps[ref], prev, src)) continue;
    const el = scope.refs[ref];
    if (!el) {
      scope.warned ??= new Set();
      if (!scope.warned.has(ref)) {
        scope.warned.add(ref);
        report(new Error(`[glyph] ${scope.name}: view "${ref}" has no data-ref="${ref}" element in this scope; add one or remove the view`));
      }
      continue;
    }
    const reads = (ctx.deps = new Set());
    const whole = (ctx.whole = new Set());
    const id = `${scope.name}.${ref}`;
    stats.views[id] = (stats.views[id] ?? 0) + 1;
    try {
      const patch = view(proxy(ctx, src[OWN], OWN), stores);
      if (patch) scope.last[ref] = applyPatch(scope.root, el, patch, scope.last[ref]);
    } catch (err) {
      report(err.message?.startsWith('[glyph]') ? err : new Error(`[glyph] ${scope.name}: view "${ref}": ${err.message}`, { cause: err }));
    } finally {
      ctx.deps = ctx.whole = null;
      scope.deps[ref] = prune(reads, whole);
    }
  }
}
