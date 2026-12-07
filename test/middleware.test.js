import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pipe, hooksOf } from '../src/core/middleware.js';
import { enqueue } from '../src/core/dispatch.js';
import { guardCtx, proxy } from '../src/core/track.js';
import { freeze } from '../src/core/state.js';
import { useStore } from '../src/core/store.js';
import { synthetic } from '../src/core/event.js';
import { persist } from '../src/persist.js';

const id = s => s;

function fakeScope(mod, state = {}) {
  const events = [];
  const tasks = [];
  const s = {
    name: 'form', mod, alive: true, refs: {}, stores: {}, ctx: guardCtx('form'), state: freeze(state),
    root: { dispatchEvent: e => events.push(e.type) }, mw: hooksOf(mod), events, tasks,
    task: key => tasks.push(key),
  };
  s.mwCtl = { name: 'form', props: {}, signal: new AbortController().signal, update: fn => enqueue({ scope: s, key: '#update', ev: synthetic('#update'), reducer: fn }) };
  return s;
}
const send = (s, key) => enqueue({ scope: s, key, ev: synthetic(key) });

test('pipe: approve, reject, adjust, in order', () => {
  const prev = freeze({ n: 1 });
  const next = freeze({ n: 5 });
  const cap = { update: n => (n.n > 3 ? { ...n, n: 3 } : n) };
  const noEven = { update: (n, p) => (n.n % 2 === 0 ? p : n) };
  assert.equal(pipe([], next, prev, {}, 'k', id), next);
  assert.deepEqual(pipe([cap], next, prev, {}, 'k', id), { n: 3 });
  assert.equal(pipe([{ update: (n, p) => p }], next, prev, {}, 'k', id), prev);
  assert.deepEqual(pipe([cap, noEven], next, prev, {}, 'k', id), { n: 3 });
  assert.ok(Object.isFrozen(pipe([cap], next, prev, {}, 'k', id)));
});

test('pipe: returning undefined names the component and key', () => {
  assert.throws(() => pipe([{ update: () => {} }], {}, {}, {}, 'k', id, 'form "k"'), /\[glyph\] form "k": middleware returned undefined/);
});

test('middleware cannot mutate next or prev', () => {
  const ctx = guardCtx('form');
  const wrap = s => proxy(ctx, s, '~');
  assert.throws(() => pipe([{ update: n => { n.x = 1; return n; } }], freeze({ x: 0 }), freeze({}), {}, 'k', wrap), /\[glyph\] form: cannot change state\.x/);
});

test('a rejected update drops its messages and task, and resyncs views', () => {
  const s = fakeScope({
    on: { go: st => [{ ...st, status: 'sent' }, { emit: 'done' }] },
    tasks: { go: () => {} },
    middleware: [(n, p) => (p.status === 'idle' && n.status === 'sent' ? p : n)],
  }, { status: 'idle' });
  const before = s.state;
  send(s, 'go');
  assert.equal(s.state, before);
  assert.deepEqual(s.events, []);
  assert.deepEqual(s.tasks, []);
  assert.equal(s.resync, true);
});

test('an approved update keeps its messages and task', () => {
  const s = fakeScope({ on: { go: st => [{ ...st, n: 1 }, { emit: 'done' }] }, tasks: { go: () => {} }, middleware: [n => n] });
  send(s, 'go');
  assert.equal(s.state.n, 1);
  assert.deepEqual(s.events, ['done']);
  assert.deepEqual(s.tasks, ['go']);
  assert.notEqual(s.resync, true);
});

test('unchanged state skips middleware; same-state messages still go out', () => {
  let calls = 0;
  const s = fakeScope({ on: { go: st => [st, { emit: 'ping' }] }, middleware: [n => (calls++, n)] });
  send(s, 'go');
  assert.equal(calls, 0);
  assert.deepEqual(s.events, ['ping']);
});

