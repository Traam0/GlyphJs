/** Deeply read-only view of state. Writes throw a `[glyph]` error at runtime. */
export type Frozen<T> =
  T extends (...args: any[]) => any ? T :
  T extends readonly (infer U)[] ? ReadonlyArray<Frozen<U>> :
  T extends object ? { readonly [K in keyof T]: Frozen<T[K]> } :
  T;

/**
 * Frozen snapshot of an event, handed to reducers and tasks instead of the
 * live DOM event. Reducers cannot call `preventDefault`; declare `prevent`.
 *
 * DOM events fill every field (missing values are `undefined`). Events that do
 * not come from the DOM (`send`, store events, `mount`, `unmount`) carry only
 * `type` and `detail`.
 */
export interface EventSnapshot<D = unknown> {
  /** Event type, e.g. `click`, `counter:change`, or the sent / store event name. */
  readonly type: string;
  /** `CustomEvent.detail` (deep-frozen), or the message `detail`. */
  readonly detail: Frozen<D>;
  /** `KeyboardEvent.key`. */
  readonly key?: string;
  /** `.value` of the matched ref element (or the event target for root keys). */
  readonly value?: string;
  /** `.checked` of the matched ref element (or the event target). */
  readonly checked?: boolean;
  /** Copy of the matched ref element's `data-*` attributes (or the target's). */
  readonly dataset?: Readonly<Record<string, string>>;
  /** Name of the matched ref, for `event@ref` keys. */
  readonly targetRef?: string;
  /** `data-key` of the closest list item inside this scope, if any. */
  readonly itemKey?: string;
  /** For events whose target is a `<form>` (e.g. `submit`): its fields as an object. */
  readonly form?: Readonly<Record<string, string>>;
}

/** Bubble a public event from this scope's root (`CustomEvent`, `bubbles: true`). */
export interface EmitMessage { emit: string; detail?: unknown }
/** Deliver `event` to the child scope(s) whose root is ref `send` (one ref or several). */
export interface SendMessage { send: string | readonly string[]; event: string; detail?: unknown }
/** Deliver to a store: `dispatch: 'cart/item-added'`. */
export interface DispatchMessage { dispatch: `${string}/${string}`; detail?: unknown }
export type Message = EmitMessage | SendMessage | DispatchMessage;

/**
 * A reducer returns the next state, or `[nextState, ...messages]`.
 * Keep top-level state an object: an array state cannot carry messages.
 */
export type ReducerResult<S> = S | Frozen<S> | [S | Frozen<S>, ...Message[]];
export type Reducer<S> = (state: Frozen<S>, event: EventSnapshot<any>) => ReducerResult<S>;

/**
 * Keys:
 * - `'click@inc'` DOM event on ref `inc`
 * - `'submit'`, `'counter:change'`, `'loaded'` any event of that type reaching the root
 *   (child `emit`s, own `io.emit`, parent `send`)
 * - `'cart/item-added'` store event (the store must be in `uses`)
 * - `'mount'`, `'unmount'`
 */
export type Handlers<S> = Record<string, Reducer<S>>;

export interface ListPatch<T = any> {
  items: Iterable<T>;
  key: (item: T, index: number) => string | number;
  /** Name of a `<template data-template="...">` inside the scope. */
  template: string;
  /** Patches keyed by ref names inside the item. */
  item?: (item: T, index: number) => Record<string, Patch>;
}

export interface Patch {
  text?: string | number | null;
  hidden?: boolean;
  disabled?: boolean;
  value?: string | number | null;
  checked?: boolean;
  /** `null`/`false` removes the attribute, `true` sets it empty. `on*` names are refused. */
  attrs?: Record<string, string | number | boolean | null | undefined>;
  /** Written as `aria-*`; `null` removes, `false` writes `"false"`. */
  aria?: Record<string, string | number | boolean | null | undefined>;
  class?: Record<string, boolean>;
  /** camelCase, kebab-case and `--custom` properties; `null`/`false` removes. */
  style?: Record<string, string | number | null | false | undefined>;
  list?: ListPatch;
}

export type StoreStates = Record<string, any>;
export type View<S, St extends StoreStates = StoreStates> =
  (state: Frozen<S>, stores: Frozen<St>) => Patch | null | undefined;

export interface Io {
  /** Aborted when the task is superseded or the scope unmounts. */
  readonly signal: AbortSignal;
  emit(name: string, detail?: unknown): void;
  send(refs: string | readonly string[], event: string, detail?: unknown): void;
  dispatch(storeEvent: `${string}/${string}`, detail?: unknown): void;
  /** `fetch` with `signal` attached. */
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  /** JSON in localStorage. Never throws. */
  readonly storage: {
    get<T>(key: string, fallback?: T): T;
    set(key: string, value: unknown): boolean;
    remove(key: string): boolean;
  };
  readonly clipboard: { write(text: string): Promise<{ ok: true } | { ok: false; error: unknown }> };
  readonly timer: {
    /** Resolves after `ms`; rejects with the abort reason when cancelled. */
    delay(ms: number): Promise<void>;
    /** Calls `fn` every `ms` until cancelled; returns a stop function. */
    every(ms: number, fn: () => void): () => void;
  };
}

