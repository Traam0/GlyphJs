import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../src/core/task.js';
import { makeIo } from '../src/core/io.js';

function setup() {
  const scope = new AbortController();
  const log = [];
  const gates = [];
  const errors = [];
  const fakeIo = signal => ({ signal });
  const run = createRunner(scope.signal, fakeIo, (err, key) => errors.push([key, err.message]));
  const def = mode => ({
    mode,
    run: async (s, e, io) => {
      log.push(`start ${e}`);
      await new Promise(r => gates.push(r));
      log.push(io.signal.aborted ? `aborted ${e}` : `done ${e}`);
    },
  });
  const openAll = async () => { while (gates.length) { gates.shift()(); await new Promise(r => setTimeout(r)); } };
  return { scope, run, def, log, openAll, errors };
}

test('latest aborts the previous run', async () => {
  const t = setup();
  t.run('k', t.def('latest'), {}, 1);
  t.run('k', t.def('latest'), {}, 2);
  await t.openAll();
  assert.deepEqual(t.log, ['start 1', 'start 2', 'aborted 1', 'done 2']);
});

test('drop ignores runs while one is active', async () => {
  const t = setup();
  t.run('k', t.def('drop'), {}, 1);
  t.run('k', t.def('drop'), {}, 2);
  await t.openAll();
  t.run('k', t.def('drop'), {}, 3);
  await t.openAll();
  assert.deepEqual(t.log, ['start 1', 'done 1', 'start 3', 'done 3']);
});

test('queue runs one after another', async () => {
  const t = setup();
  const a = t.run('k', t.def('queue'), {}, 1);
  t.run('k', t.def('queue'), {}, 2);
  await new Promise(r => setTimeout(r));
  assert.deepEqual(t.log, ['start 1']);
  await t.openAll();
  await a;
  assert.deepEqual(t.log, ['start 1', 'done 1', 'start 2', 'done 2']);
});

test('parallel runs everything', async () => {
  const t = setup();
  t.run('k', t.def('parallel'), {}, 1);
  t.run('k', t.def('parallel'), {}, 2);
  assert.deepEqual(t.log, ['start 1', 'start 2']);
  await t.openAll();
  assert.deepEqual(t.log.slice(2).sort(), ['done 1', 'done 2']);
});

test('aborting the scope aborts running tasks and blocks new ones', async () => {
  const t = setup();
  t.run('a', t.def('parallel'), {}, 1);
  t.scope.abort();
  t.run('a', t.def('parallel'), {}, 2);
  await t.openAll();
  assert.deepEqual(t.log, ['start 1', 'aborted 1']);
});

test('a settled run aborts its signal, releasing what it started', async () => {
  const t = setup();
  let signal;
  await t.run('k', (s, e, io) => { signal = io.signal; }, {}, 0);
  assert.equal(signal.aborted, true);
});

test('a long-lived task stays alive by awaiting its signal', async () => {
  const t = setup();
  let signal;
  t.run('k', (s, e, io) => { signal = io.signal; return new Promise(r => io.signal.addEventListener('abort', r)); }, {}, 0);
  await new Promise(r => setTimeout(r));
  assert.equal(signal.aborted, false);
  t.scope.abort();
  assert.equal(signal.aborted, true);
});

test('errors are reported unless the task was aborted', async () => {
  const t = setup();
  await t.run('boom', () => { throw new Error('bad'); }, {}, 0);
  assert.deepEqual(t.errors, [['boom', 'bad']]);
  const p = t.run('quiet', async (s, e, io) => { await Promise.resolve(); throw io.signal.reason ?? new Error('x'); }, {}, 0);
  t.run('quiet', () => {}, {}, 0);
  await p;
  assert.equal(t.errors.length, 1);
});

test('functions are tasks with mode latest', async () => {
  const t = setup();
  const seen = [];
  t.run('k', async (s, e, io) => { await Promise.resolve(); seen.push(io.signal.aborted); }, {}, 0);
  t.run('k', async (s, e, io) => { await Promise.resolve(); seen.push(io.signal.aborted); }, {}, 0);
  await new Promise(r => setTimeout(r));
  assert.deepEqual(seen, [true, false]);
});

function fakeEnv() {
  const timers = new Map();
  let id = 0;
  return {
    timers,
    tick: () => { for (const [k, fn] of [...timers]) { timers.delete(k); fn(); } },
    setTimeout: (fn) => (timers.set(++id, fn), id),
    clearTimeout: k => timers.delete(k),
    setInterval: (fn) => (timers.set(++id, fn), id),
    clearInterval: k => timers.delete(k),
    localStorage: { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem() {} },
    navigator: { clipboard: { writeText: async () => { throw new Error('no permission'); } } },
    fetch: (url, init) => Promise.resolve({ url, init }),
  };
}

test('io messages stop after abort', () => {
  const ctl = new AbortController();
  const sent = [];
  const io = makeIo(ctl.signal, m => sent.push(m), fakeEnv());
  io.emit('a', 1);
  io.send('r', 'e', 2);
  io.dispatch('s/e', 3);
  ctl.abort();
  io.emit('late');
  assert.deepEqual(sent, [{ emit: 'a', detail: 1 }, { send: 'r', event: 'e', detail: 2 }, { dispatch: 's/e', detail: 3 }]);
});

test('io.timer.delay resolves, and rejects on abort', async () => {
  const env = fakeEnv();
  const ctl = new AbortController();
  const io = makeIo(ctl.signal, () => {}, env);
  const ok = io.timer.delay(100);
  env.tick();
  await ok;
  const cancelled = io.timer.delay(100);
  ctl.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal(env.timers.size, 0);
});

test('io.timer.every stops on abort', () => {
  const env = fakeEnv();
  const ctl = new AbortController();
  makeIo(ctl.signal, () => {}, env).timer.every(10, () => {});
  assert.equal(env.timers.size, 1);
  ctl.abort();
  assert.equal(env.timers.size, 0);
});

test('io.storage never throws; io.clipboard reports failure; io.fetch attaches the signal', async () => {
  const ctl = new AbortController();
  const io = makeIo(ctl.signal, () => {}, fakeEnv());
  assert.equal(io.storage.get('k', 'fallback'), 'fallback');
  assert.equal(io.storage.set('k', 1), false);
  const res = await io.clipboard.write('x');
  assert.equal(res.ok, false);
  assert.match(res.error.message, /no permission/);
  assert.equal((await io.fetch('/u')).init.signal, ctl.signal);
});
