import type { MiddlewareCtl, MiddlewareObject } from './index.js';

/** Storage backend. `get` may be async. Implementations must not throw. */
export interface Backend {
  get(key: string): unknown | Promise<unknown>;
  set(key: string, value: unknown): unknown;
  remove(key: string): unknown;
}

export interface PersistOptions<S> {
  /** Storage key, or a function of the ctl for per-instance keys. Default `glyph:<name>`. */
  key?: string | ((ctl: MiddlewareCtl<S>) => string);
  /** Top-level fields to save and restore. Default: the whole state. */
  pick?: (keyof S & string)[];
}

/** Restore on mount (through the other middleware), save after each committed change. */
export function persist<S = any>(backend: Backend, options?: PersistOptions<S>): MiddlewareObject<S>;

/** localStorage, JSON. Synchronous. */
export const local: Backend;
/** Cookie, URI-encoded JSON; path=/, one year, SameSite=Lax. Keep it under ~4 KB. */
export const cookie: Backend;
/** IndexedDB database `glyph`, object store `state`. Asynchronous. */
export const idb: Backend;
