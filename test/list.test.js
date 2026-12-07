import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffKeys } from '../src/core/list.js';

function apply(prev, ops) {
  const cur = [...prev];
  for (const { op, key, before } of ops) {
    const at = cur.indexOf(key);
    if (at >= 0) cur.splice(at, 1);
    if (op === 'remove') continue;
    cur.splice(before == null ? cur.length : cur.indexOf(before), 0, key);
  }
  return cur;
}

const cases = [
  [[], ['a', 'b']],
  [['a', 'b', 'c'], []],
  [['a', 'b', 'c'], ['a', 'b', 'c']],
  [['a', 'b', 'c'], ['c', 'a', 'b']],
  [['a', 'b', 'c'], ['b', 'c', 'a']],
  [['a', 'b', 'c', 'd'], ['d', 'c', 'b', 'a']],
  [['a', 'b', 'c'], ['a', 'x', 'c']],
  [['a', 'b'], ['x', 'b', 'y', 'a', 'z']],
];

for (const [prev, next] of cases) {
  test(`diffKeys ${prev.join('') || '∅'} → ${next.join('') || '∅'}`, () => {
    assert.deepEqual(apply(prev, diffKeys(prev, next)), next);
  });
}

test('unchanged order produces no operations', () => {
  assert.deepEqual(diffKeys(['a', 'b'], ['a', 'b']), []);
});

test('existing keys are moved, never re-inserted', () => {
  const ops = diffKeys(['a', 'b', 'c'], ['c', 'a', 'b']);
  assert.deepEqual(ops, [{ op: 'move', key: 'c', before: 'a' }]);
});

test('removals and inserts', () => {
  const ops = diffKeys(['a', 'b'], ['b', 'c']);
  assert.deepEqual(ops, [{ op: 'remove', key: 'a' }, { op: 'insert', key: 'c', before: null }]);
});
