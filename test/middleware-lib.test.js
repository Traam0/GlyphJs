import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, reject, log, slice } from '../src/middleware.js';
import { hooksOf } from '../src/core/middleware.js';
import { enqueue } from '../src/core/dispatch.js';
import { guardCtx, proxy } from '../src/core/track.js';
import { freeze } from '../src/core/state.js';
import { synthetic } from '../src/core/event.js';
import { persist } from '../src/persist.js';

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
const send = (s, key, detail) => enqueue({ scope: s, key, ev: synthetic(key, detail) });
const start = s => s.mw.forEach(h => h.start?.(s.mwCtl));
const wrap = (state, ctx = guardCtx('form')) => proxy(ctx, freeze(state), '~');

const rules = {
  name: v => v.trim().length >= 2 || 'Enter at least 2 characters',
  email: [v => v.includes('@') || 'Enter an email', v => v.length < 12 || 'Too long'],
  'address.zip': (v, state) => /^\d{5}$/.test(v) || 'Five digits',
};
const good = { name: 'Ada', email: 'a@b.c', address: { zip: '12345' } };

test('validate writes errors and valid', () => {
  const { update } = validate(rules);
  assert.deepEqual(update({ ...good, name: 'A', address: { zip: 'x' } }), {
    ...good, name: 'A', address: { zip: 'x' }, errors: { name: 'Enter at least 2 characters', 'address.zip': 'Five digits' }, valid: false,
  });
  assert.deepEqual(update(good), { ...good, errors: {}, valid: true });
});

test('validate returns the same object when nothing changes', () => {
  const { update } = validate(rules);
  const next = freeze({ ...good, errors: {}, valid: true });
  assert.equal(update(next), next);
  const wrapped = wrap(next);
  assert.equal(update(wrapped), wrapped);
  const bad = freeze({ ...good, name: '', errors: { name: 'Enter at least 2 characters' }, valid: false });
  assert.equal(update(bad), bad);
  assert.notEqual(update({ ...bad, errors: { name: 'other' } }), bad);
});

test('validate: the first failing check wins, and false means Invalid', () => {
  const { update } = validate({ email: [v => v.includes('@') || 'Enter an email', v => v.length < 3 || 'Too long'], x: v => v > 0 });
  assert.deepEqual(update({ email: 'abcdef', x: 1 }).errors, { email: 'Enter an email' });
  assert.deepEqual(update({ email: 'a@bcdef', x: 1 }).errors, { email: 'Too long' });
  assert.deepEqual(update({ email: 'a@', x: 0 }).errors, { x: 'Invalid' });
});

test('validate: into and valid options', () => {
  const only = validate({ n: v => v > 0 || 'positive' }, { into: 'problems', valid: false }).update({ n: 0 });
  assert.deepEqual(only, { n: 0, problems: { n: 'positive' } });
  assert.equal('valid' in only, false);
  assert.deepEqual(validate({ n: v => v > 0 }, { valid: 'ok' }).update({ n: 1 }), { n: 1, errors: {}, ok: true });
});

test('validate: start queues an update that adds errors; a rule that throws propagates', () => {
  const s = fakeScope({ middleware: [validate(rules)] }, { name: '', email: '', address: { zip: '' } });
  start(s);
  assert.equal(s.state.valid, false);
  assert.equal(s.state.errors.name, 'Enter at least 2 characters');
  const before = s.state;
  start(s);
  assert.equal(s.state, before);
  assert.throws(() => validate({ a: () => { throw new Error('rule bug'); } }).update({ a: 1 }), /rule bug/);
});

test('validate through dispatch keeps errors in step with the state', () => {
  const s = fakeScope({
    on: { name: (st, e) => ({ ...st, name: e.detail }) },
    middleware: [validate({ name: v => v.length >= 2 || 'short' })],
  }, { name: 'Ada' });
  send(s, 'name', 'A');
  assert.deepEqual({ ...s.state.errors }, { name: 'short' });
  send(s, 'name', 'Al');
  assert.deepEqual({ ...s.state.errors }, {});
  assert.equal(s.state.valid, true);
});

