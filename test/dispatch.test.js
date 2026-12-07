import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, kindOf, enqueue, deliver, scopes } from '../src/core/dispatch.js';
import { guardCtx } from '../src/core/track.js';
import { freeze } from '../src/core/state.js';
import { useStore } from '../src/core/store.js';
import { synthetic } from '../src/core/event.js';

function fakeScope(name, mod, state = {}) {
  const events = [];
  const root = { dispatchEvent: e => events.push(e), hasAttribute: () => true };
  return { name, mod, alive: true, root, refs: {}, ctx: guardCtx(name), stores: {}, state: freeze(state), events, task() {} };
}

test('normalize: plain state, tuples, and errors', () => {
  assert.deepEqual(normalize({ a: 1 }, {}, 'x'), { state: { a: 1 }, messages: [] });
  const m = { emit: 'e' };
  assert.deepEqual(normalize([{ a: 1 }, m], {}, 'x'), { state: { a: 1 }, messages: [m] });
  assert.deepEqual(normalize([1, 2], [], 'x'), { state: [1, 2], messages: [] });
  assert.throws(() => normalize(undefined, {}, 'c "k"'), /\[glyph\] c "k": reducer returned undefined/);
  assert.throws(() => normalize([{}, { nope: 1 }], {}, 'c "k"'), /unknown message/);
});

test('kindOf routes messages', () => {
  assert.equal(kindOf({ emit: 'a' }), 'emit');
  assert.equal(kindOf({ send: 'r', event: 'e' }), 'send');
  assert.equal(kindOf({ dispatch: 's/e' }), 'dispatch');
});

test('reducers update frozen state; returning the same state is a no-op', () => {
  const s = fakeScope('counter', { on: { inc: st => ({ ...st, n: st.n + 1 }), same: st => st } }, { n: 0 });
  enqueue({ scope: s, key: 'inc', ev: synthetic('inc') });
  assert.equal(s.state.n, 1);
  assert.ok(Object.isFrozen(s.state));
  const before = s.state;
  enqueue({ scope: s, key: 'same', ev: synthetic('same') });
  assert.equal(s.state, before);
});

test('a mutating reducer reports a [glyph] error naming the component', () => {
  const errors = [];
  const orig = globalThis.reportError;
  globalThis.reportError = e => errors.push(e);
  try {
    const s = fakeScope('price-calculator', { on: { bad: st => { st.total = 1; return st; } } }, { total: 0 });
    enqueue({ scope: s, key: 'bad', ev: synthetic('bad') });
    assert.match(errors[0].message, /\[glyph\] price-calculator: cannot change state\.total/);
    assert.equal(s.state.total, 0);
  } finally {
    globalThis.reportError = orig;
  }
});

test('emit messages bubble a frozen CustomEvent from the root after the state commits', () => {
  const s = fakeScope('select', { on: { pick: st => [{ ...st, v: 2 }, { emit: 'select:change', detail: { v: 2 } }] } }, { v: 1 });
  enqueue({ scope: s, key: 'pick', ev: synthetic('pick') });
  assert.equal(s.events.length, 1);
  assert.equal(s.events[0].type, 'select:change');
  assert.equal(s.events[0].bubbles, true);
  assert.ok(Object.isFrozen(s.events[0].detail));
});

test('send delivers to a mounted child scope, queued after the current job', () => {
  const order = [];
  const childRoot = { hasAttribute: () => true };
  const child = fakeScope('counter', { on: { reset: st => (order.push('child'), { ...st, n: 0 }) } }, { n: 5 });
  scopes.set(childRoot, child);
  const parent = fakeScope('card', { on: { go: st => (order.push('parent'), [st, { send: 'qty', event: 'reset' }]) } });
  parent.refs = { qty: childRoot };
  try {
    enqueue({ scope: parent, key: 'go', ev: synthetic('go') });
    assert.deepEqual(order, ['parent', 'child']);
    assert.equal(child.state.n, 0);
  } finally {
    scopes.delete(childRoot);
  }
});

test('send to a ref that is not a child scope throws', () => {
  const s = fakeScope('card', {});
  s.refs = { btn: { hasAttribute: () => false } };
  assert.throws(() => deliver(s, { send: 'btn', event: 'x' }), /\[glyph\] card: cannot send "x" to "btn"/);
});

test('dispatch runs the store reducer, then subscribed components store-event keys', () => {
  const store = useStore({ name: 'test-cart', init: () => ({ items: [] }), on: { added: (st, e) => ({ ...st, items: [...st.items, e.detail] }) } });
  const badge = fakeScope('badge', { on: { 'test-cart/added': st => ({ ...st, bumps: (st.bumps ?? 0) + 1 }) } });
  store.subs.add(badge);
  const card = fakeScope('card', { on: { add: st => [st, { dispatch: 'test-cart/added', detail: { id: 1 } }] } });
  enqueue({ scope: card, key: 'add', ev: synthetic('add') });
  assert.deepEqual(store.state.items, [{ id: 1 }]);
  assert.equal(badge.state.bumps, 1);
  assert.throws(() => deliver(card, { dispatch: 'nope/x' }), /no store for "nope\/x"/);
});

test('stores are singletons per name', () => {
  const mod = { name: 'single', init: () => ({ n: 0 }) };
  assert.equal(useStore(mod), useStore({ ...mod }));
});

test('tasks run after the reducer, with the new state', () => {
  const seen = [];
  const s = fakeScope('t', { on: { go: st => ({ ...st, n: 1 }) }, tasks: { go: () => {} } }, { n: 0 });
  s.task = (key, def, st) => seen.push([key, st.n]);
  enqueue({ scope: s, key: 'go', ev: synthetic('go') });
  assert.deepEqual(seen, [['go', 1]]);
});

test('unmounted scopes ignore queued jobs', () => {
  const s = fakeScope('gone', { on: { x: () => ({ changed: true }) } });
  s.alive = false;
  enqueue({ scope: s, key: 'x', ev: synthetic('x') });
  assert.deepEqual(s.state, {});
});
