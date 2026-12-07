/**
 * Operations that turn the `prev` key order into `next`:
 * { op: 'remove' | 'insert' | 'move', key, before } where `before` is the key
 * of the item to insert in front of, or null for the end.
 */
export function diffKeys(prev, next) {
  const ops = [];
  const keep = new Set(next);
  const cur = prev.filter(k => keep.has(k) || (ops.push({ op: 'remove', key: k }), false));
  const present = new Set(cur);
  next.forEach((k, i) => {
    if (cur[i] === k) return;
    const before = cur[i] ?? null;
    if (present.has(k)) {
      cur.splice(cur.indexOf(k), 1);
      ops.push({ op: 'move', key: k, before });
    } else {
      present.add(k);
      ops.push({ op: 'insert', key: k, before });
    }
    cur.splice(i, 0, k);
  });
  return ops;
}

const memo = new WeakMap();
const owned = (root, el) => (el.hasAttribute('data-c') ? el.parentElement : el).closest('[data-c]') === root;

function findTemplate(root, name) {
  for (const t of root.querySelectorAll('template[data-template]')) {
    if (t.dataset.template === name && t.closest('[data-c]') === root) return t;
  }
  throw new Error(`[glyph] ${root.dataset.c}: no <template data-template="${name}"> inside this scope`);
}

function itemRef(root, node, ref) {
  if (node.dataset.ref === ref) return node;
  for (const el of node.querySelectorAll('[data-ref]')) if (el.dataset.ref === ref && owned(root, el)) return el;
  return null;
}

/** Apply a `list` patch to `box`. `apply(el, patch, last)` writes one ref's patch. */
export function reconcile(root, box, { items, key, template, item }, apply) {
  const nodes = new Map();
  for (const c of box.children) if (c.dataset.key != null) nodes.set(c.dataset.key, c);
  const list = Array.from(items);
  const keys = list.map((it, i) => String(key(it, i)));
  if (new Set(keys).size !== keys.length) {
    throw new Error(`[glyph] ${root.dataset.c}: list keys for template "${template}" must be unique`);
  }
  let tpl;
  for (const { op, key: k, before } of diffKeys([...nodes.keys()], keys)) {
    if (op === 'remove') {
      nodes.get(k).remove();
      nodes.delete(k);
      continue;
    }
    let n = nodes.get(k);
    if (!n) {
      tpl ??= findTemplate(root, template);
      n = tpl.content.firstElementChild.cloneNode(true);
      n.dataset.key = k;
      nodes.set(k, n);
    }
    box.insertBefore(n, before == null ? null : nodes.get(before));
  }
  if (!item) return;
  keys.forEach((k, i) => {
    const n = nodes.get(k);
    const last = memo.get(n) ?? {};
    const patches = item(list[i], i) ?? {};
    const next = {};
    for (const ref in patches) {
      const el = itemRef(root, n, ref);
      if (el) next[ref] = apply(el, patches[ref], last[ref]);
    }
    memo.set(n, next);
  });
}
