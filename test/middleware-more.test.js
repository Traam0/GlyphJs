import { test } from 'node:test';
import assert from 'node:assert/strict';
import { history, allow, derive, when, only, except, slice, validate, reject } from '../src/middleware.js';
import { hooksOf } from '../src/core/middleware.js';
import { enqueue } from '../src/core/dispatch.js';
import { guardCtx, proxy } from '../src/core/track.js';
import { freeze } from '../src/core/state.js';
import { synthetic } from '../src/core/event.js';

function fakeScope(mod, state = {}) {
  const events = [];
  const tasks = [];
  const s = {
    name: 'doc', mod, alive: true, refs: {}, stores: {}, ctx: guardCtx('doc'), state: freeze(state),
    root: { dispatchEvent: e => events.push(e.type) }, mw: hooksOf(mod), events, tasks,
    task: key => tasks.push(key),
  };
  s.mwCtl = { name: 'doc', props: {}, signal: new AbortController().signal, update: fn => enqueue({ scope: s, key: '#update', ev: synthetic('#update'), reducer: fn }) };
  return s;
}
const send = (s, key, detail) => enqueue({ scope: s, key, ev: synthetic(key, detail) });
const start = s => s.mw.forEach(h => h.start?.(s.mwCtl));
const wrap = (state, ctx = guardCtx('doc')) => proxy(ctx, freeze(state), '~');

const textScope = (options, extra = {}, state = { text: '' }) => {
  const s = fakeScope({
    on: { type: (st, e) => ({ ...st, text: e.detail }), ...extra.on },
    middleware: [history(options), ...(extra.middleware ?? [])],
  }, state);
  start(s);
  return s;
};

test('history: start adds the field; changes record undo steps', () => {
  const s = textScope();
  assert.deepEqual(s.state.history, { past: [], future: [] });
  send(s, 'type', 'a');
  send(s, 'type', 'ab');
  assert.equal(s.state.text, 'ab');
  assert.deepEqual(s.state.history.past, [{ text: '' }, { text: 'a' }]);
  assert.ok(Object.isFrozen(s.state.history.past[0]));
});

test('history: undo and redo with no reducer for the keys', () => {
  const s = textScope();
  send(s, 'type', 'a');
  send(s, 'type', 'ab');
  send(s, 'undo');
  assert.equal(s.state.text, 'a');
  assert.deepEqual(s.state.history.future, [{ text: 'ab' }]);
  send(s, 'undo');
  assert.equal(s.state.text, '');
  send(s, 'redo');
  assert.equal(s.state.text, 'a');
  send(s, 'redo');
  assert.equal(s.state.text, 'ab');
  assert.deepEqual(s.state.history.future, []);
  assert.deepEqual(s.state.history.past, [{ text: '' }, { text: 'a' }]);
});

test('history: a new change clears redo', () => {
  const s = textScope();
  send(s, 'type', 'a');
  send(s, 'undo');
  assert.equal(s.state.history.future.length, 1);
  send(s, 'type', 'z');
  assert.deepEqual(s.state.history.future, []);
  send(s, 'redo');
  assert.equal(s.state.text, 'z');
});

test('history: undo or redo with nothing to go to is a rejection', () => {
  const s = textScope({ undo: 'click@undo', redo: ['click@redo', 'key@y'] });
  const before = s.state;
  send(s, 'click@undo');
  send(s, 'click@redo');
  send(s, 'key@y');
  assert.equal(s.state, before);
  send(s, 'type', 'a');
  send(s, 'click@undo');
  assert.equal(s.state.text, '');
  send(s, 'key@y');
  assert.equal(s.state.text, 'a');
});

test('history: limit drops the oldest entries', () => {
  const s = textScope({ limit: 2 });
  ['a', 'b', 'c', 'd'].forEach(v => send(s, 'type', v));
  assert.deepEqual(s.state.history.past, [{ text: 'b' }, { text: 'c' }]);
  send(s, 'undo');
  send(s, 'undo');
  send(s, 'undo');
  assert.equal(s.state.text, 'b');
});

