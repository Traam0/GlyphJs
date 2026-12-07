import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffPatch } from '../src/core/patch.js';

test('first patch writes everything', () => {
  assert.deepEqual(diffPatch(undefined, { text: 'a', hidden: false, class: { on: true } }), [
    ['text', 'a'], ['hidden', false], ['class', 'on', true],
  ]);
});

test('only changed keys are written', () => {
  const prev = { text: 'a', disabled: true, attrs: { title: 't' } };
  assert.deepEqual(diffPatch(prev, { text: 'a', disabled: false, attrs: { title: 't' } }), [['disabled', false]]);
});

test('value and checked are always emitted: the user changes them behind our back', () => {
  assert.deepEqual(diffPatch({ value: 'a', checked: true, text: 't' }, { value: 'a', checked: true, text: 't' }), [
    ['value', 'a'], ['checked', true],
  ]);
});

test('map entries that disappear are removed', () => {
  assert.deepEqual(diffPatch({ style: { color: 'red' }, aria: { busy: true } }, { style: {} }), [
    ['aria', 'busy', null], ['style', 'color', null],
  ]);
});

test('list patches always reconcile', () => {
  const list = { items: [], key: x => x, template: 'row' };
  assert.deepEqual(diffPatch({ list }, { list }), [['list', list]]);
});

test('unknown patch keys are rejected (html is out of scope)', () => {
  assert.throws(() => diffPatch({}, { html: '<b>' }), /\[glyph\] unknown patch key "html"/);
});
