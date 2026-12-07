const toPath = p => (Array.isArray(p) ? p : p === '' || p == null ? [] : String(p).split('.'));
const copy = o => (Array.isArray(o) ? [...o] : { ...o });

/** Read the value at `path`. */
export const get = (obj, path) => toPath(path).reduce((o, k) => o?.[k], obj);

/** Replace the value at `path` with `fn(current)`. Creates missing objects/arrays. */
export function update(obj, path, fn) {
  const keys = toPath(path);
  const go = (o, i) => {
    if (i === keys.length) return fn(o);
    const k = keys[i];
    const v = go(o?.[k], i + 1);
    if (o != null && Object.is(o[k], v)) return o;
    const c = o == null ? (/^\d+$/.test(k) ? [] : {}) : copy(o);
    c[k] = v;
    return c;
  };
  return go(obj, 0);
}

/** Set the value at `path`. */
export const set = (obj, path, value) => update(obj, path, () => value);

/** Shallow-merge `part` into the object at `path`. */
export const merge = (obj, path, part) =>
  update(obj, path, cur => (Object.keys(part).every(k => Object.is(cur?.[k], part[k])) ? cur : { ...cur, ...part }));

/** Append items to the array at `path`. */
export const push = (obj, path, ...items) => (items.length ? update(obj, path, a => [...(a ?? []), ...items]) : obj);

/** Remove items from the array at `path`, by index or by predicate `(item, i) => boolean`. */
export const remove = (obj, path, which) =>
  update(obj, path, a => {
    const next = (a ?? []).filter((x, i) => (typeof which === 'function' ? !which(x, i) : i !== which));
    return next.length === (a ?? []).length ? a : next;
  });

/** Flip the boolean at `path`. */
export const toggle = (obj, path) => update(obj, path, v => !v);