test('history: skip keys apply without an undo step; unchanged updates record nothing', () => {
  const s = textScope({ skip: ['draft'] }, { on: { draft: (st, e) => ({ ...st, draft: e.detail }), same: st => ({ ...st }) } });
  send(s, 'draft', 'x');
  assert.equal(s.state.draft, 'x');
  assert.deepEqual(s.state.history.past, []);
  send(s, 'same');
  assert.deepEqual(s.state.history.past, []);
  send(s, 'type', 'a');
  assert.equal(s.state.history.past.length, 1);
});

test('history: #update is not recorded; field option; own field survives a reducer that drops it', () => {
  const s = fakeScope({
    on: { type: (st, e) => ({ text: e.detail }) },
    middleware: [history({ field: 'h' })],
  }, { text: '' });
  start(s);
  assert.deepEqual(s.state.h, { past: [], future: [] });
  s.mwCtl.update(st => ({ ...st, text: 'restored' }));
  assert.equal(s.state.text, 'restored');
  assert.deepEqual(s.state.h.past, []);
  send(s, 'type', 'a');
  assert.deepEqual(s.state.h.past, [{ text: 'restored' }]);
});

test('history: direct update with proxies, missing field and rejection', () => {
  const hook = history({ undo: 'u' });
  const ctx = guardCtx('doc');
  const prev = wrap({ n: 1 }, ctx);
  assert.equal(hook.update(wrap({ n: 1 }, ctx), prev, {}, 'u'), prev);
  const out = hook.update(wrap({ n: 2 }, ctx), prev, {}, 'k');
  assert.deepEqual(freeze(out), { n: 2, history: { past: [{ n: 1 }], future: [] } });
});

test('history: factory errors', () => {
  assert.throws(() => history({ limit: 0 }), /\[glyph\] history\(options\): limit must be a positive integer/);
  assert.throws(() => history({ limit: 1.5 }), /limit must be a positive integer/);
  assert.throws(() => history({ undo: 3 }), /\[glyph\] history\(options\): undo must be an event key/);
});

test('history inside slice undoes only the branch', () => {
  const s = fakeScope({
    on: { type: (st, e) => ({ ...st, doc: { text: e.detail }, other: st.other + 1 }) },
    middleware: [slice('doc', history({ undo: 'click@undo' }))],
  }, { doc: { text: '' }, other: 0 });
  start(s);
  assert.deepEqual({ ...s.state.doc.history }, { past: [], future: [] });
  send(s, 'type', 'a');
  send(s, 'type', 'b');
  assert.equal(s.state.other, 2);
  send(s, 'click@undo');
  assert.equal(s.state.doc.text, 'a');
  assert.equal(s.state.other, 2);
  assert.equal(s.state.doc.history.past.length, 1);
  assert.equal('history' in s.state, false);
});

test('history after reject: a rejected change is not an undo step', () => {
  const g = fakeScope({
    on: { type: (st, e) => ({ ...st, text: e.detail }) },
    middleware: [reject(n => n.text === 'bad'), history()],
  }, { text: '' });
  start(g);
  send(g, 'type', 'bad');
  assert.deepEqual(g.state.history.past, []);
  send(g, 'type', 'ok');
  assert.deepEqual(g.state.history.past, [{ text: '' }]);
});

const FLOW = { cart: ['paid', 'cancelled'], paid: ['shipped'] };

test('allow: allowed, disallowed, unchanged and unknown current value', () => {
  const hook = allow(FLOW);
  const cart = freeze({ status: 'cart', n: 1 });
  const paid = freeze({ status: 'paid', n: 1 });
  assert.equal(hook(paid, cart), paid);
  assert.equal(hook(freeze({ status: 'shipped' }), cart), cart);
  const same = freeze({ status: 'cart', n: 2 });
  assert.equal(hook(same, cart), same);
  const done = freeze({ status: 'delivered' });
  assert.equal(hook(freeze({ status: 'cart' }), done), done);
  assert.equal(hook(freeze({ status: 'toString' }), freeze({ status: 'cart' })).status, 'cart');
});

