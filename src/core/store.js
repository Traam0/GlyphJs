import { freeze } from './state.js';
import { guardCtx } from './track.js';
import { hooksOf } from './middleware.js';

const stores = new Map();

export function useStore(mod) {
  if (!mod?.name) throw new Error('[glyph] a store module must export `name`');
  let st = stores.get(mod.name);
  if (!st) {
    st = { name: mod.name, mod, state: freeze(mod.init ? mod.init() : {}), subs: new Set(), ctx: guardCtx(`store "${mod.name}"`), mw: hooksOf(mod), fresh: true };
    stores.set(mod.name, st);
  }
  return st;
}

export const getStore = name => stores.get(name);

/** Split 'cart/item-added' into its store and event. */
export function storeEvent(name) {
  const i = name.indexOf('/');
  return i > 0 ? { store: name.slice(0, i), type: name.slice(i + 1) } : null;
}
