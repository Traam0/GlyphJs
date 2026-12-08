import { get, set } from './helpers.js';
import { raws, freeze } from './core/state.js';
import { hooksOf, ownedKeys, start as startAll, commit as commitAll } from './core/middleware.js';

const unwrap = v => raws.get(v) ?? v;

const pathText = path => (Array.isArray(path) ? path.join('.') : String(path));

const failure = (checks, value, state) => {
  for (const check of checks) {
    const res = check(value, state);
    if (res === true || res === undefined) continue;
    return typeof res === 'string' && res ? res : 'Invalid';
  }
  return undefined;
};

const errorsOf = (rules, state) =>
  Object.fromEntries(
    Object.entries(rules)
      .map(([path, checks]) => [path, failure([].concat(checks), get(state, path), state)])
      .filter(([, message]) => message !== undefined),
  );

const sameErrors = (a, b) => {
  const x = unwrap(a);
  if (x === null || typeof x !== 'object') return false;
  const keys = Object.keys(x);
  return keys.length === Object.keys(b).length && keys.every(k => x[k] === b[k]);
};

/**
 * Validate fields on every update. `rules` maps a field path to a check or an
 * array of checks `(value, state) => true | undefined | string | false`; a
 * string is the error message and `false` means `'Invalid'`. The first failing
 * check of a field wins. Writes `{ [path]: message }` for failing fields to
 * `options.into` (default `'errors'`) and a boolean to `options.valid`
 * (default `'valid'`, `false` to skip). Never rejects an update.
 * @param {Record<string, Function | Function[]>} rules
 * @param {{ into?: string, valid?: string | false }} [options]
 */
export function validate(rules, { into = 'errors', valid = 'valid' } = {}) {
  const withErrors = state => { 
    const errors = errorsOf(rules, state);
    const ok = Object.keys(errors).length === 0;
    return sameErrors(state[into], errors) && (valid === false || state[valid] === ok)
      ? state
      : { ...state, [into]: errors, ...(valid === false ? {} : { [valid]: ok }) };
  };
  return Object.freeze({
    update: withErrors,
    start: ctl => ctl.update(withErrors),
  });
}

/**
 * Reject an update when `when(next, prev, event, key)` is truthy. The update's
 * messages and task are dropped, as for any rejection.
 * @param {(next: any, prev: any, event: any, key: string) => unknown} when
 */
export function reject(when) {
  if (typeof when !== 'function') throw new Error('[glyph] reject(when): when must be a function');
  return (next, prev, event, key) => (when(next, prev, event, key) ? prev : next);
}

const changesOf = (next, prev) =>
  Object.fromEntries(
    [...new Set([...Object.keys(next), ...Object.keys(prev)])]
      .filter(k => !Object.is(next[k], prev[k]))
      .map(k => [k, [prev[k], next[k]]]),
  );

/**
 * Log one line per update with its verdict (`rejected`, `no change` or
 * `changed`) and the top-level fields that changed. Never alters the decision
 * and never throws. Put it last to see the final verdict of the hooks before
 * it, first to see the reducer's raw output.
 * @param {{ label?: string, filter?: (key: string, event: any) => boolean, logger?: { log: Function } }} [options]
 */
export function log({ label, filter, logger = console } = {}) {
  const shown = { label: label ?? 'unnamed' };
  return Object.freeze({
    start(ctl) {
      if (label === undefined) shown.label = ctl.name;
    },
    update(next, prev, event, key) {
      try {
        if (filter && filter(key, event) === false) return next;
        const a = unwrap(next);
        const b = unwrap(prev);
        const line = verdict => `[glyph] ${shown.label} ${key} ${verdict}`;
        if (a === b) {
          logger.log(line('rejected'));
        } else {
          const changes = changesOf(a, b);
          Object.keys(changes).length ? logger.log(line('changed'), changes) : logger.log(line('no change'));
        }
      } catch {
        return next;
      }
      return next;
    },
  });
}