test('allow: dot path field and proxies', () => {
  const hook = allow(FLOW, { field: 'order.state' });
  const ctx = guardCtx('doc');
  const prev = wrap({ order: { state: 'cart' } }, ctx);
  const next = wrap({ order: { state: 'paid' } }, ctx);
  assert.equal(hook(next, prev), next);
  const bad = wrap({ order: { state: 'shipped' } }, ctx);
  assert.equal(hook(bad, prev), prev);
});

test('allow: a rejection drops messages and task in dispatch', () => {
  const s = fakeScope({
    on: { ship: st => [{ ...st, status: 'shipped' }, { emit: 'shipped' }] },
    tasks: { ship: () => {} },
    middleware: [allow(FLOW)],
  }, { status: 'cart' });
  const before = s.state;
  send(s, 'ship');
  assert.equal(s.state, before);
  assert.deepEqual(s.events, []);
  assert.deepEqual(s.tasks, []);
});

test('allow: factory errors', () => {
  assert.throws(() => allow(null), /\[glyph\] allow\(transitions\): transitions must be an object/);
  assert.throws(() => allow([]), /\[glyph\] allow\(transitions\)/);
  assert.throws(() => allow({ a: 'b' }), /\[glyph\] allow\(transitions\): "a" must be an array/);
});

const items = [{ price: 2, qty: 3 }, { price: 1, qty: 1 }];

test('derive: computes and writes fields, later fields see earlier ones', () => {
  const { update } = derive({
    subtotal: s => s.items.reduce((n, i) => n + i.price * i.qty, 0),
    count: s => s.items.length,
    double: s => s.subtotal * 2,
  });
  assert.deepEqual(update(freeze({ items })), { items, subtotal: 7, count: 2, double: 14 });
});

test('derive: unchanged returns the same object, shallow equality keeps identity', () => {
  const { update } = derive({ list: s => s.items.map(i => i.price), box: s => ({ n: s.items.length }), count: s => s.items.length });
  const first = freeze(update(freeze({ items })));
  assert.equal(update(first), first);
  const wrapped = wrap(first);
  assert.equal(update(wrapped), wrapped);
  const more = update(freeze({ ...first, items: [...items, { price: 5, qty: 1 }] }));
  assert.notEqual(more, first);
  assert.deepEqual({ ...more.box }, { n: 3 });
  const reordered = freeze({ ...first, items: [items[1], items[0]] });
  const out = update(reordered);
  assert.equal(out.box, first.box);
  assert.deepEqual([...out.list], [1, 2]);
});

test('derive: start adds the fields through an update; dispatch keeps them current', () => {
  const s = fakeScope({
    on: { add: st => ({ ...st, items: [...st.items, { price: 1, qty: 1 }] }) },
    middleware: [derive({ count: st => st.items.length })],
  }, { items: [] });
  start(s);
  assert.equal(s.state.count, 0);
  const before = s.state;
  start(s);
  assert.equal(s.state, before);
  send(s, 'add');
  assert.equal(s.state.count, 1);
});

test('derive inside slice', () => {
  const s = fakeScope({ middleware: [slice('cart', derive({ count: c => c.items.length }))] }, { cart: { items: [1, 2] }, other: 1 });
  start(s);
  assert.equal(s.state.cart.count, 2);
  assert.equal('count' in s.state, false);
});

test('derive: factory errors', () => {
  assert.throws(() => derive(null), /\[glyph\] derive\(fields\): fields must be an object/);
  assert.throws(() => derive({ a: 1 }), /\[glyph\] derive\(fields\): "a" must be a function/);
});

test('when: runs for a truthy test, skips for a falsy one', () => {
  const calls = [];
  const hook = when((n, p, e, k) => k === 'go', (n, p, e, k) => (calls.push(k), { ...n, seen: true }));
  const prev = freeze({ n: 1 });
  const next = freeze({ n: 2 });
  assert.equal(hook.update(next, prev, {}, 'other'), next);
  assert.deepEqual(calls, []);
  assert.deepEqual(hook.update(next, prev, {}, 'go'), { n: 2, seen: true });
  const pass = when(() => true, n => n);
  assert.equal(pass.update(next, prev, {}, 'go'), next);
});

