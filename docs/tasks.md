# Tasks

Tasks are the only place for side effects. A task shares its key with a reducer: the reducer runs first, then the task starts with the new state.

```js
export const on = {
  'input@query': (s, e) => ({ ...s, query: e.value, loading: true }),
  results: (s, e) => ({ ...s, results: e.detail, loading: false }),
};

export const tasks = {
  'input@query': {
    mode: 'latest',
    run: async (s, e, io) => {
      await io.timer.delay(250);
      const res = await io.fetch(`/search?q=${encodeURIComponent(s.query)}`);
      io.emit('results', await res.json());
    },
  },
};
```

A task is a function `(state, event, io)` or `{ mode, run }`. Its state argument is a snapshot from when it started, so results come back as events and a reducer merges them into the state as it is by then.

## Concurrency modes

| Mode | When a new run starts while one is busy |
| --- | --- |
| `latest` (default) | abort the running one, start the new one |
| `drop` | ignore the new run |
| `queue` | run it after the current one, in order |
| `parallel` | run both |

`latest` plus `io.timer.delay` is a debounce. `drop` stops double submits. `queue` keeps saves in click order.

## The io object

| Member | Purpose |
| --- | --- |
| `emit(name, detail)` | raise an event on this scope (and bubble it to parents) |
| `send(ref, event, detail)` | deliver an event to a child scope |
| `dispatch('store/event', detail)` | deliver an event to a store |
| `fetch(input, init)` | `fetch` with `signal` attached |
| `storage.get(key, fallback)` / `set` / `remove` | JSON in `localStorage`; never throws |
| `clipboard.write(text)` | resolves to `{ ok: true }` or `{ ok: false, error }` |
| `timer.delay(ms)` | resolves after `ms`; rejects when cancelled |
| `timer.every(ms, fn)` | calls `fn` until cancelled; returns a stop function |
| `signal` | an `AbortSignal` for anything else |

## Cancellation

Each run gets its own `io.signal`. It aborts when:

- a newer run supersedes it (`latest`);
- the component unmounts;
- the run settles, which releases intervals and listeners it started.

After the signal aborts, `emit`, `send` and `dispatch` do nothing, `fetch` rejects and `timer.delay` rejects. Errors from aborted runs are ignored; other errors are reported with the component and task key.

A long-lived task, such as a ticker started on `mount`, awaits its signal:

```js
export const tasks = {
  mount: async (s, e, io) => {
    io.timer.every(1000, () => io.emit('tick'));
    await new Promise(resolve => io.signal.addEventListener('abort', resolve));
  },
};
```
