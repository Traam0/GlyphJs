import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeze } from '../src/core/state.js';
import { proxy, guardCtx } from '../src/core/track.js';

test('freeze is deep', () => {
  const s = freeze({ a: { b: [1, { c: 2 }] } });
  assert.ok(Object.isFrozen(s));
  assert.ok(Object.isFrozen(s.a.b));
  assert.ok(Object.isFrozen(s.a.b[1]));
  assert.throws(() => { s.a.b[1].c = 3; }, TypeError);
});

test('freeze leaves primitives and frozen values alone', () => {
  assert.equal(freeze(3), 3);
  assert.equal(freeze(null), null);
  const f = Object.freeze({ x: 1 });
  assert.equal(freeze(f), f);
});

test('freeze swaps proxies back for the real objects', () => {
  const real = freeze({ user: { name: 'a' }, list: [1, 2] });
  const p = proxy(guardCtx('t'), real, '~');
  const next = freeze({ ...p, extra: 1 });
  assert.equal(next.user, real.user);
  assert.equal(next.list, real.list);
  assert.equal(freeze(p), real);
});

test('mutating state through the guard throws a [glyph] error with component and path', () => {
  const p = proxy(guardCtx('counter'), freeze({ user: { name: 'a' }, items: [1] }), '~');
  assert.throws(() => { p.user.name = 'b'; }, /\[glyph\] counter: cannot change state\.user\.name/);
  assert.throws(() => { p.items.push(2); }, /\[glyph\] counter: cannot change state\.items\.1/);
  assert.throws(() => { delete p.user; }, /\[glyph\] counter: cannot change state\.user/);
  assert.throws(() => Object.defineProperty(p, 'x', { value: 1 }), /\[glyph\] counter/);
});

test('state access is revoked after unmount', () => {
  const ctx = guardCtx('box');
  const p = proxy(ctx, freeze({ a: 1 }), '~');
  ctx.alive = false;
  assert.throws(() => p.a, /\[glyph\] box: state read after the component unmounted/);
});