const isPlain = v => {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const runHooks = (hooks, value, prev, event, key, where) => {
  const rejected = unwrap(prev);
  let current = value;
  for (const h of hooks) {
    if (!h.update) continue;
    const out = h.update(current, prev, event, key);
    if (out === undefined) {
      throw new Error(`[glyph] ${where}: middleware returned undefined; return next (approve), prev (reject) or a new state`);
    }
    if (unwrap(out) === rejected) return { rejected: true, value: prev };
    current = freeze(out);
  }
  return { rejected: false, value: current };
};

/**
 * Scope middleware to one branch of the state. Inner `update` hooks see only
 * the branch at `path`; rejecting inside rejects the whole update. Inner
 * `start` and `commit` hooks get a ctl named `<name>:<path>` whose `update`
 * changes only the branch. Inner hooks run only when the branch changed, or
 * when the key is one of the inner entries' owned `keys`.
 * @param {string | ReadonlyArray<string | number>} path
 * @param {...any} entries middleware entries (functions or `{ keys, update, start, commit }`)
 */
export function slice(path, ...entries) {
  if (Array.isArray(path) ? path.length === 0 : path == null || path === '') {
    throw new Error('[glyph] slice(path): path must name a field');
  }
  const hooks = hooksOf({ middleware: entries });
  const owned = ownedKeys(hooks);
  const text = pathText(path);
  const scoped = ctl => Object.freeze({
    name: `${ctl.name}:${text}`,
    props: ctl.props,
    signal: ctl.signal,
    update: fn => ctl.update(s => set(unwrap(s), path, fn(get(unwrap(s), path)))),
  });

  return Object.freeze({
    keys: [...owned],
    update(next, prev, event, key) {
      const subNext = get(next, path);
      const subPrev = get(prev, path);
      if (unwrap(subNext) === unwrap(subPrev) && !owned.has(key)) return next;
      const out = runHooks(hooks, subNext, subPrev, event, key, `slice "${text}"`);
      if (out.rejected) return prev;
      return unwrap(out.value) === unwrap(subNext) ? next : set(unwrap(next), path, out.value);
    },
    start: ctl => startAll(hooks, scoped(ctl)),
    commit: (state, prev, ctl) => commitAll(hooks, get(state, path), get(prev, path), scoped(ctl)),
  });
}

/**
 * Run middleware only for the updates where `test(next, prev, event, key)` is
 * truthy; other updates pass through approved. Inner `update` hooks run in
 * order, and an inner rejection rejects the whole update. Inner `start` and
 * `commit` hooks always run. The returned `keys` are the inner entries' owned
 * keys.
 * @param {(next: any, prev: any, event: any, key: string) => unknown} test
 * @param {...any} entries middleware entries (functions or `{ keys, update, start, commit }`)
 */
export function when(test, ...entries) {
  if (typeof test !== 'function') throw new Error('[glyph] when(test): test must be a function returning a truthy value to run the entries');
  const hooks = hooksOf({ middleware: entries });
  return Object.freeze({
    keys: [...ownedKeys(hooks)],
    update(next, prev, event, key) {
      if (!test(next, prev, event, key)) return next;
      const out = runHooks(hooks, next, prev, event, key, `when "${key}"`);
      if (out.rejected) return prev;
      return unwrap(out.value) === unwrap(next) ? next : out.value;
    },
    start: ctl => startAll(hooks, ctl),
    commit: (state, prev, ctl) => commitAll(hooks, state, prev, ctl),
  });
}

const keyList = (keys, factory) => {
  const list = [].concat(keys);
  if (!list.length || !list.every(k => typeof k === 'string' && k)) {
    throw new Error(`[glyph] ${factory}(keys): keys must be an event key or a non-empty array of event keys; got ${JSON.stringify(keys)}`);
  }
  return list;
};

/**
 * Run middleware only for updates whose event key is listed. `keys` is one
 * key or an array of keys. Built on `when`.
 * @param {string | string[]} keys
 * @param {...any} entries middleware entries
 */
export function only(keys, ...entries) {
  const list = keyList(keys, 'only');
  return when((next, prev, event, key) => list.includes(key), ...entries);
}

/**
 * Run middleware for every update except those whose event key is listed.
 * `keys` is one key or an array of keys. Built on `when`.
 * @param {string | string[]} keys
 * @param {...any} entries middleware entries
 */
export function except(keys, ...entries) {
  const list = keyList(keys, 'except');
  return when((next, prev, event, key) => !list.includes(key), ...entries);
}

const sameShallow = (a, b) => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  if (isPlain(a) && isPlain(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && Object.is(a[k], b[k]));
  }
  return false;
};

/**
 * Write computed top-level fields after every update and once on mount.
 * `fields` maps a field name to `state => value`, computed in object order;
 * each function sees the fields derived before it. A value that is
 * `Object.is` equal, or a shallow-equal array or plain object, keeps the
 * current value, and when nothing changes the state itself is returned. Never
 * rejects. Put it before `validate` if rules read derived fields.
 * @param {Record<string, (state: any) => any>} fields
 */
