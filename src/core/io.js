/**
 * The only door to side effects. Everything stops when `signal` aborts
 * (task superseded or scope unmounted). `env` is injectable for tests.
 */
export function makeIo(signal, deliver, env = globalThis) {
  const live = fn => (...a) => { if (!signal.aborted) fn(...a); };
  const attempt = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  return Object.freeze({
    signal,
    emit: live((emit, detail) => deliver({ emit, detail })),
    send: live((send, event, detail) => deliver({ send, event, detail })),
    dispatch: live((dispatch, detail) => deliver({ dispatch, detail })),
    fetch: (input, init) => env.fetch(input, { ...init, signal }),
    storage: Object.freeze({
      get: (key, fallback) => attempt(() => { const v = env.localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }, fallback),
      set: (key, value) => attempt(() => (env.localStorage.setItem(key, JSON.stringify(value)), true), false),
      remove: key => attempt(() => (env.localStorage.removeItem(key), true), false),
    }),
    clipboard: Object.freeze({
      async write(text) {
        try { await env.navigator.clipboard.writeText(text); return { ok: true }; } catch (error) { return { ok: false, error }; }
      },
    }),
    timer: Object.freeze({
      delay: ms => new Promise((resolve, reject) => {
        if (signal.aborted) return reject(signal.reason);
        const id = env.setTimeout(resolve, ms);
        signal.addEventListener('abort', () => { env.clearTimeout(id); reject(signal.reason); }, { once: true });
      }),
      every(ms, fn) {
        const id = env.setInterval(fn, ms);
        const stop = () => env.clearInterval(id);
        signal.addEventListener('abort', stop, { once: true });
        return stop;
      },
    }),
  });
}
