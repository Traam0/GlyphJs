# Events and reducers

Events are the only input. Each key in `on` names an event; its value is a **reducer** that returns the next state.

```js
export const on = {
  'input@query': (s, e) => ({ ...s, query: e.value }),
  'click@clear': s => ({ ...s, query: '' }),
};
```

Reducers are pure: no DOM, no globals, no time, no randomness, no I/O. They receive frozen state and a frozen event snapshot, and return a new object. Returning the same state means nothing changed.

## Event keys

| Key | Matches |
| --- | --- |
| `click@save` | a DOM `click` on the ref `save`, or inside it |
| `submit` | any `submit` event reaching the scope root |
| `picker:change` | an event emitted by a child component |
| `results` | an event emitted by this component's own task (`io.emit('results')`) |
| `reset` | an event sent by a parent (`{ send: 'ref', event: 'reset' }`) |
| `cart/item-added` | an event handled by the `cart` store, which must be in `uses` |
| `mount`, `unmount` | lifecycle |

A key without `@` matches any event of that type that reaches the root, whatever its source. Listeners are delegated: one capturing listener per event type on the scope root, so `focus` and `blur` work too.

## The event snapshot

Reducers never see the live DOM event. They get a frozen snapshot:

| Field | Value |
| --- | --- |
| `type` | event type, or the sent / emitted / store event name |
| `detail` | `CustomEvent.detail` or the message `detail`, deep-frozen |
| `key` | `KeyboardEvent.key` |
| `value` | `.value` of the matched ref (or the target for root keys) |
| `checked` | `.checked` of the matched ref (or the target) |
| `dataset` | copy of the matched ref's `data-*` |
| `targetRef` | name of the matched ref |
| `itemKey` | `data-key` of the closest list item inside this scope |
| `form` | for events whose target is a `<form>`: its fields as an object |

```js
export const on = {
  'click@remove': (s, e) => ({ ...s, items: s.items.filter(i => i.id !== e.itemKey) }),
  submit: (s, e) => ({ ...s, sent: e.form }),
};
```

## Preventing defaults

A snapshot has no `preventDefault`. Declare it instead:

```js
export const prevent = ['submit', 'keydown@draft'];
```

Entries are event keys or plain event types.

## Messages

A reducer may return `[nextState, ...messages]` to talk to other components:

```js
export const on = {
  'click@pick': (s, e) => [
    { ...s, picked: e.itemKey },
    { emit: 'picker:change', detail: { id: e.itemKey } },
  ],
};
```

| Message | Effect |
| --- | --- |
| `{ emit: 'picker:change', detail }` | dispatch a bubbling `CustomEvent` from this scope's root |
| `{ send: 'childRef', event: 'reset', detail }` | deliver `reset` to the child scope whose root is ref `childRef` |
| `{ send: ['a', 'b'], event: 'reset', detail }` | deliver `reset` to each listed child, in array order |
| `{ dispatch: 'cart/item-added', detail }` | deliver `item-added` to the `cart` store |

Messages are delivered after the state is committed. If [middleware](middleware.md) rejects the update, its messages are dropped too.

A `send` to a child whose module has not loaded yet is held, the child is loaded, and the event is delivered once it mounts.

`send` takes one ref or a non-empty array of refs:

```js
export const on = {
  'click@reset': s => [s, { send: ['adults', 'kids', 'infants'], event: 'reset', detail: { count: 0 } }],
};
```

All refs are checked before anything is delivered. If one is not a child `data-c` element, GlyphJs throws an error naming it and no child gets the event. An empty array is an error too. Duplicates are removed, keeping the first. Every child receives the same frozen event.

## Order of operations

Dispatch is run-to-completion. For each event:

1. the reducer runs;
2. middleware approves, rejects or adjusts the result;
3. the state is committed and deep-frozen;
4. messages are delivered (which may queue more events);
5. the task with the same key starts.

Events raised meanwhile wait their turn. Rendering happens once, at the end of the microtask, however many updates ran.
