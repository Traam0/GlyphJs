import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hooksOf, ownedKeys } from '../src/core/middleware.js';
import { enqueue, deliver } from '../src/core/dispatch.js';
import { guardCtx } from '../src/core/track.js';
import { freeze } from '../src/core/state.js';
import { useStore } from '../src/core/store.js';
import { synthetic, keysOf, bind } from '../src/core/event.js';
import { slice, when, only, except } from '../src/middleware.js';

function fakeScope(mod, state = {}) {
  const events = [];
  const tasks = [];
  const s = {
    name: 'doc', mod, alive: true, refs: {}, stores: {}, ctx: guardCtx('doc'), state: freeze(state),
    root: { dispatchEvent: e => events.push(e.type), hasAttribute: () => true }, mw: hooksOf(mod), events, tasks,
    task: key => tasks.push(key),
  };
  s.mwCtl = { name: 'doc', props: {}, signal: new AbortController().signal, update: fn => enqueue({ scope: s, key: '#update', ev: synthetic('#update'), reducer: fn }) };
  return s;
}
const send = (s, key) => enqueue({ scope: s, key, ev: synthetic(key) });

test('ownedKeys collects keys across hooks', () => {
  const hooks = hooksOf({ middleware: [n => n, { keys: ['a', 'b'] }, { keys: ['b', 'c'] }] });
  assert.deepEqual([...ownedKeys(hooks)], ['a', 'b', 'c']);
});

test('an owned key with no reducer reaches the hook, even when nothing changes', () => {
  const seen = [];
  const s = fakeScope({ middleware: [{ keys: ['click@undo'], update: (n, p, e, k) => (seen.push(k), { ...n, n: 9 }) }] }, { n: 1 });
  send(s, 'click@undo');
  assert.deepEqual(seen, ['click@undo']);
  assert.equal(s.state.n, 9);
});

test('an owned key whose hook returns prev is a rejection', () => {
  const s = fakeScope({ tasks: { go: () => {} }, middleware: [{ keys: ['go'], update: (n, p) => p }] }, { n: 1 });
  const before = s.state;
  send(s, 'go');
  assert.equal(s.state, before);
});

test('a key that is not owned and has no reducer still does nothing', () => {
  let calls = 0;
  const s = fakeScope({ middleware: [{ keys: ['click@undo'], update: n => (calls++, n) }] }, { n: 1 });
  send(s, 'click@other');
  assert.equal(calls, 0);
});

test('keysOf includes owned keys and bind listens for them', () => {
  const mod = { on: { a: 0 }, middleware: [{ keys: ['click@undo', 'cart/x', 'mount'] }] };
  assert.deepEqual([...keysOf(mod)], ['a', 'click@undo', 'cart/x', 'mount']);
  const added = [];
  const scope = { mod, root: { addEventListener: type => added.push(type) }, signal: undefined };
  bind(scope, () => {});
  assert.deepEqual(added.sort(), ['a', 'click']);
  assert.deepEqual(scope.types.get('click'), [{ key: 'click@undo', ref: 'undo' }]);
});

test('owned keys propagate through slice, when, only and except', () => {
  const inner = { keys: ['x', 'y'], update: n => n };
  assert.deepEqual(slice('a', inner).keys, ['x', 'y']);
  assert.deepEqual(when(() => true, inner).keys, ['x', 'y']);
  assert.deepEqual(only('x', inner).keys, ['x', 'y']);
  assert.deepEqual(except('x', inner).keys, ['x', 'y']);
  assert.deepEqual(only('x', slice('a', when(() => true, inner))).keys, ['x', 'y']);
  assert.deepEqual(slice('a', n => n).keys, []);
});

test('slice runs inner hooks for an owned key even when the branch is unchanged', () => {
  const seen = [];
  const s = fakeScope({ middleware: [slice('doc', { keys: ['poke'], update: (n, p, e, k) => (seen.push(k), { ...n, touched: true }) })] }, { doc: { v: 1 } });
  send(s, 'poke');
  assert.deepEqual(seen, ['poke']);
  assert.equal(s.state.doc.touched, true);
});

test('a store-owned key works with dispatch and no reducer', () => {
  const store = useStore({
    name: 'doc', init: () => ({ n: 1 }),
    middleware: [{ keys: ['undo'], update: (n, p, e, k) => (k === 'undo' ? { ...n, n: 0 } : n) }],
  });
  const s = fakeScope({});
  deliver(s, { dispatch: 'doc/undo' });
  assert.equal(store.state.n, 0);
});
