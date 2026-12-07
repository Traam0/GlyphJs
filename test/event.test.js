import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKey, keysOf, synthetic } from '../src/core/event.js';

test('parseKey covers every key form', () => {
  assert.deepEqual(parseKey('click@inc'), { type: 'click', ref: 'inc' });
  assert.deepEqual(parseKey('submit'), { type: 'submit' });
  assert.deepEqual(parseKey('counter:change'), { type: 'counter:change' });
  assert.deepEqual(parseKey('cart/item-added'), { store: 'cart', type: 'item-added' });
  assert.deepEqual(parseKey('mount'), { life: 'mount' });
  assert.deepEqual(parseKey('unmount'), { life: 'unmount' });
});

test('keysOf merges reducer and task keys', () => {
  assert.deepEqual([...keysOf({ on: { a: 0, b: 0 }, tasks: { b: 0, c: 0 } })], ['a', 'b', 'c']);
});

test('synthetic snapshots are frozen deeply', () => {
  const e = synthetic('reset', { n: { m: 1 } });
  assert.ok(Object.isFrozen(e) && Object.isFrozen(e.detail.n));
  assert.equal(e.type, 'reset');
});