test('reject: returns prev when true, next otherwise; bad argument throws', () => {
  const next = { qty: 5, stock: 3 };
  const prev = { qty: 1, stock: 3 };
  const hook = reject((n, p, e, k) => n.qty > n.stock && k === 'inc');
  assert.equal(hook(next, prev, {}, 'inc'), prev);
  assert.equal(hook(next, prev, {}, 'other'), next);
  assert.throws(() => reject('no'), /\[glyph\] reject\(when\): when must be a function/);
});

test('reject drops the messages and task of the update', () => {
  const s = fakeScope({
    on: { go: st => [{ ...st, qty: 9 }, { emit: 'done' }] },
    tasks: { go: () => {} },
    middleware: [reject(n => n.qty > 3)],
  }, { qty: 1 });
  const before = s.state;
  send(s, 'go');
  assert.equal(s.state, before);
  assert.deepEqual(s.events, []);
  assert.deepEqual(s.tasks, []);
});

const capture = () => {
  const lines = [];
  return { lines, log: (...a) => lines.push(a) };
};

test('log: changed, no change and rejected verdicts', () => {
  const logger = capture();
  const { update, start: begin } = log({ logger });
  begin({ name: 'form' });
  const a = freeze({ n: 1, same: { x: 1 } });
  const b = freeze({ n: 2, same: a.same, extra: true });
  assert.equal(update(b, a, {}, 'inc'), b);
  assert.equal(update(freeze({ ...a }), a, {}, 'noop').n, 1);
  assert.equal(update(a, a, {}, 'bad'), a);
  assert.deepEqual(logger.lines, [
    ['[glyph] form inc changed', { n: [1, 2], extra: [undefined, true] }],
    ['[glyph] form noop no change'],
    ['[glyph] form bad rejected'],
  ]);
});

test('log: unwraps proxies, honors label and filter, and never throws', () => {
  const logger = capture();
  const hook = log({ label: 'cart', filter: key => key !== 'quiet', logger });
  hook.start({ name: 'ignored' });
  const prev = freeze({ a: { v: 1 }, n: 1 });
  const ctx = guardCtx('form');
  hook.update(proxy(ctx, prev, '~'), proxy(ctx, prev, '~'), {}, 'same');
  hook.update(wrap({ a: prev.a, n: 2 }, ctx), proxy(ctx, prev, '~'), {}, 'quiet');
  hook.update(wrap({ a: prev.a, n: 2 }, ctx), proxy(ctx, prev, '~'), {}, 'inc');
  assert.deepEqual(logger.lines, [['[glyph] cart same rejected'], ['[glyph] cart inc changed', { n: [1, 2] }]]);
  const boom = log({ logger: { log() { throw new Error('console gone'); } } });
  const next = freeze({ n: 2 });
  assert.equal(boom.update(next, freeze({ n: 1 }), {}, 'k'), next);
});

test('log never alters an update in the real dispatch path', () => {
  const logger = capture();
  const s = fakeScope({ on: { inc: st => ({ ...st, n: st.n + 1 }) }, middleware: [log({ logger })] }, { n: 0 });
  start(s);
  send(s, 'inc');
  assert.equal(s.state.n, 1);
  assert.deepEqual(logger.lines, [['[glyph] form inc changed', { n: [0, 1] }]]);
});

test('slice: an inner adjust replaces only the branch', () => {
  const hook = slice('form', next => (next.n > 3 ? { ...next, n: 3 } : next));
  const prev = freeze({ form: { n: 1 }, other: { z: 1 } });
  const next = freeze({ form: { n: 9 }, other: prev.other });
  const out = hook.update(next, prev, {}, 'k');
  assert.deepEqual(out, { form: { n: 3 }, other: { z: 1 } });
  assert.equal(out.other, prev.other);
});

