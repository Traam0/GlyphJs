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

function clockEnv() {
  let t = 0;
  let id = 0;
  const timers = new Map();
  return {
    timers,
    performance: { now: () => t },
    setTimeout: (fn, ms) => (timers.set(++id, { fn, at: t + ms }), id),
    clearTimeout: k => timers.delete(k),
    advance(ms) {
      t += ms;
      for (const [k, v] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
        if (v.at <= t && timers.has(k)) { timers.delete(k); v.fn(); }
      }
    },
  };
}

function limited(extra = {}) {
  const scope = new AbortController();
  const env = clockEnv();
  const started = [];
  const runner = createRunner(scope.signal, signal => ({ signal }), () => {}, { tasks: 0 }, env, 'search');
  const def = { ...extra, run: (s, e, io) => { started.push([s, e, io]); return new Promise(() => {}); } };
  return { scope, env, started, def, call: (e, s = e) => runner('k', def, s, e) };
}

test('debounce: a burst starts one run with the last event; a gap starts two', () => {
  const t = limited({ debounce: 100 });
  t.call(1);
  t.env.advance(50);
  t.call(2);
  t.env.advance(50);
  t.call(3);
  assert.equal(t.started.length, 0);
  t.env.advance(99);
  assert.equal(t.started.length, 0);
  t.env.advance(1);
  assert.deepEqual(t.started.map(s => [s[0], s[1]]), [[3, 3]]);
  t.call(4);
  t.env.advance(100);
  assert.deepEqual(t.started.map(s => s[1]), [3, 4]);
});

test('debounce with latest aborts the run in flight when the next one starts', () => {
  const t = limited({ debounce: 10, mode: 'latest' });
  t.call(1);
  t.env.advance(10);
  const first = t.started[0][2].signal;
  t.call(2);
  assert.equal(first.aborted, false);
  t.env.advance(10);
  assert.equal(first.aborted, true);
  assert.equal(t.started[1][2].signal.aborted, false);
});

test('a pending debounced run does not count in stats.tasks until it starts', () => {
  const scope = new AbortController();
  const env = clockEnv();
  const stats = { tasks: 0 };
  const runner = createRunner(scope.signal, signal => ({ signal }), () => {}, stats, env, 'search');
  runner('k', { debounce: 10, run: () => new Promise(() => {}) }, {}, 1);
  assert.equal(stats.tasks, 0);
  env.advance(10);
  assert.equal(stats.tasks, 1);
});

test('throttle: leading edge only, window of ms', () => {
  const t = limited({ throttle: 100 });
  t.call(1);
  t.env.advance(40);
  t.call(2);
  t.env.advance(59);
  t.call(3);
  assert.deepEqual(t.started.map(s => s[1]), [1]);
  t.env.advance(1);
  t.call(4);
  assert.deepEqual(t.started.map(s => s[1]), [1, 4]);
});

test('debounce and throttle together, or a bad value, throw naming the component and key', () => {
  const t = limited();
  const runner = createRunner(t.scope.signal, () => ({}), () => {}, { tasks: 0 }, t.env, 'search');
  const run = () => {};
  assert.throws(() => runner('k', { debounce: 1, throttle: 1, run }, {}, 0), /\[glyph\] search: task "k" cannot have both debounce and throttle/);
  for (const bad of [0, -5, NaN, Infinity, '10']) {
    assert.throws(() => runner('k', { debounce: bad, run }, {}, 0), /\[glyph\] search: task "k" debounce must be a positive number of milliseconds/);
    assert.throws(() => runner('k', { throttle: bad, run }, {}, 0), /\[glyph\] search: task "k" throttle must be a positive number of milliseconds/);
  }
});

test('aborting the scope clears a pending debounce', () => {
  const t = limited({ debounce: 10 });
  t.call(1);
  assert.equal(t.env.timers.size, 1);
  t.scope.abort();
  assert.equal(t.env.timers.size, 0);
  t.env.advance(10);
  assert.equal(t.started.length, 0);
});

test('io.send accepts an array of refs', () => {
  const sent = [];
  const io = makeIo(new AbortController().signal, m => sent.push(m), fakeEnv());
  io.send(['a', 'b'], 'reset', 1);
  assert.deepEqual(sent, [{ send: ['a', 'b'], event: 'reset', detail: 1 }]);
});
