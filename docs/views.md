# Views and patches

A view is a pure function of state that returns a **patch** for one ref. Views are keyed by ref name.

```js
export const view = {
  total: s => ({ text: format(s.total) }),
  error: s => ({ hidden: s.valid, text: s.message }),
  submit: s => ({ disabled: !s.valid, aria: { busy: s.sending } }),
};
```

Components that [use stores](stores.md) receive `(state, stores)`.

## Patch vocabulary

| Key | Writes |
| --- | --- |
| `text` | `textContent` |
| `hidden` | the `hidden` property |
| `disabled` | the `disabled` property |
| `value` | `.value`, compared with the live element |
| `checked` | `.checked`, compared with the live element |
| `attrs` | attributes; `null` or `false` removes, `true` sets empty; `on*` names are refused |
| `aria` | `aria-*` attributes; `null` removes |
| `class` | class names toggled by boolean |
| `style` | camelCase, kebab-case and `--custom` properties; `null` or `false` removes |
| `list` | a [keyed list](#lists) |

Each ref remembers its last patch, and only the differences are written. `value` and `checked` are compared with the element itself, because the user changes them between renders.

There is no `html` key. Markup comes from the server or from `<template>` elements, never from strings.

## Precise updates

Views read state through a read-only proxy that records every path they touch. After an update, a view runs again only if one of its paths changed, compared by reference. Immutable updates make this cheap: an untouched branch keeps its identity.

Writing to state from a view, or from anywhere, throws a `[glyph]` error that names the component and the path.

## Lists

```js
export const view = {
  rows: s => ({
    list: {
      items: s.rows,
      key: row => row.id,
      template: 'row',
      item: (row, i) => ({
        name: { text: row.name },
        done: { checked: row.done },
      }),
    },
  }),
};
```

```html
<ul data-ref="rows">
  <li data-key="a1"><span data-ref="name">Write docs</span> <input data-ref="done" type="checkbox"></li>
  <template data-template="row">
    <li><span data-ref="name"></span> <input data-ref="done" type="checkbox"></li>
  </template>
</ul>
```

- `key` identifies each item. Keys must be unique.
- `template` names a `<template data-template>` inside the scope. It is cloned only for keys that are not on the page yet.
- `item` returns patches keyed by refs inside the item.

Reconciliation is keyed: items are added, removed and moved, never rebuilt. On the first render, children whose `data-key` matches are **adopted**, so server-rendered lists keep their DOM.

Events inside items carry the item's key as `e.itemKey`.