test('when: an inner rejection rejects the whole update; hooks chain', () => {
  const ctx = guardCtx('doc');
  const hook = when(() => true, n => ({ ...n, a: 1 }), (n, p) => (n.n > 3 ? p : n));
  const prev = wrap({ n: 1 }, ctx);
  assert.equal(hook.update(wrap({ n: 9 }, ctx), prev, {}, 'k'), prev);
  assert.deepEqual(freeze(hook.update(wrap({ n: 2 }, ctx), prev, {}, 'k')), { n: 2, a: 1 });
  const s = fakeScope({ on: { go: st => [{ ...st, n: 9 }, { emit: 'x' }] }, middleware: [when(() => true, (n, p) => (n.n > 3 ? p : n))] }, { n: 1 });
  const before = s.state;
  send(s, 'go');
  assert.equal(s.state, before);
  assert.deepEqual(s.events, []);
});

test('when: hook errors and factory errors', () => {
  assert.throws(() => when('no', n => n), /\[glyph\] when\(test\): test must be a function/);
  assert.throws(() => when(() => true, () => undefined).update(freeze({}), freeze({}), {}, 'go'), /\[glyph\] when "go": middleware returned undefined/);
  assert.throws(() => only([], n => n), /\[glyph\] only\(keys\): keys must be/);
  assert.throws(() => only(3, n => n), /\[glyph\] only\(keys\)/);
  assert.throws(() => except([''], n => n), /\[glyph\] except\(keys\)/);
});

test('only and except match keys', () => {
  const hit = [];
  const inner = (n, p, e, k) => (hit.push(k), n);
  const o = only(['a', 'b'], inner);
  const x = except('a', inner);
  const state = freeze({ n: 1 });
  ['a', 'b', 'c'].forEach(k => o.update(state, state, {}, k));
  assert.deepEqual(hit, ['a', 'b']);
  hit.length = 0;
  ['a', 'b', 'c'].forEach(k => x.update(state, state, {}, k));
  assert.deepEqual(hit, ['b', 'c']);
});

test('only and except in dispatch with validate and allow', () => {
  const s = fakeScope({
    on: { name: (st, e) => ({ ...st, name: e.detail }), reset: st => ({ ...st, status: 'cart' }), pay: st => ({ ...st, status: 'paid' }), ship: st => ({ ...st, status: 'shipped' }) },
    middleware: [
      only('name', validate({ name: v => v.length > 1 || 'short' })),
      except('reset', allow(FLOW)),
    ],
  }, { name: 'Ada', status: 'paid' });
  start(s);
  assert.equal(s.state.valid, true);
  send(s, 'name', 'A');
  assert.equal(s.state.valid, false);
  send(s, 'reset');
  assert.equal(s.state.status, 'cart');
  send(s, 'ship');
  assert.equal(s.state.status, 'cart');
  send(s, 'pay');
  assert.equal(s.state.status, 'paid');
});

test('when: inner start and commit always run, even when the filter excludes every update', () => {
  const seen = [];
  const s = fakeScope({
    on: { go: st => ({ ...st, n: st.n + 1 }) },
    middleware: [only('never', { start: () => seen.push('start'), commit: st => seen.push(`commit ${st.n}`) })],
  }, { n: 0 });
  start(s);
  send(s, 'go');
  assert.deepEqual(seen, ['start', 'commit 1']);
});

test('only with an inner owned key behaves as expected, and nests with slice', () => {
  const s = fakeScope({
    on: { type: (st, e) => ({ ...st, doc: { text: e.detail } }) },
    middleware: [only(['type', 'click@undo'], slice('doc', history({ undo: 'click@undo' })))],
  }, { doc: { text: '' } });
  start(s);
  send(s, 'type', 'a');
  send(s, 'click@undo');
  assert.equal(s.state.doc.text, '');
  const t = fakeScope({
    on: { type: (st, e) => ({ ...st, doc: { text: e.detail } }) },
    middleware: [slice('doc', only('type', n => (n.text === 'bad' ? { ...n, text: 'clean' } : n)))],
  }, { doc: { text: '' } });
  send(t, 'type', 'bad');
  assert.equal(t.state.doc.text, 'clean');
});
