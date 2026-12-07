# Components

A component is an ES module named after its `data-c` value. It describes behavior with plain exports; there are no classes, instances or methods.

```js
export const init = ({ root, refs, props }) => state;
export const on = { 'event@ref': (state, event) => nextState };
export const view = { ref: state => patch };
export const tasks = { 'event@ref': async (state, event, io) => {} };
export const uses = [storeModule];
export const middleware = [(next, prev, event, key) => next];
export const prevent = ['submit'];
```

Every export is optional.

| Export | Pure | Purpose |
| --- | --- | --- |
| `init` | reads only | First state, read from the markup |
| `on` | yes | [Reducers](events.md) by event key |
| `view` | yes | [Patches](views.md) by ref name |
| `tasks` | no | [Side effects](tasks.md) by event key |
| `uses` | | [Stores](stores.md) this component reads and dispatches to |
| `middleware` | `update` hooks are | [Hooks](middleware.md) every update passes through |
| `prevent` | | Event keys or types whose default action is prevented |

## Scopes

An element with `data-c` is a scope. The module for `data-c="price-calculator"` is `components/price-calculator.js`, resolved against the page; change the folder with [`start({ base })`](reference.md#start). Names may contain letters, digits, `-` and `_`.

Two elements with the same `data-c` are two independent instances with their own state.

Scopes can nest. A nested scope is its own component: its refs and events belong to it, not to the parent.

## Refs

`data-ref` names an element inside the scope. `refs.name` is the first element with that name that belongs to this scope, which excludes:

- elements inside a nested `data-c` scope (the nested root itself counts, so a parent can `send` to it);
- elements inside a keyed list item (those are reached through the [list patch](views.md#lists)).

Refs are read-only in `init` and are the targets of views.

## Props

Props are the root's `data-*` attributes, minus `data-c`, `data-load` and `data-ref`, as strings:

```html
<div data-c="price-calculator" data-rate="0.002" data-currency="EUR">
```

```js
export const init = ({ props }) => ({ rate: Number(props.rate), currency: props.currency });
```

## init

`init({ root, refs, props })` returns the first state. Read whatever the server rendered: text, input values, `data-key`ed children, or JSON in a `<script type="application/json" data-ref="data">`.

```js
export const init = ({ refs }) => ({
  items: JSON.parse(refs.data.textContent),
  query: refs.query.value,
});
```

`init` must not write to the DOM. If it throws, the component does not mount and a `[glyph]` error names it.

State is deep-frozen after `init` and after every update. Keep top-level state an object.

## Lifecycle

- **mount**: after `init`, the first render is scheduled and the `mount` event runs. Use a `mount` task to load data that is not in the page.
- **unmount**: when the root leaves the DOM, the `unmount` reducer runs synchronously, every task's `io.signal` aborts, listeners are removed and further reads of the state throw.

Adding the element back mounts a fresh instance from its markup.

## Talking to other components

Components never call each other. They exchange named events:

- a child **emits** a public event that bubbles to its parents;
- a parent **sends** an event to a child it holds as a ref;
- anyone **dispatches** to a [store](stores.md).

See [messages](events.md#messages).
