import { get, set } from './helpers.js';
import { raws, freeze } from './core/state.js';
import { hooksOf, start as startAll, commit as commitAll } from './core/middleware.js';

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

/**
 * Scope middleware to one branch of the state. Inner `update` hooks see only
 * the branch at `path`; rejecting inside rejects the whole update. Inner
 * `start` and `commit` hooks get a ctl named `<name>:<path>` whose `update`
 * changes only the branch.
 * @param {string | ReadonlyArray<string | number>} path
 * @param {...any} entries middleware entries (functions or `{ update, start, commit }`)
 */
export function slice(path, ...entries) {
  if (Array.isArray(path) ? path.length === 0 : path == null || path === '') {
    throw new Error('[glyph] slice(path): path must name a field');
  }
  const hooks = hooksOf({ middleware: entries });
  const text = pathText(path);
  const scoped = ctl => Object.freeze({
    name: `${ctl.name}:${text}`,
    props: ctl.props,
    signal: ctl.signal,
    update: fn => ctl.update(s => set(unwrap(s), path, fn(get(unwrap(s), path)))),
  });

  return Object.freeze({
    update(next, prev, event, key) {
      const subNext = get(next, path);
      const subPrev = get(prev, path);
      if (unwrap(subNext) === unwrap(subPrev)) return next;
      let branch = subNext;
      for (const h of hooks) {
        if (!h.update) continue;
        const out = h.update(branch, subPrev, event, key);
        if (out === undefined) {
          throw new Error(`[glyph] slice "${text}": middleware returned undefined; return next (approve), prev (reject) or a new state`);
        }
        if (unwrap(out) === unwrap(subPrev)) return prev;
        branch = freeze(out);
      }
      return unwrap(branch) === unwrap(subNext) ? next : set(unwrap(next), path, branch);
    },
    start: ctl => startAll(hooks, scoped(ctl)),
    commit: (state, prev, ctl) => commitAll(hooks, get(state, path), get(prev, path), scoped(ctl)),
  });
}
