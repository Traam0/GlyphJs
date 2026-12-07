# Getting started

GlyphJs adds behavior to HTML that is already complete. The server, or a static file, renders the page. GlyphJs finds the elements that need behavior, loads a small module for each, and keeps them in sync with state.

## Install

```sh
npm install @traam0/glyphjs
```

There is no build step. The package is native ES modules, so you can also serve `node_modules/@traam0/glyphjs/src/` as is and import it by path.

## 1. Render the HTML

```html
<div data-c="counter" data-step="1">
  <button data-ref="dec" type="button" aria-label="Decrease">−</button>
  <output data-ref="count">3</output>
  <button data-ref="inc" type="button" aria-label="Increase">+</button>
</div>

<script type="module" src="/app.js"></script>
```

- `data-c="counter"` marks a **scope** and names its module.
- `data-ref` names the elements the module reads and writes.
- `data-step` is a **prop**: every `data-*` on the scope root except `data-c`, `data-load` and `data-ref`.

Without JavaScript, the page still shows `3`.

## 2. Start GlyphJs

```js
// app.js
import { start } from '@traam0/glyphjs';

start();
```

Without a bundler, import by path instead: `import { start } from '/node_modules/@traam0/glyphjs/src/index.js'`.

## 3. Write the module

`start()` imports `components/counter.js`, relative to the page, when the scope scrolls into view.

```js
// components/counter.js
export const init = ({ refs, props }) => ({
  count: Number(refs.count.textContent),
  step: Number(props.step),
});

export const on = {
  'click@inc': s => ({ ...s, count: s.count + s.step }),
  'click@dec': s => ({ ...s, count: s.count - s.step }),
};

export const view = {
  count: s => ({ text: String(s.count) }),
  dec: s => ({ disabled: s.count <= 0 }),
};
```

- `init` reads the first state from the markup. It never writes to the DOM.
- `on` maps event keys to **reducers**: `(state, event) → nextState`.
- `view` maps ref names to **patches**: what the element should show for a given state.

Clicking `+` runs the reducer and commits the new frozen state. Only the views that read `count` run again, and only what changed is written.

## Next

- [Components](components.md): scopes, refs, props and `init`
- [Events and reducers](events.md): event keys, snapshots and messages
- [Views and patches](views.md): everything a view can write, including keyed lists
- [Tasks](tasks.md): fetches, timers and other side effects
