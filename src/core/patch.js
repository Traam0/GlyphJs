import { reconcile } from './list.js';

const PROPS = ['text', 'hidden', 'disabled', 'value', 'checked'];
const MAPS = ['attrs', 'aria', 'class', 'style'];
const KNOWN = new Set([...PROPS, ...MAPS, 'list']);
const LIVE = new Set(['value', 'checked']);

/**
 * Pure: the DOM writes needed to go from the last patch to the next one.
 * Ops are [prop, value] or [map, name, value]; a map entry that disappears
 * becomes [map, name, null] (removal). `list` always reconciles.
 * `value` and `checked` are always emitted: the user changes them behind the
 * last patch's back, so they are compared against the live element instead.
 */
export function diffPatch(prev = {}, next = {}) {
  const ops = [];
  for (const k in next) {
    if (!KNOWN.has(k)) throw new Error(`[glyph] unknown patch key "${k}"; use one of ${[...KNOWN].join(', ')}`);
  }
  for (const k of PROPS) if (k in next && (LIVE.has(k) || !Object.is(next[k], prev[k]))) ops.push([k, next[k]]);
  for (const m of MAPS) {
    const a = prev[m] ?? {}, b = next[m] ?? {};
    for (const k in b) if (!Object.is(b[k], a[k])) ops.push([m, k, b[k]]);
    for (const k in a) if (!(k in b)) ops.push([m, k, null]);
  }
  if (next.list) ops.push(['list', next.list]);
  return ops;
}

function write(root, el, [op, a, b]) {
  switch (op) {
    case 'text': el.textContent = a ?? ''; break;
    case 'value': if (el.value !== String(a ?? '')) el.value = a ?? ''; break;
    case 'checked': if (el.checked !== !!a) el.checked = !!a; break;
    case 'hidden': case 'disabled': el[op] = !!a; break;
    case 'attrs':
      if (/^on/i.test(a)) throw new Error(`[glyph] ${root.dataset.c}: refusing to set "${a}" attribute; handle events with data-ref and \`on\``);
      b == null || b === false ? el.removeAttribute(a) : el.setAttribute(a, b === true ? '' : b);
      break;
    case 'aria': b == null ? el.removeAttribute('aria-' + a) : el.setAttribute('aria-' + a, String(b)); break;
    case 'class': el.classList.toggle(a, !!b); break;
    case 'style':
      if (b == null || b === false) el.style.removeProperty(a.includes('-') ? a : a.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
      else if (a.includes('-')) el.style.setProperty(a, b);
      else el.style[a] = b;
      break;
    case 'list': reconcile(root, el, a, (e, p, l) => applyPatch(root, e, p, l)); break;
  }
}

/** Write `patch` to `el`, diffing against `last`. Returns the patch to remember. */
export function applyPatch(root, el, patch, last) {
  for (const op of diffPatch(last, patch)) write(root, el, op);
  return patch;
}