test('slice: an inner approve returns next itself; an unchanged branch skips the hooks', () => {
  let calls = 0;
  const hook = slice(['a', 'b'], n => (calls++, n));
  const prev = freeze({ a: { b: 1 }, c: 1 });
  const next = freeze({ a: prev.a, c: 2 });
  assert.equal(hook.update(next, prev, {}, 'k'), next);
  assert.equal(calls, 0);
  const moved = freeze({ a: { b: 2 }, c: 1 });
  assert.equal(hook.update(moved, prev, {}, 'k'), moved);
  assert.equal(calls, 1);
});

test('slice: an inner reject rejects the whole update', () => {
  const hook = slice('form', (next, prev) => (next.n > 3 ? prev : next));
  const ctx = guardCtx('form');
  const prev = wrap({ form: { n: 1 }, other: 1 }, ctx);
  const next = wrap({ form: { n: 9 }, other: 2 }, ctx);
  assert.equal(hook.update(next, prev, {}, 'k'), prev);
  const s = fakeScope({ on: { go: st => ({ form: { n: 9 }, other: 2 }) }, middleware: [hook] }, { form: { n: 1 }, other: 1 });
  const before = s.state;
  send(s, 'go');
  assert.equal(s.state, before);
});

test('slice: inner hooks chain and see the previous result; works on proxies', () => {
  const seen = [];
  const hook = slice('f', n => ({ ...n, n: n.n + 1 }), (n, p) => (seen.push([n.n, p.n]), n));
  const ctx = guardCtx('form');
  const out = hook.update(wrap({ f: { n: 5 }, o: 1 }, ctx), wrap({ f: { n: 1 }, o: 1 }, ctx), {}, 'k');
  assert.deepEqual(seen, [[6, 1]]);
  assert.deepEqual(freeze(out), { f: { n: 6 }, o: 1 });
});

test('slice: factory and hook errors', () => {
  assert.throws(() => slice('', n => n), /\[glyph\] slice\(path\): path must name a field/);
  assert.throws(() => slice([], n => n), /\[glyph\] slice\(path\): path must name a field/);
  const bad = slice('f', () => undefined);
  assert.throws(() => bad.update(freeze({ f: 2 }), freeze({ f: 1 }), {}, 'k'), /\[glyph\] slice "f": middleware returned undefined/);
});

function memory() {
  const data = new Map();
  return { data, get: k => data.get(k), set: (k, v) => data.set(k, v), remove: k => data.delete(k) };
}

test('slice with persist restores into and saves only the branch', () => {
  const be = memory();
  be.data.set('glyph:form:draft', { text: 'saved' });
  const s = fakeScope({
    on: { text: (st, e) => ({ ...st, draft: { ...st.draft, text: e.detail } }), other: st => ({ ...st, other: st.other + 1 }) },
    middleware: [slice('draft', persist(be))],
  }, { draft: { text: '' }, other: 0 });
  start(s);
  assert.deepEqual({ ...s.state.draft }, { text: 'saved' });
  assert.equal(s.state.other, 0);
  send(s, 'text', 'typed');
  assert.deepEqual(be.data.get('glyph:form:draft'), { text: 'typed' });
  const writes = [];
  be.set = (k, v) => writes.push([k, v]);
  send(s, 'other');
  assert.deepEqual(writes, []);
  assert.equal(s.state.other, 1);
});

test('slice with validate scopes the rules to the branch, including start', () => {
  const s = fakeScope({ middleware: [slice('f', validate({ name: v => v.length > 1 || 'short' }))] }, { f: { name: '' }, keep: 1 });
  start(s);
  assert.deepEqual({ ...s.state.f.errors }, { name: 'short' });
  assert.equal(s.state.f.valid, false);
  assert.equal('errors' in s.state, false);
});

test('slice scoped ctl: name, props and signal', () => {
  const seen = [];
  const hook = slice('a.b', { start: ctl => seen.push([ctl.name, ctl.props, ctl.signal]) });
  const ctl = { name: 'form', props: { x: '1' }, signal: new AbortController().signal, update() {} };
  hook.start(ctl);
  assert.deepEqual(seen, [['form:a.b', ctl.props, ctl.signal]]);
});
