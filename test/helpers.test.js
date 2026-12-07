import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, set, update, merge, push, remove, toggle } from '../src/helpers.js';

const base = Object.freeze({ a: Object.freeze({ b: 1, c: Object.freeze([1, 2]) }), d: 'x' });

test('get reads paths as strings or arrays', () => {
  assert.equal(get(base, 'a.b'), 1);
  assert.equal(get(base, ['a', 'c', 1]), 2);
  assert.equal(get(base, 'nope.deeper'), undefined);
  assert.equal(get(base, ''), base);
});

test('set copies along the path and shares the rest', () => {
  const next = set(base, 'a.b', 2);
  assert.equal(next.a.b, 2);
  assert.equal(base.a.b, 1);
  assert.equal(next.a.c, base.a.c);
  assert.notEqual(next, base);
});

test('unchanged values return the same object', () => {
  assert.equal(set(base, 'a.b', 1), base);
  assert.equal(merge(base, 'a', { b: 1 }), base);
  assert.equal(remove(base, 'a.c', x => x > 5), base);
  assert.equal(push(base, 'a.c'), base);
});

test('set creates missing containers, arrays for numeric keys', () => {
  const next = set({}, 'list.0.name', 'n');
  assert.ok(Array.isArray(next.list));
  assert.equal(next.list[0].name, 'n');
});

test('update, merge, push, remove, toggle', () => {
  assert.equal(update(base, 'a.b', n => n + 1).a.b, 2);
  assert.deepEqual(merge(base, 'a', { e: 3 }).a, { b: 1, c: [1, 2], e: 3 });
  assert.deepEqual(push(base, 'a.c', 3, 4).a.c, [1, 2, 3, 4]);
  assert.deepEqual(remove(base, 'a.c', 0).a.c, [2]);
  assert.deepEqual(remove(base, 'a.c', x => x === 2).a.c, [1]);
  assert.equal(toggle({ on: false }, 'on').on, true);
  assert.deepEqual(set(base, '', 5), 5);
});
