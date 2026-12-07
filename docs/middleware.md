# Middleware

Middleware sees every update of a component or store, after the reducer and before the state is committed.

```js
export const middleware = [
  (next, prev, event, key) => next,
];
```

## Update hooks

An update hook is pure. It receives the proposed state, the current state, the event snapshot and the event key, and returns one of:

| Return | Effect |
| --- | --- |
| `next` | approve |
| `prev` | reject: the update's messages and task are dropped too |
| a new state | adjust |

Hooks run in order; each receives the previous hook's result. When middleware overrides the reducer, every view runs again, so form controls snap back to the state instead of keeping what the user typed.

### Adjust

```js
const clamp = (next, prev) => {
  const qty = Math.min(next.stock, Math.max(1, Math.round(Number(next.qty)) || prev.qty));
  return qty === next.qty ? next : { ...next, qty };
};
```

### Reject

```js
const FLOW = { cart: ['paid'], paid: ['shipped', 'refunded'], shipped: ['delivered'] };

const guard = (next, prev) =>
  next.status === prev.status || FLOW[prev.status]?.includes(next.status) ? next : prev;
```

### Derive

```js
const validate = next => ({ ...next, errors: errorsOf(next.values) });
```

Derived fields computed in middleware can never be stale, and reducers never mention them.

## Adapters

An object with `start` and `commit` hooks connects state to the outside world. Those two hooks are impure; an `update` hook on the same object stays pure.

```js
const logger = {
  start(ctl) {},
  commit(state, prev, ctl) { console.log(ctl.name, prev, '→', state); },
};
```

| Hook | Runs |
| --- | --- |
| `start(ctl)` | on mount, or when a store is first used |
| `commit(state, prev, ctl)` | after each committed change |

`ctl` has `name`, `props`, `signal` and `update(fn)`. `ctl.update(state => nextState)` queues an update that still passes through the update hooks, so data restored from outside is validated like any other change.

## Persistence

`@traam0/glyphjs/persist` is an adapter that saves state and restores it on mount.

```js
import { persist, local } from '@traam0/glyphjs/persist';

export const middleware = [
  next => (next.text.length > 280 ? { ...next, text: next.text.slice(0, 280) } : next),
  persist(local, { key: 'draft', pick: ['text'] }),
];
```

| Option | Default | Purpose |
| --- | --- | --- |
| `key` | `glyph:<name>` | storage key, or `ctl => key` for per-instance keys |
| `pick` | whole state | top-level fields to save and restore |

| Backend | Storage |
| --- | --- |
| `local` | `localStorage`, JSON; restores before the first render |
| `cookie` | a cookie (path `/`, one year, `SameSite=Lax`), so the server can render the saved state; keep it under ~4 KB |
| `idb` | IndexedDB database `glyph`, store `state`; restores shortly after mount |

Any `{ get, set, remove }` object works as a backend. `get` may return a promise. Backends must not throw.
