# Stores

A store is shared state with reducers and no DOM. Any number of components can read it and dispatch to it.

```js
// stores/cart.js
export const name = 'cart';

export const init = () => ({ items: [] });

export const on = {
  'item-added': (s, e) => ({ ...s, items: [...s.items, e.detail] }),
  'item-removed': (s, e) => ({ ...s, items: s.items.filter(i => i.id !== e.detail.id) }),
};
```

| Export | Purpose |
| --- | --- |
| `name` | required; the prefix of its event keys |
| `init()` | first state; takes no arguments |
| `on` | reducers by event name |
| `middleware` | [hooks](middleware.md), as for components |

A store is created the first time a mounted component uses it, and lives as long as the page.

## Using a store

```js
import * as cart from '../stores/cart.js';

export const uses = [cart];

export const on = {
  'click@add': (s, e) => [s, { dispatch: 'cart/item-added', detail: { id: e.itemKey } }],
};

export const view = {
  count: (s, stores) => ({ text: String(stores.cart.items.length) }),
};
```

- Views receive `(state, stores)`, keyed by store name. Store reads are tracked like state reads, so only views that read the changed part run again.
- Dispatch with a message, `{ dispatch: 'cart/item-added', detail }`, or from a task with `io.dispatch`.
- A component can react after a store handled an event by using the same key, `'cart/item-added'`, in its own `on` or `tasks`.
