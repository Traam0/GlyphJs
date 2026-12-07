const held = new Map();
export const hooks = { wake: () => {} };

/** Queue `fn(scope)` for when `el` mounts, and ask for it to load now. */
export function hold(el, fn) {
  if (!held.has(el)) held.set(el, []);
  held.get(el).push(fn);
  hooks.wake(el);
}

export function release(el, scope) {
  const fns = held.get(el);
  held.delete(el);
  fns?.forEach(fn => fn(scope));
}

export const drop = el => held.delete(el);

/** A replayable copy of a DOM event; values are read again at replay time. */
export const record = e => ({ type: e.type, target: e.target, key: e.key, detail: e.detail, preventDefault() {} });

/**
 * Capture early events on the document. `pendingFor(target)` lists unmounted
 * scope roots around the target; `replay(scope, rec)` runs a record and
 * returns how many keys it matched.
 */
export function capture(doc, types, pendingFor, replay, signal) {
  for (const type of types) {
    doc.addEventListener(type, e => {
      const els = pendingFor(e.target);
      if (!els.length) return;
      if (type === 'submit') e.preventDefault();
      const rec = record(e);
      let matched = 0, left = els.length;
      for (const el of els) {
        hold(el, scope => {
          matched += replay(scope, rec);
          if (!--left && !matched && type === 'submit') rec.target.requestSubmit?.();
        });
      }
    }, { capture: true, signal });
  }
}
