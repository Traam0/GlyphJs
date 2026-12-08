import { freeze } from './state.js';
import { hooksOf, ownedKeys } from './middleware.js';

/**
 * Event key syntax (provisional, isolated here):
 *   'click@inc'      DOM event `click` on this scope's ref `inc`
 *   'cart/added'     event `added` handled by store `cart`
 *   'mount'/'unmount' lifecycle
 *   anything else    event of that type reaching the scope root
 *                    (including `child:event` CustomEvents and own io.emit)
 */
export function parseKey(key) {
  if (key === 'mount' || key === 'unmount') return { life: key };
  const at = key.indexOf('@');
  if (at > 0) return { type: key.slice(0, at), ref: key.slice(at + 1) };
  const slash = key.indexOf('/');
  if (slash > 0) return { store: key.slice(0, slash), type: key.slice(slash + 1) };
  return { type: key };
}

export const keysOf = mod => new Set([...Object.keys(mod.on ?? {}), ...Object.keys(mod.tasks ?? {}), ...ownedKeys(hooksOf(mod))]);

/** Which scope root owns `el`? A child scope's root (data-c + data-ref) belongs to its parent. */
export const owner = el => (el.hasAttribute('data-c') ? el.parentElement : el)?.closest('[data-c]') ?? null;

/** Snapshot for events that do not come from the DOM (send, store, lifecycle). */
export const synthetic = (type, detail) => Object.freeze({ type, detail: freeze(detail) });

/**
 * Frozen snapshot handed to reducers instead of the live event, so reducers
 * cannot touch the DOM or call preventDefault.
 */
export function snapshot(e, root, refEl, ref) {
  const t = e.target, src = refEl ?? t;
  const item = (refEl ?? t)?.closest?.('[data-key]');
  return Object.freeze({
    type: e.type,
    detail: freeze(e.detail),
    key: e.key,
    value: src?.value,
    checked: src?.checked,
    dataset: Object.freeze({ ...src?.dataset }),
    targetRef: ref,
    itemKey: item && item !== root && root.contains(item) ? item.dataset.key : undefined,
    form: t?.tagName === 'FORM' ? Object.freeze(Object.fromEntries(new FormData(t))) : undefined,
  });
}

/** One capturing listener per event type on the scope root; capture also sees focus/blur. */
export function bind(scope, onMatch) {
  const types = (scope.types = new Map());
  for (const key of keysOf(scope.mod)) {
    const k = parseKey(key);
    if (k.life || k.store) continue;
    if (!types.has(k.type)) types.set(k.type, []);
    types.get(k.type).push({ key, ref: k.ref });
  }
  for (const type of types.keys()) {
    scope.root.addEventListener(type, e => handle(scope, e, onMatch), { capture: true, signal: scope.signal });
  }
}

/** Match an event (live or replayed record) against the scope's keys. Returns match count. */
export function handle(scope, e, onMatch) {
  const entries = scope.types?.get(e.type);
  if (!entries) return 0;
  const refs = new Map();
  for (let el = e.target; el?.dataset; el = el.parentElement) {
    const r = el.dataset.ref;
    if (r && !refs.has(r) && owner(el) === scope.root) refs.set(r, el);
    if (el === scope.root) break;
  }
  const prevent = scope.mod.prevent ?? [];
  let n = 0;
  for (const { key, ref } of entries) {
    if (ref && !refs.has(ref)) continue;
    n++;
    if (prevent.includes(key) || prevent.includes(e.type)) e.preventDefault();
    onMatch(scope, key, snapshot(e, scope.root, refs.get(ref), ref));
  }
  return n;
}