test('commit hooks run after each committed change, with state and prev', () => {
  const seen = [];
  const s = fakeScope({
    on: { inc: st => ({ ...st, n: st.n + 1 }), same: st => st },
    middleware: [{ commit: (st, prev, ctl) => seen.push([prev.n, st.n, ctl.name]) }],
  }, { n: 0 });
  send(s, 'inc');
  send(s, 'same');
  send(s, 'inc');
  assert.deepEqual(seen, [[0, 1, 'form'], [1, 2, 'form']]);
});

test('ctl.update goes through the update hooks and runs no task', () => {
  const s = fakeScope({ tasks: { '#update': () => {} }, middleware: [n => (n.n > 10 ? { ...n, n: 10 } : n)] }, { n: 0 });
  s.mwCtl.update(st => ({ ...st, n: 99 }));
  assert.equal(s.state.n, 10);
  assert.deepEqual(s.tasks, []);
});

test('stores run middleware too', () => {
  const store = useStore({
    name: 'mw-store', init: () => ({ items: [] }),
    on: { add: (st, e) => ({ ...st, items: [...st.items, e.detail] }) },
    middleware: [(n, p) => (n.items.every(i => i > 0) ? n : p)],
  });
  enqueue({ store, key: 'add', ev: synthetic('add', 1) });
  enqueue({ store, key: 'add', ev: synthetic('add', -1) });
  assert.deepEqual(store.state.items, [1]);
});

function memory(async = false) {
  const data = new Map();
  const wrap = v => (async ? Promise.resolve(v) : v);
  return { data, get: k => wrap(data.get(k)), set: (k, v) => data.set(k, v), remove: k => data.delete(k) };
}

test('persist restores picked fields synchronously, through the guards', () => {
  const be = memory();
  be.data.set('k', { name: 'Ada', status: 'sent', n: 99 });
  const s = fakeScope({ middleware: [n => (n.n > 10 ? { ...n, n: 10 } : n), persist(be, { key: 'k', pick: ['name', 'n'] })] }, { name: '', status: 'idle', n: 0 });
  hooksOf(s.mod).forEach(h => h.start?.(s.mwCtl));
  assert.deepEqual({ ...s.state }, { name: 'Ada', status: 'idle', n: 10 });
});

test('persist saves only when picked fields change', () => {
  const be = memory();
  const writes = [];
  be.set = (k, v) => writes.push([k, v]);
  const s = fakeScope({
    on: { name: (st, e) => ({ ...st, name: e.detail }), touch: st => ({ ...st, touched: true }) },
    middleware: [persist(be, { key: c => `draft:${c.name}`, pick: ['name'] })],
  }, { name: '', touched: false });
  enqueue({ scope: s, key: 'name', ev: synthetic('name', 'Ada') });
  send(s, 'touch');
  assert.deepEqual(writes, [['draft:form', { name: 'Ada' }]]);
});

test('persist restores from async backends; skips after unmount; ignores junk', async () => {
  const be = memory(true);
  be.data.set('glyph:form', { n: 3 });
  const s = fakeScope({ middleware: [persist(be)] }, { n: 0 });
  hooksOf(s.mod)[0].start(s.mwCtl);
  assert.equal(s.state.n, 0);
  await new Promise(r => setTimeout(r));
  assert.equal(s.state.n, 3);

  const ctl = new AbortController();
  const gone = fakeScope({ middleware: [persist(be)] }, { n: 0 });
  gone.mwCtl = { ...gone.mwCtl, signal: ctl.signal };
  hooksOf(gone.mod)[0].start(gone.mwCtl);
  ctl.abort();
  await new Promise(r => setTimeout(r));
  assert.equal(gone.state.n, 0);

  const junk = memory();
  junk.data.set('glyph:form', 'not an object');
  const j = fakeScope({ middleware: [persist(junk)] }, { n: 0 });
  hooksOf(j.mod)[0].start(j.mwCtl);
  assert.equal(j.state.n, 0);
});
