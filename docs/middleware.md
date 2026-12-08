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

For a state machine on one field, see [`allow`](#allow).

### Derive

```js
const totals = next => ({ ...next, total: next.items.reduce((sum, i) => sum + i.price, 0) });
```

Derived fields computed in middleware can never be stale, and reducers never mention them. See [`derive`](#derive), and for form errors [`validate`](#validate).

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

### Keys owned by middleware

Middleware normally runs only for keys that have a reducer, and only when the reducer changed something. An object entry can instead claim event keys with `keys`:

```js
export const middleware = [
  { keys: ['click@undo'], update: (next, prev, event, key) => next },
];
```

- For an owned key, DOM listeners are bound even with no reducer or task, and a missing reducer counts as `s => s`.
- The `update` hooks always run for an owned key, even when the reducer returned the same state.
- Other keys behave as before: no reducer, nothing happens.
- A store's middleware can own store event names, so `{ dispatch: 'doc/undo' }` reaches it with no reducer in the store's `on`.
- `slice`, `when`, `only` and `except` expose the union of their entries' `keys`, so ownership works through nesting. `slice` runs its inner hooks for an owned key even when its branch did not change.
- Lifecycle keys (`mount`, `unmount`) and store keys (`cart/added`) never bind DOM listeners.

## Shipped middleware

`@traam0/glyphjs/middleware` has ten ready-made entries. Each is a factory that returns something you put in a `middleware` list.

```js
import { validate, reject, log, slice, history, allow, derive, when, only, except } from '@traam0/glyphjs/middleware';
```

### Ordering

Put adjusters before checkers: `derive` before `validate`, `allow` and `reject`, so rules read fresh derived fields. Put `history` after anything that can reject, so a rejected change never becomes an undo step. Put `log` last to see the final verdict.

```js
export const middleware = [derive(fields), validate(rules), allow(FLOW), history(), log()];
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

`slice(path, ...entries)` runs middleware on one branch of the state. `path` is a dot path or an array of keys. The entries are the same functions or `{ keys, update, start, commit }` objects you would put in the list.

```js
import { slice, validate } from '@traam0/glyphjs/middleware';
import { persist, local } from '@traam0/glyphjs/persist';

export const middleware = [
  slice('form', validate(rules), persist(local, { key: 'signup-form' })),
];
```

- Inner `update` hooks get the branch as `next` and `prev`, and run only when that branch changed, or when the key is one of their owned `keys`.
- If an inner hook rejects (returns the `prev` it was given), the whole update is rejected.
- If the branch changed, only the branch is replaced; other branches keep their identity.
- Inner `start` and `commit` hooks get the branch, and a ctl whose `name` is `<name>:<path>` and whose `update` changes only the branch. So `persist` inside a slice saves and restores only the branch, and its default key becomes `glyph:<name>:<path>`.
- An empty path throws when the module loads.

### history

`history({ undo?, redo?, limit?, field?, skip? })` adds undo and redo. Reducers know nothing about it, and the undo and redo keys need no reducer (see [Keys owned by middleware](#keys-owned-by-middleware)).

```js
import { history } from '@traam0/glyphjs/middleware';

export const middleware = [history({ undo: 'click@undo', redo: 'click@redo', skip: ['input@draft'] })];

export const view = {
  undo: s => ({ disabled: !s.history.past.length }),
  redo: s => ({ disabled: !s.history.future.length }),
};
```

| Option | Default | Purpose |
| --- | --- | --- |
| `undo` | `'undo'` | event key or array of keys that undo |
| `redo` | `'redo'` | event key or array of keys that redo |
| `limit` | `50` | most undo steps kept, oldest dropped; a positive integer or it throws at load |
| `field` | `'history'` | top-level field that holds `{ past, future }` |
| `skip` | `[]` | event keys whose changes apply but create no undo step |

- A snapshot is the state without the history field, frozen. Each change that alters a top-level value pushes one onto `past` and clears `future`.
- Undo with an empty `past` (or redo with an empty `future`) is a rejection: nothing happens.
- Restores, `start` hooks and other internal updates are never recorded.
- Put it after hooks that may reject. A change rejected by a later hook is still dropped, but one rejected by an earlier hook never reaches `history`.
- Inside a slice, `slice('doc', history({ undo: 'click@undo' }))` undoes only `state.doc` and keeps `state.doc.history`.

### allow

`allow(transitions, { field? })` guards one field with a state machine. `transitions` maps a current value to the values it may change to; a value missing from the map may not change at all. `field` is a dot path, default `'status'`.

```js
export const middleware = [
  allow({ cart: ['paid', 'cancelled'], paid: ['shipped', 'refunded'], shipped: ['delivered'] }, { field: 'status' }),
];
```

- An update that leaves the field unchanged passes. A change to an unlisted value is rejected, and its messages and task are dropped.
- It returns a plain update function and owns no keys.
- `transitions` must be an object of arrays, or `allow` throws when the module loads.
- To let some events bypass the guard, such as a reset button, wrap it in `except`:

```js
export const middleware = [except('click@reset', allow(FLOW, { field: 'status' }))];
```

### derive

`derive(fields)` writes computed top-level fields after every update and once on mount.

```js
export const middleware = [
  derive({
    subtotal: s => s.items.reduce((n, i) => n + i.price * i.qty, 0),
    count: s => s.items.length,
    empty: s => s.items.length === 0,
  }),
];
```

- Fields are computed in object order, and each function sees the fields derived before it.
- A value counts as unchanged if it is `Object.is` equal to the current one, or both are arrays or both plain objects with the same length or keys and `Object.is` equal entries (one level). The current value is kept, so identity holds.
- When every field is unchanged, the state itself is returned and views do not run again.
- It never rejects. Put it after hooks that adjust the inputs, and before `validate` if rules read derived fields.

### when, only and except

Run middleware only for some updates.

```js
import { when, only, except, validate, allow } from '@traam0/glyphjs/middleware';

export const middleware = [
  only('submit', validate(strictRules)),
  except('click@reset', allow(FLOW, { field: 'status' })),
  when((next, prev) => next.mode === 'edit', validate(editRules)),
];
```

- `when(test, ...entries)`: `test(next, prev, event, key)` is truthy to run the entries for that update. Otherwise the update passes through approved.
- `only(keys, ...entries)`: runs them only when the event key is listed. `keys` is a string or an array.
- `except(keys, ...entries)`: runs them for every key except those listed.
- Inner `update` hooks run in order, and an inner rejection rejects the whole update.
- Inner `start` and `commit` hooks always run: filters apply to updates only. A `persist` inside `only` still saves after every commit.
- They expose the union of their entries' `keys`, and the filter still applies to owned keys.
- `when` needs a function, and `only` and `except` need a non-empty key list, or they throw when the module loads.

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
