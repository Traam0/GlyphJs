# Loading

Modules load lazily. A scope's module is imported only when the scope needs it, and once per URL however many instances the page has.

## data-load

| Value | The module loads |
| --- | --- |
| `visible` (default) | when the scope comes within `200px` of the viewport |
| `eager` | right away |
| `idle` | when the browser is idle (`requestIdleCallback`, with a fallback) |
| `interaction` | only when the user interacts with the scope |

```html
<nav data-c="menu" data-load="eager">…</nav>
<section data-c="comments" data-load="idle">…</section>
<form data-c="newsletter" data-load="interaction">…</form>
```

Set the default for the page with `start({ load })`.

## Early interactions are replayed

Until a module loads, the page is plain HTML. GlyphJs captures `click`, `input`, `change`, `submit` and `keydown` on scopes that have not mounted, loads their modules, and replays the events once they mount. A click before the module arrives is not lost.

A captured `submit` is held. If no key of the mounted component matches it, the form is submitted natively.

Change the captured types with `start({ replay: [...] })`.

## Added and removed markup

A `MutationObserver` follows the page:

- scopes added later, by a server fragment or another library, are discovered and loaded by their `data-load`;
- scopes removed from the page are unmounted: tasks abort, listeners are removed and state access is revoked.

This makes GlyphJs work alongside tools that swap HTML from the server.

## start options

```js
const glyph = start({
  base: 'components/',
  load: 'visible',
  margin: '200px',
  replay: ['click', 'input', 'change', 'submit', 'keydown'],
});
```

| Option | Default | Purpose |
| --- | --- | --- |
| `base` | `'components/'` | where component modules live, relative to the page |
| `load` | `'visible'` | default `data-load` strategy |
| `margin` | `'200px'` | `IntersectionObserver` root margin for `visible` |
| `replay` | the five types above | events captured before a module loads |

`start` returns `{ stop, stats }`. `stop()` disconnects the observers and unmounts every scope. `stats.views` counts view runs per `component.ref`, and `stats.tasks` counts running tasks; both are useful for checking that an update re-ran only what it should.
