# Testing

Reducers, views, middleware and helpers are plain functions, so they are tested without a browser, a DOM or a framework. These examples use `node:test`.

## Reducers and views

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { init, on, view } from '../components/counter.js';

test('init reads the rendered count and the step prop', () => {
  const s = init({ refs: { count: { textContent: '3' } }, props: { step: '2' } });
  assert.deepEqual(s, { count: 3, step: 2 });
});

test('inc adds the step', () => {
  assert.equal(on['click@inc']({ count: 3, step: 2 }).count, 5);
});

test('dec is disabled at zero', () => {
  assert.deepEqual(view.dec({ count: 0 }), { disabled: true });
});
```

An event snapshot is a plain object: pass only the fields the reducer reads.

```js
const next = on['input@query']({ query: '' }, { type: 'input', value: 'tea' });
```

## Messages

Reducers that talk to other components return an array:

```js
const [state, message] = on['click@pick']({ picked: null }, { itemKey: 'a1' });
assert.deepEqual(message, { emit: 'picker:change', detail: { id: 'a1' } });
```

## Middleware

```js
import { clamp } from '../components/quantity.js';

test('clamp keeps quantity within stock', () => {
  assert.equal(clamp({ qty: 99, stock: 7 }, { qty: 1, stock: 7 }).qty, 7);
});
```

## Tasks

Tasks take `io` as an argument, so a fake is enough:

```js
test('search emits results', async () => {
  const emitted = [];
  const io = {
    timer: { delay: async () => {} },
    fetch: async () => ({ json: async () => ['tea'] }),
    emit: (name, detail) => emitted.push([name, detail]),
  };
  await tasks['input@query'].run({ query: 'te' }, {}, io);
  assert.deepEqual(emitted, [['results', ['tea']]]);
});
```

## Freezing in tests

In the browser, state is deep-frozen. To catch accidental mutation in tests as well, freeze your fixtures with `Object.freeze` (recursively for nested data).
