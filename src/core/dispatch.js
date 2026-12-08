import { freeze, report } from './state.js';
import { proxy, OWN } from './track.js';
import { schedule } from './render.js';
import { getStore, storeEvent } from './store.js';
import { synthetic } from './event.js';
import { hold } from './replay.js';
import { pipe, commit, ownedKeys } from './middleware.js';

/** Mounted scopes by root element. */
export const scopes = new Map();

const queue = [];
let busy = false;

/**
 * Run-to-completion: every job (reducer + its messages + task start) finishes
 * before the next starts; jobs enqueued meanwhile wait their turn.
 */
export function enqueue(job) {
  queue.push(job);
  if (busy) return;
  busy = true;
  try {
    while (queue.length) run(queue.shift());
  } finally {
    busy = false;
  }
}

/**
 * A reducer returns `next` or `[next, ...messages]`. A top-level array state
 * cannot be told apart from a tuple, so array results only count as tuples
 * when the previous state was not an array.
 */
export function normalize(res, prev, where) {
  const tuple = Array.isArray(res) && !Array.isArray(prev);
  const state = tuple ? res[0] : res;
  if (state === undefined) throw new Error(`[glyph] ${where}: reducer returned undefined; return the next state or [state, ...messages]`);
  const messages = tuple ? res.slice(1) : [];
  for (const m of messages) {
    if (!m || !(m.emit || m.send || m.dispatch)) {
      throw new Error(`[glyph] ${where}: unknown message ${JSON.stringify(m)}; use { emit }, { send, event } or { dispatch }`);
    }
    if (m.send) refsOf(m.send, where);
  }
  return { state, messages };
}

/**
 * The refs a `send` names: one string or an array of strings, duplicates
 * removed (first occurrence wins).
 */
export function refsOf(send, where) {
  const list = Array.isArray(send) ? send : [send];
  if (!list.every(r => typeof r === 'string' && r)) {
    throw new Error(`[glyph] ${where}: send must be a ref name or an array of ref names; got ${JSON.stringify(send)}`);
  }
  return [...new Set(list)];
}

/** Classify a message: 'emit' | 'send' | 'dispatch'. */
export const kindOf = m => (m.emit ? 'emit' : m.send ? 'send' : 'dispatch');

export function run(job) {
  try {
    job.store ? runStore(job) : runScope(job);
  } catch (err) {
    report(err);
  }
}

const same = s => s;

/**
 * Reducer result → middleware → commit. Returns the messages to deliver, or
 * null when middleware rejected the update (its messages and task are dropped).
 * `job.reducer` is an internal update from a middleware's `ctl.update`.
 */
function reduce(target, job, where, onChange) {
  const owned = ownedKeys(target.mw).has(job.key);
  const r = job.reducer ?? target.mod.on?.[job.key] ?? (owned ? same : undefined);
  if (!r) return [];
  const wrap = s => proxy(target.ctx, s, OWN);
  const prev = target.state;
  const { state, messages } = normalize(r(wrap(prev), job.ev), prev, where);
  const wanted = freeze(state);
  const next = wanted === prev && !owned ? prev : pipe(target.mw, wanted, prev, job.ev, job.key, wrap, where);
  if (next !== wanted) target.resync = true;
  if (next !== prev) {
    target.state = next;
    onChange();
    commit(target.mw, next, prev, target.mwCtl);
  } else if (wanted !== prev) {
    onChange();
    return null;
  }
  return messages;
}

function runScope(job) {
  const { scope, key, ev } = job;
  if (!scope.alive) return;
  const messages = reduce(scope, job, `${scope.name} "${key}"`, () => schedule(scope));
  if (!messages) return;
  for (const m of messages) deliver(scope, m);
  const task = scope.mod.tasks?.[key];
  if (task && !job.reducer) scope.task(key, task, proxy(scope.ctx, scope.state, OWN), ev);
}

function runStore(job) {
  const { store, key, ev } = job;
  if (!reduce(store, job, `store "${store.name}" "${key}"`, () => store.subs.forEach(schedule)) || job.reducer) return;
  const k = `${store.name}/${key}`;
  for (const s of store.subs) if (s.mod.on?.[k] || s.mod.tasks?.[k]) enqueue({ scope: s, key: k, ev });
}

/** Route a message from a reducer or task of `scope`. */
export function deliver(scope, m) {
  const kind = kindOf(m);
  if (kind === 'emit') {
    scope.root.dispatchEvent(new CustomEvent(m.emit, { bubbles: true, detail: freeze(m.detail) }));
  } else if (kind === 'send') {
    if (Array.isArray(m.send) && !m.send.length) throw new Error(`[glyph] ${scope.name}: send needs at least one ref; got []`);
    const els = refsOf(m.send, scope.name).map(ref => {
      const el = scope.refs[ref];
      if (!el?.hasAttribute?.('data-c')) {
        throw new Error(`[glyph] ${scope.name}: cannot send "${m.event}" to "${ref}"; it must be a data-ref on a child data-c element`);
      }
      return el;
    });
    const ev = synthetic(m.event, m.detail);
    for (const el of els) {
      const child = scopes.get(el);
      child ? enqueue({ scope: child, key: m.event, ev }) : hold(el, c => enqueue({ scope: c, key: m.event, ev }));
    }
  } else {
    const se = storeEvent(m.dispatch);
    const store = se && getStore(se.store);
    if (!store) throw new Error(`[glyph] ${scope.name}: no store for "${m.dispatch}"; add the store module to \`uses\``);
    enqueue({ store, key: se.type, ev: synthetic(m.dispatch, m.detail) });
  }
}
