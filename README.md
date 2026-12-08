<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
    <img src="docs/banner-light.svg" alt="GlyphJs: behavior for server-rendered HTML" width="640">
  </picture>
</p>

<p align="center">
  <strong>Add behavior to HTML your server already renders, with events and pure functions.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@traam0/glyphjs"><img src="https://img.shields.io/npm/v/@traam0/glyphjs?color=ff6a1f&label=npm" alt="npm version"></a>
  <img src="https://img.shields.io/badge/dependencies-0-5b8a00" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/build_step-none-5b8a00" alt="No build step">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-141414" alt="MIT license"></a>
</p>

<p align="center">
  <a href="docs/getting-started.md">Getting started</a> ·
  <a href="docs/components.md">Components</a> ·
  <a href="docs/events.md">Events</a> ·
  <a href="docs/views.md">Views</a> ·
  <a href="docs/tasks.md">Tasks</a> ·
  <a href="docs/reference.md">Reference</a>
</p>

---

Your page is complete before JavaScript loads. GlyphJs finds the parts that need behavior, loads a small module for each when it is needed, and keeps the DOM in sync with frozen state. You write plain functions; GlyphJs handles listeners, rendering, cancellation and cleanup.

```html
<div data-c="counter" data-step="1">
  <button data-ref="dec" type="button">−</button>
  <output data-ref="count">3</output>
  <button data-ref="inc" type="button">+</button>
</div>
```

```js
// components/counter.js
export const init = ({ refs, props }) => ({ count: Number(refs.count.textContent), step: Number(props.step) });

export const on = {
  'click@inc': s => ({ ...s, count: s.count + s.step }),
  'click@dec': s => ({ ...s, count: s.count - s.step }),
};

export const view = {
  count: s => ({ text: String(s.count) }),
  dec: s => ({ disabled: s.count <= 0 }),
};
```

```js
// app.js
import { start } from '@traam0/glyphjs';

start();
```

No classes, no instances, no templates in JavaScript. The `3` is already on the page; GlyphJs reads it, and each click runs a pure reducer.

## Why GlyphJs

- **HTML first.** Markup is the source of truth. Modules adopt it; they never rebuild it, so pages work, and stay fast, before and without JavaScript.
- **Pure by default.** `init` only reads, reducers return new state, views return patches. No DOM, no clock, no randomness: everything is testable with plain function calls.
- **Precise updates.** A read-tracking proxy records what each view uses. After an update only the views whose data changed run, and only the differences are written.
- **Effects contained.** Fetches, timers and storage live in tasks with concurrency modes (`latest`, `drop`, `queue`, `parallel`) and automatic cancellation on supersede or unmount.
- **Events only.** Components never call each other. They emit, send and dispatch named events, and share state through stores.
- **Lazy and resilient.** Modules load when visible, idle, or on interaction. Clicks before a module arrives are replayed. Markup added later is discovered; markup removed is cleaned up.
- **Safe by construction.** State is deep-frozen and mutation throws an error naming the component and path. No `eval`, no `innerHTML`: strict-CSP friendly.
- **Zero dependencies, no build step.** Native ES modules that run in the browser as written, with full TypeScript types.

## Install

```sh
npm install @traam0/glyphjs
```

Without a bundler, serve the package and import it by path: `import { start } from '/node_modules/@traam0/glyphjs/src/index.js'`.

## At a glance

```js
export const init = ({ root, refs, props }) => state;            // read the first state from the markup
export const on = { 'input@query': (s, e) => nextState };        // pure reducers by event key
export const view = { results: s => ({ list: { … } }) };         // pure patches by ref
export const tasks = { 'input@query': { mode: 'latest', debounce: 250, run } }; // side effects with io
export const uses = [cartStore];                                  // shared stores
export const middleware = [(next, prev) => next];                 // approve, reject or adjust updates
                                                                  // (validate, slice, log: @traam0/glyphjs/middleware)
export const prevent = ['submit'];                                // default actions to prevent
```

## Documentation

| Guide | What it covers |
| --- | --- |
| [Getting started](docs/getting-started.md) | Install, the first component, how the pieces fit |
| [Components](docs/components.md) | Scopes, refs, props, `init`, lifecycle |
| [Events and reducers](docs/events.md) | Event keys, snapshots, `prevent`, messages, order of operations |
| [Views and patches](docs/views.md) | The patch vocabulary, precise updates, keyed lists |
| [Tasks](docs/tasks.md) | Side effects, concurrency modes, the `io` object, cancellation |
| [Stores](docs/stores.md) | Shared state across components |
| [Middleware](docs/middleware.md) | Validation, guards, derived state, adapters, persistence, shipped middleware |
| [Helpers](docs/helpers.md) | Path-based immutable updates |
| [Loading](docs/loading.md) | `data-load` strategies, event replay, `start` options |
| [Testing](docs/testing.md) | Testing components as plain functions |
| [Reference](docs/reference.md) | Every export, attribute, key, message and error |

## Development

```sh
npm test
```

Tests use `node --test` and cover the pure core: helpers, freezing, read tracking, dispatch, messages, list diffing, tasks and middleware.

## License

[MIT](LICENSE)
