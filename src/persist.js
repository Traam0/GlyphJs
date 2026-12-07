const pickFrom = (s, keys) => (keys ? Object.fromEntries(keys.filter(k => k in s).map(k => [k, s[k]])) : s);
const same = (a, b, keys) => (keys ? keys.every(k => Object.is(a[k], b[k])) : a === b);

/**
 * @param backend `local`, `cookie`, `idb` or your own `{ get, set, remove }`
 * @param opts.key storage key, or `ctl => key` for per-instance keys (default `glyph:<name>`)
 * @param opts.pick top-level fields to save; default: the whole state
 */
export function persist(backend, { key, pick } = {}) {
  const keyOf = ctl => (typeof key === 'function' ? key(ctl) : key ?? `glyph:${ctl.name}`);
  const restore = (ctl, saved) => {
    if (saved && typeof saved === 'object' && !ctl.signal.aborted) ctl.update(s => ({ ...s, ...pickFrom(saved, pick) }));
  };
  return Object.freeze({
    start(ctl) {
      const saved = backend.get(keyOf(ctl));
      typeof saved?.then === 'function' ? saved.then(v => restore(ctl, v), () => {}) : restore(ctl, saved);
    },
    commit(state, prev, ctl) {
      if (!same(state, prev, pick)) backend.set(keyOf(ctl), pickFrom(state, pick));
    },
  });
}

const attempt = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

/** localStorage, as JSON. Synchronous: restores before the first render. */
export const local = Object.freeze({
  get: k => attempt(() => { const v = localStorage.getItem(k); return v == null ? undefined : JSON.parse(v); }),
  set: (k, v) => attempt(() => localStorage.setItem(k, JSON.stringify(v))),
  remove: k => attempt(() => localStorage.removeItem(k)),
});

/**
 * A cookie, as URI-encoded JSON (path=/, one year, SameSite=Lax). Sent to the
 * server with every request, so the server can render the saved state;
 * keep it small (browsers cap cookies near 4 KB).
 */
export const cookie = Object.freeze({
  get: k => attempt(() => {
    const name = encodeURIComponent(k) + '=';
    const c = document.cookie.split('; ').find(p => p.startsWith(name));
    return c ? JSON.parse(decodeURIComponent(c.slice(name.length))) : undefined;
  }),
  set: (k, v) => attempt(() => { document.cookie = `${encodeURIComponent(k)}=${encodeURIComponent(JSON.stringify(v))}; path=/; max-age=31536000; SameSite=Lax`; }),
  remove: k => attempt(() => { document.cookie = `${encodeURIComponent(k)}=; path=/; max-age=0`; }),
});

/** IndexedDB (database `glyph`, object store `state`). Asynchronous: restores shortly after mount. */
let db;
const open = () => (db ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('glyph', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('state');
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
const request = (mode, fn) => open().then(d => new Promise((resolve, reject) => {
  const q = fn(d.transaction('state', mode).objectStore('state'));
  q.onsuccess = () => resolve(q.result);
  q.onerror = () => reject(q.error);
})).catch(() => undefined);

export const idb = Object.freeze({
  get: k => request('readonly', s => s.get(k)),
  set: (k, v) => request('readwrite', s => s.put(v, k)),
  remove: k => request('readwrite', s => s.delete(k)),
});
