# Helpers

Pure, path-based immutable updates for reducers. Each returns the **same object** when nothing changed, which keeps change detection precise: views that read an untouched branch don't run again.

```js
import { get, set, update, merge, push, remove, toggle } from '@traam0/glyphjs';
```

Paths are dot strings (`'user.address.city'`, `'items.0.done'`) or arrays of keys. `''` or `[]` is the root.

| Helper | Returns |
| --- | --- |
| `get(obj, path)` | the value at `path` |
| `set(obj, path, value)` | a copy with `value` at `path` |
| `update(obj, path, fn)` | a copy with `fn(current)` at `path` |
| `merge(obj, path, part)` | a copy with `part` shallow-merged into the object at `path` |
| `push(obj, path, ...items)` | a copy with `items` appended to the array at `path` |
| `remove(obj, path, which)` | a copy without the items at `path` matching an index or a predicate `(item, i) => boolean` |
| `toggle(obj, path)` | a copy with the boolean at `path` flipped |

Missing objects and arrays along the path are created; a numeric key creates an array.

```js
export const on = {
  'input@name': (s, e) => set(s, 'user.name', e.value),
  'click@add': (s, e) => push(s, 'items', { id: e.dataset.id, done: false }),
  'click@toggle': (s, e) => update(s, 'items', items => items.map(i => (i.id === e.itemKey ? { ...i, done: !i.done } : i))),
  'click@clear': s => remove(s, 'items', item => item.done),
  'click@details': s => toggle(s, 'open'),
};
```

```js
set(state, 'user.name', state.user.name) === state; // true: nothing changed
```
