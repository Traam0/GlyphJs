# Reference

Full types live in [`src/index.d.ts`](../src/index.d.ts), [`src/persist.d.ts`](../src/persist.d.ts) and [`src/middleware.d.ts`](../src/middleware.d.ts).

## Exports

```js
import { start, get, set, update, merge, push, remove, toggle } from '@traam0/glyphjs';
import { persist, local, cookie, idb } from '@traam0/glyphjs/persist';
import { validate, reject, log, slice, history, allow, derive, when, only, except } from '@traam0/glyphjs/middleware';
```

### start

`start(options?) → { stop(), stats }`. See [Loading](loading.md#start-options) for the options.

### Helpers

See [Helpers](helpers.md).

### persist

`persist(backend, { key?, pick? })` returns a middleware adapter. See [Persistence](middleware.md#persistence).

### Shipped middleware

`validate(rules, { into?, valid? })`, `reject(when)`, `log({ label?, filter?, logger? })`, `slice(path, ...entries)`, `history({ undo?, redo?, limit?, field?, skip? })`, `allow(transitions, { field? })`, `derive(fields)`, `when(test, ...entries)`, `only(keys, ...entries)` and `except(keys, ...entries)`. Middleware objects may also carry `keys`, see [Keys owned by middleware](middleware.md#keys-owned-by-middleware). See [Shipped middleware](middleware.md#shipped-middleware).

## Attributes

| Attribute | On | Meaning |
| --- | --- | --- |
| `data-c="name"` | scope root | loads `<base>name.js` and mounts it |
| `data-ref="name"` | element in a scope | names an element for views, event keys and `send` |
| `data-load` | scope root | `visible`, `eager`, `idle` or `interaction` |
| `data-key` | list item | identity for keyed lists; adopted on first render |
| `data-template="name"` | `<template>` in a scope | markup cloned for new list items |
| `data-*` | scope root | props, passed to `init` as strings |

## Component module

| Export | Signature |
| --- | --- |
| `init` | `({ root, refs, props }) → state` |
| `on` | `{ [key]: (state, event) → state \| [state, ...messages] }` |
| `view` | `{ [ref]: (state, stores) → patch }` |
| `tasks` | `{ [key]: (state, event, io) → any \| { mode, debounce, throttle, run } }` |
| `uses` | `StoreModule[]` |
| `middleware` | `Array<(next, prev, event, key) → state \| { keys?, update?, start?, commit? }>` |
| `prevent` | `string[]` of event keys or types |

## Store module

| Export | Signature |
| --- | --- |
| `name` | `string` (required) |
| `init` | `() → state` |
| `on` | `{ [event]: (state, event) → state }` |
| `middleware` | as for components |

## Event keys

`event@ref`, `event`, `child:event`, `store/event`, `mount`, `unmount`. See [Events](events.md#event-keys).

## Event snapshot

`type`, `detail`, `key`, `value`, `checked`, `dataset`, `targetRef`, `itemKey`, `form`. See [Events](events.md#the-event-snapshot).

## Messages

`{ emit, detail }`, `{ send, event, detail }` (`send` is a ref or an array of refs), `{ dispatch, detail }`. See [Messages](events.md#messages).

## Patch keys

`text`, `hidden`, `disabled`, `value`, `checked`, `attrs`, `aria`, `class`, `style`, `list`. See [Views](views.md#patch-vocabulary).

## io

`emit`, `send`, `dispatch`, `fetch`, `storage`, `clipboard`, `timer`, `signal`. See [Tasks](tasks.md#the-io-object).

## Errors

Every error starts with `[glyph]`, names the component (its `data-c`) and the key or ref involved, and says what to do. Errors in a reducer, view or task are reported without stopping other components.

| Message mentions | Cause |
| --- | --- |
| `cannot change state.…` | state was mutated; return a new object instead |
| `state read after the component unmounted` | async work kept running; stop when `io.signal` aborts |
| `reducer returned undefined` | a reducer forgot to return the state |
| `middleware returned undefined` | an update hook forgot to return `next`, `prev` or a state |
| `unknown message` | a reducer returned something other than `emit`, `send` or `dispatch` |
| `cannot send … to …` | the target ref is not a child `data-c` element; with an array, nothing is delivered |
| `send needs at least one ref` | `send` was an empty array |
| `cannot have both debounce and throttle` | a task sets both; pick one |
| `debounce must be a positive number` | `debounce` or `throttle` is not a number above 0 |
| `no store for …` | the store is not listed in `uses` |
| `view "x" has no data-ref="x"` | a view names a ref the markup does not have |
| `unknown patch key` | a patch used a key outside the vocabulary |
| `refusing to set "on…" attribute` | event handler attributes are never written |
| `no <template data-template>` | a list needs a template for new items |
| `list keys … must be unique` | two list items share a key |
| `could not load …` | the module URL failed to import |
| `invalid data-c` | the name has characters other than letters, digits, `-` and `_` |
| `init failed` / `task "x" failed` | the function threw; the cause is attached |

## Security

GlyphJs never evaluates strings: no `eval`, no `new Function`, no `innerHTML`. It works under a strict Content Security Policy such as `script-src 'self'`, and it refuses to write `on*` attributes.

## Browser support

Modern evergreen browsers with ES modules, `Proxy`, `AbortController`, `MutationObserver` and `queueMicrotask`. `IntersectionObserver` and `requestIdleCallback` are used when available, with fallbacks.
