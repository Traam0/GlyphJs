import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeze } from '../src/core/state.js';
import { proxy, guardCtx, prune, changed, SEP } from '../src/core/track.js';

const P = (...k) => ['~', ...k].join(SEP);

function track(state, view) {
  const ctx = guardCtx('t');
  ctx.deps = new Set();
  ctx.whole = new Set();
  const out = view(proxy(ctx, state, '~'));
  const deps = prune(ctx.deps, ctx.whole);
  return { out, deps };
}

test('records the deepest paths a view reads', () => {
  const s = freeze({ user: { name: 'a', age: 3 }, n: 1 });
  const { deps } = track(s, v => v.user.name);
  assert.deepEqual(deps, [P('user', 'name')]);
});

test('proxies behave like the plain values for reading', () => {
  const s = freeze({ items: [{ id: 1, name: 'x' }, { id: 2, name: 'y' }] });
  const { out } = track(s, v => ({
    names: v.items.map(i => i.name).join(','),
    isArray: Array.isArray(v.items),
    json: JSON.stringify(v),
    keys: Object.keys(v.items[0]),
    spread: [...v.items].length,
  }));
  assert.deepEqual(out, { names: 'x,y', isArray: true, json: JSON.stringify(s), keys: ['id', 'name'], spread: 2 });
});

test('proxy identity is stable within a state', () => {
  const s = freeze({ a: { b: 1 } });
  track(s, v => assert.equal(v.a, v.a));
});

test('enumerating keys depends on the whole object', () => {
  const s = freeze({ a: { b: 1, c: 2 } });
  const { deps } = track(s, v => Object.keys(v.a));
  assert.ok(deps.includes(P('a')));
});

test('changed: only the paths read matter', () => {
  const prev = freeze({ user: { name: 'a', age: 3 }, n: 1 });
  const { deps } = track(prev, v => v.user.name);
  const ageOnly = freeze({ ...prev, user: { ...prev.user, age: 4 } });
  const nameToo = freeze({ ...prev, user: { ...prev.user, name: 'b' } });
  const other = freeze({ ...prev, n: 2 });
  assert.equal(changed(deps, { '~': prev }, { '~': ageOnly }), false);
  assert.equal(changed(deps, { '~': prev }, { '~': other }), false);
  assert.equal(changed(deps, { '~': prev }, { '~': nameToo }), true);
});

test('changed: list length and items', () => {
  const prev = freeze({ items: [{ n: 'a' }], q: '' });
  const { deps } = track(prev, v => v.items.map(i => i.n));
  const appended = freeze({ ...prev, items: [...prev.items, { n: 'b' }] });
  const sameNames = freeze({ ...prev, items: [{ n: 'a' }] });
  assert.equal(changed(deps, { '~': prev }, { '~': appended }), true);
  assert.equal(changed(deps, { '~': prev }, { '~': sameNames }), false);
});

test('changed: missing deps always re-run; stores are separate sources', () => {
  assert.equal(changed(undefined, {}, {}), true);
  const deps = [['cart', 'items'].join(SEP)];
  const items = freeze([]);
  assert.equal(changed(deps, { '~': 1, cart: { items } }, { '~': 2, cart: { items } }), false);
  assert.equal(changed(deps, { cart: { items } }, { cart: { items: freeze([1]) } }), true);
});

test('prune keeps leaves and whole paths', () => {
  assert.deepEqual(prune(new Set([P('a'), P('a', 'b'), P('c')])).sort(), [P('a', 'b'), P('c')].sort());
  assert.deepEqual(prune(new Set([P('a', 'b')]), new Set([P('a')])).sort(), [P('a'), P('a', 'b')].sort());
});