export function derive(fields) {
  if (!isPlain(fields)) throw new Error('[glyph] derive(fields): fields must be an object mapping a field name to a function');
  const entries = Object.entries(fields);
  for (const [name, fn] of entries) {
    if (typeof fn !== 'function') throw new Error(`[glyph] derive(fields): "${name}" must be a function of the state; got ${typeof fn}`);
  }
  const withDerived = state => {
    const raw = unwrap(state);
    const out = entries.reduce((acc, [name, fn]) => {
      const value = fn(acc);
      return sameShallow(acc[name], value) && Object.hasOwn(acc, name) ? acc : { ...acc, [name]: value };
    }, raw);
    return out === raw ? state : out;
  };
  return Object.freeze({
    update: withDerived,
    start: ctl => ctl.update(withDerived),
  });
}

/**
 * Restrict a field to listed transitions. `transitions` maps a current value
 * to the array of values it may change to; a value missing from the map may
 * not change at all. An update that changes `options.field` (a dot path,
 * default `'status'`) to an unlisted value is rejected. To let some events
 * bypass the guard, wrap it in `except`.
 * @param {Record<string, any[]>} transitions
 * @param {{ field?: string }} [options]
 */
export function allow(transitions, { field = 'status' } = {}) {
  if (!isPlain(transitions)) throw new Error('[glyph] allow(transitions): transitions must be an object mapping a value to an array of allowed values');
  for (const [from, to] of Object.entries(transitions)) {
    if (!Array.isArray(to)) throw new Error(`[glyph] allow(transitions): "${from}" must be an array of allowed values; got ${typeof to}`);
  }
  return (next, prev) => {
    const to = unwrap(get(next, field));
    const from = unwrap(get(prev, field));
    return Object.is(to, from) || (Object.hasOwn(transitions, from) && transitions[from].includes(to)) ? next : prev;
  };
}

const keysList = (value, name) => {
  const list = [].concat(value);
  if (!list.every(k => typeof k === 'string' && k)) {
    throw new Error(`[glyph] history(options): ${name} must be an event key or an array of event keys; got ${JSON.stringify(value)}`);
  }
  return list;
};

const without = (state, field) => {
  const { [field]: dropped, ...rest } = unwrap(state);
  return rest;
};

const sameValues = (a, b) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && Object.is(a[k], b[k]));
};

/**
 * Undo and redo owned by middleware; reducers know nothing about it. Keeps
 * `{ past, future }` in the top-level `field` (default `'history'`), where
 * each snapshot is the state without that field. The `undo` and `redo` event
 * keys (default `'undo'` and `'redo'`, one key or an array) need no reducer.
 * Changes under `'#update'` and under `skip` keys apply without an undo step.
 * `limit` (default 50) caps `past`. Put it after hooks that may reject, so a
 * rejected change never becomes an undo step.
 * @param {{ undo?: string | string[], redo?: string | string[], limit?: number, field?: string, skip?: string[] }} [options]
 */
export function history({ undo = 'undo', redo = 'redo', limit = 50, field = 'history', skip = [] } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`[glyph] history(options): limit must be a positive integer; got ${limit}`);
  const undoKeys = keysList(undo, 'undo');
  const redoKeys = keysList(redo, 'redo');
  const skipKeys = keysList(skip, 'skip');
  const snapshot = state => freeze(without(state, field));
  const carry = (next, prev) => {
    const nxt = unwrap(next);
    const old = unwrap(prev)[field];
    return nxt[field] !== undefined || old === undefined ? next : { ...nxt, [field]: old };
  };

  return Object.freeze({
    keys: [...undoKeys, ...redoKeys],
    start: ctl => ctl.update(s => (s[field] ? s : { ...unwrap(s), [field]: { past: [], future: [] } })),
    update(next, prev, event, key) {
      const cur = unwrap(prev);
      const { past = [], future = [] } = cur[field] ?? {};
      if (undoKeys.includes(key)) {
        return past.length
          ? { ...past[past.length - 1], [field]: { past: past.slice(0, -1), future: [snapshot(cur), ...future] } }
          : prev;
      }
      if (redoKeys.includes(key)) {
        return future.length
          ? { ...future[0], [field]: { past: [...past, snapshot(cur)].slice(-limit), future: future.slice(1) } }
          : prev;
      }
      if (key === '#update' || skipKeys.includes(key)) return carry(next, prev);
      if (sameValues(without(next, field), without(cur, field))) return carry(next, prev);
      return { ...unwrap(next), [field]: { past: [...past, snapshot(cur)].slice(-limit), future: [] } };
    },
  });
}