export type TaskMode = 'latest' | 'queue' | 'drop' | 'parallel';
export type TaskFn<S> = (state: Frozen<S>, event: EventSnapshot<any>, io: Io) => unknown;
/**
 * A function, or an object with options. `debounce` (ms) starts the run once no
 * new event arrived for that long; `throttle` (ms) starts on the first event and
 * ignores the rest of the window. They cannot be combined.
 */
export type Task<S> = TaskFn<S> | { mode?: TaskMode; debounce?: number; throttle?: number; run: TaskFn<S> };

/**
 * Pure. Runs after the reducer, before the state is committed:
 * return `next` to approve, `prev` to reject (the update's messages and task
 * are dropped too), or a new state to adjust. When middleware overrides the
 * reducer, every view re-runs so form controls show the state again.
 */
export type UpdateHook<S> = (next: Frozen<S>, prev: Frozen<S>, event: EventSnapshot<any>, key: string) => S | Frozen<S>;

/** What impure middleware hooks receive. */
export interface MiddlewareCtl<S = any> {
  /** Component name (`data-c`) or store name. */
  readonly name: string;
  /** Root `data-*` (components only; `{}` for stores). */
  readonly props: Readonly<Record<string, string | undefined>>;
  /** Aborted when the component unmounts. Never aborts for stores. */
  readonly signal: AbortSignal;
  /** Queue `fn(state) → state` as an update. It passes through the `update` hooks. */
  update(fn: (state: Frozen<S>) => S | Frozen<S>): void;
}

export interface MiddlewareObject<S = any> {
  /** Event keys this middleware handles itself: they bind DOM listeners and reach `update` with no reducer, even when the state did not change. */
  keys?: readonly string[];
  update?: UpdateHook<S>;
  /** Impure. On mount (components) or when the store is first used. */
  start?(ctl: MiddlewareCtl<S>): void;
  /** Impure. After each committed change. */
  commit?(state: Frozen<S>, prev: Frozen<S>, ctl: MiddlewareCtl<S>): void;
}

/** A function is an `update` hook. */
export type Middleware<S = any> = UpdateHook<S> | MiddlewareObject<S>;

export interface InitContext {
  root: HTMLElement;
  /** This scope's refs (not inside nested scopes or list items). Read only. */
  refs: Readonly<Record<string, HTMLElement & Partial<HTMLInputElement>>>;
  /** `data-*` of the root, without `c`, `load` and `ref`. */
  props: Readonly<Record<string, string | undefined>>;
}

export interface StoreModule<S = any> {
  name: string;
  init?: () => S;
  on?: Handlers<S>;
  middleware?: Middleware<S>[];
}

/** Shape of `components/<name>.js` (named exports). */
export interface ComponentModule<S = any, St extends StoreStates = StoreStates> {
  init?: (ctx: InitContext) => S;
  on?: Handlers<S>;
  view?: Record<string, View<S, St>>;
  /** Run after the reducer with the same key. */
  tasks?: Record<string, Task<S>>;
  uses?: StoreModule[];
  /** Every state update passes through these, in order. */
  middleware?: Middleware<S>[];
  /** Event keys or types whose DOM default is prevented, e.g. `['submit']`. */
  prevent?: string[];
}

export interface StartOptions {
  /** Where component modules live, relative to the page. Default `'components/'`. */
  base?: string;
  /** Default `data-load` strategy. Default `'visible'`. */
  load?: 'visible' | 'eager' | 'idle' | 'interaction';
  /** IntersectionObserver rootMargin for `visible`. Default `'200px'`. */
  margin?: string;
  /** Event types captured before a module loads and replayed after. */
  replay?: string[];
}

export interface Glyph {
  stop(): void;
  /** Debug counters: view runs per `component.ref`, running tasks. */
  readonly stats: { readonly views: Readonly<Record<string, number>>; readonly tasks: number };
}

export function start(options?: StartOptions): Glyph;

export type Path = string | ReadonlyArray<string | number>;
export function get(obj: unknown, path: Path): any;
export function update<T>(obj: T, path: Path, fn: (current: any) => unknown): T;
export function set<T>(obj: T, path: Path, value: unknown): T;
export function merge<T>(obj: T, path: Path, part: Record<string, unknown>): T;
export function push<T>(obj: T, path: Path, ...items: unknown[]): T;
export function remove<T>(obj: T, path: Path, which: number | ((item: any, index: number) => boolean)): T;
export function toggle<T>(obj: T, path: Path): T;
