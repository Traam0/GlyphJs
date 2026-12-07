export const raws = new WeakMap();

export const isObj = v => v !== null && typeof v === 'object';

/** Deep-freeze `v`, replacing any state proxies with their real objects. */
export function freeze(v) {
  if (!isObj(v)) return v;
  const real = raws.get(v);
  if (real) return real;
  if (Object.isFrozen(v) || ArrayBuffer.isView(v)) return v;
  for (const k of Reflect.ownKeys(v)) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if ('value' in d) {
      const c = freeze(d.value);
      if (c !== d.value) v[k] = c;
    }
  }
  return Object.freeze(v);
}

export const report = err => (globalThis.reportError ?? console.error)(err);
