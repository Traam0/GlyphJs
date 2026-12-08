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
const totals = next => ({ ...next, total: next.items.reduce((sum, i) => sum + i.price, 0) });
```

Derived fields computed in middleware can never be stale, and reducers never mention them. For form errors, see [`validate`](#validate).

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

## Shipped middleware

`@traam0/glyphjs/middleware` has four ready-made entries. Each is a factory that returns something you put in a `middleware` list.

```js
import { validate, reject, log, slice } from '@traam0/glyphjs/middleware';
```

### validate

`validate(rules, { into?, valid? })` computes errors on every update and once on mount.

```js
export const middleware = [
  validate({
    name: v => v.trim().length >= 2 || 'Enter at least 2 characters',
    email: [v => v.includes('@') || 'Enter an email', v => v.length < 120 || 'Too long'],
    'address.zip': (v, state) => /^\d{5}$/.test(v) || 'Five digits',
  }),
];
```

- `rules` maps a field path (a dot path, as in the [helpers](helpers.md)) to a check or an array of checks.
- A check is `(value, state)`. Return `true` or nothing for valid, a string for the error message, or `false` for the message `'Invalid'`. With an array, the first failing check wins.
- `into` (default `'errors'`) is the top-level field that receives `{ path: message }` for failing fields only. It is an empty object when all fields pass.
- `valid` (default `'valid'`) is the top-level field that receives a boolean. Pass `false` to not write it.
- When the errors and the boolean are already in the state, the same state object is returned, so views do not run again.
- It never rejects. Deciding when to show errors stays in your views and state.
- Checks must not mutate. A check that throws is a bug and the error is reported.

### reject

`reject(when)` rejects the update when `when(next, prev, event, key)` returns a truthy value. The update's messages and task are dropped, as for any rejection.

```js
export const middleware = [
  reject((next, prev, event, key) => next.qty > next.stock),
];
```

`when` must be a function, or `reject` throws when the module loads.

### log

`log({ label?, filter?, logger? })` prints one line per update and never changes the decision.

```js
export const middleware = [validate(rules), log()];
```

```
[glyph] signup input@email changed { email: ['', 'a'], valid: [false, false] }
```

The verdict is `rejected` (the update was refused by an earlier hook), `no change`, or `changed`. For `changed`, the second argument maps each top-level field that differs to `[before, after]`.

| Option | Default | Purpose |
| --- | --- | --- |
| `label` | component or store name | text shown in each line |
| `filter` | none | `(key, event) => false` skips that update |
| `logger` | `console` | any object with a `log` method |

- Put `log()` last to see the final verdict of the hooks before it. Put it first to see the reducer's raw output.
- The default label comes from the `start` hook. If one `log()` instance is shared by several modules, the most recent `start` wins, so call `log()` in each module.
- Errors from the logger are swallowed.

### slice

`slice(path, ...entries)` runs middleware on one branch of the state. `path` is a dot path or an array of keys. The entries are the same functions or `{ update, start, commit }` objects you would put in the list.

```js
import { slice, validate } from '@traam0/glyphjs/middleware';
import { persist, local } from '@traam0/glyphjs/persist';

export const middleware = [
  slice('form', validate(rules), persist(local, { key: 'signup-form' })),
];
```

- Inner `update` hooks get the branch as `next` and `prev`, and run only when that branch changed.
- If an inner hook rejects (returns the `prev` it was given), the whole update is rejected.
- If the branch changed, only the branch is replaced; other branches keep their identity.
- Inner `start` and `commit` hooks get the branch, and a ctl whose `name` is `<name>:<path>` and whose `update` changes only the branch. So `persist` inside a slice saves and restores only the branch, and its default key becomes `glyph:<name>:<path>`.
- An empty path throws when the module loads.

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
