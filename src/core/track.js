import { raws, isObj } from './state.js';

export const SEP = '\x1f';
export const OWN = '~';

/** Per-scope proxy context. `deps` is a Set only while a view is running. */
export const guardCtx = name => ({ name, alive: true, deps: null, whole: null, cache: new WeakMap() });

const pretty = path => path.split(SEP).map((k, i) => (i === 0 && k === OWN ? 'state' : k)).join('.');

const plain = v => {
  if (Array.isArray(v)) return true;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/**
 * Read-only, read-tracking view of frozen state. The proxy target is an empty
 * shadow, not the frozen object itself: proxy invariants would otherwise force
 * `get` to return the raw (unguarded, untracked) child objects.
 */
export function proxy(ctx, real, path) {
  if (!isObj(real) || !plain(real)) return real;
  let byPath = ctx.cache.get(real);
  if (!byPath) ctx.cache.set(real, (byPath = new Map()));
  let p = byPath.get(path);
  if (p) return p;

  const sub = k => path + SEP + String(k);
  const live = () => {
    if (!ctx.alive) throw new Error(`[glyph] ${ctx.name}: state read after the component unmounted; stop async work when io.signal aborts`);
  };
  const deny = k => {
    throw new Error(`[glyph] ${ctx.name}: cannot change ${pretty(k === undefined ? path : sub(k))}; state is immutable, return a new object from the reducer instead`);
  };

  p = new Proxy(Array.isArray(real) ? [] : Object.create(Object.getPrototypeOf(real)), {
    get(_, k) {
      live();
      const v = Reflect.get(real, k);
      if (typeof k === 'symbol' || typeof v === 'function') return v;
      ctx.deps?.add(sub(k));
      return proxy(ctx, v, sub(k));
    },
    has(_, k) {
      live();
      if (typeof k !== 'symbol') ctx.deps?.add(sub(k));
      return k in real;
    },
    ownKeys() {
      live();
      ctx.whole?.add(path);
      return Reflect.ownKeys(real);
    },
    getOwnPropertyDescriptor(_, k) {
      live();
      const d = Reflect.getOwnPropertyDescriptor(real, k);
      if (!d) return undefined;
      if (k === 'length' && Array.isArray(real)) return { value: real.length, writable: true, enumerable: false, configurable: false };
      return { value: proxy(ctx, d.value, sub(k)), writable: true, enumerable: d.enumerable, configurable: true };
    },
    set: (_, k) => deny(k),
    deleteProperty: (_, k) => deny(k),
    defineProperty: (_, k) => deny(k),
    setPrototypeOf: () => deny(),
    preventExtensions: () => deny(),
  });
  raws.set(p, real);
  byPath.set(path, p);
  return p;
}

/**
 * Keep only the deepest paths read (reading `user.name` also reads `user`, but
 * only `user.name` matters), plus paths whose keys were enumerated.
 */
export function prune(reads, whole = []) {
  const sorted = [...reads].sort();
  const out = new Set(whole);
  sorted.forEach((r, i) => {
    if (!sorted[i + 1]?.startsWith(r + SEP)) out.add(r);
  });
  return [...out];
}

/** Did any dependency path change between two source maps? Reference equality only. */
export function changed(deps, a, b) {
  if (!deps) return true;
  for (const d of deps) {
    let x = a, y = b;
    for (const k of d.split(SEP)) {
      if (x === y) break;
      x = x?.[k];
      y = y?.[k];
    }
    if (x !== y) return true;
  }
  return false;
}
