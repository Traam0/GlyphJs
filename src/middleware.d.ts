import type { EventSnapshot, Frozen, Middleware, MiddlewareObject, Path, UpdateHook } from './index.js';

/** `true` or `undefined` is valid, a string is the error message, `false` means `'Invalid'`. */
export type Check<S = any> = (value: any, state: Frozen<S>) => boolean | string | undefined;

export interface ValidateOptions {
  /** Top-level field that receives `{ [path]: message }` for failing fields. Default `'errors'`. */
  into?: string;
  /** Top-level field that receives a boolean. Default `'valid'`; `false` writes nothing. */
  valid?: string | false;
}

/**
 * Compute errors from the rules on every update and on mount. Never rejects.
 * Rules map a field path (dot path) to a check or an array of checks; the
 * first failing check wins.
 */
export function validate<S = any>(rules: Record<string, Check<S> | Check<S>[]>, options?: ValidateOptions): MiddlewareObject<S>;

/** Reject the update (and drop its messages and task) when `when` returns a truthy value. */
export function reject<S = any>(
  when: (next: Frozen<S>, prev: Frozen<S>, event: EventSnapshot<any>, key: string) => unknown,
): UpdateHook<S>;

export interface LogOptions {
  /** Shown in each line. Default: the component or store name from `start`. */
  label?: string;
  /** Return `false` to skip logging an update. */
  filter?: (key: string, event: EventSnapshot<any>) => boolean | void;
  /** Default `console`. */
  logger?: { log(...args: any[]): void };
}

/** Log `[glyph] <label> <key> <rejected | no change | changed>`, with `{ field: [before, after] }` for changes. */
export function log<S = any>(options?: LogOptions): MiddlewareObject<S>;

/** Scope middleware to the branch of the state at `path`. */
export function slice<S = any>(path: Path, ...entries: Middleware<any>[]): MiddlewareObject<S>;

export interface HistoryOptions {
  /** Event key or keys that undo. Default `'undo'`. */
  undo?: string | readonly string[];
  /** Event key or keys that redo. Default `'redo'`. */
  redo?: string | readonly string[];
  /** Maximum undo steps kept. Positive integer. Default `50`. */
  limit?: number;
  /** Top-level field that holds `{ past, future }`. Default `'history'`. */
  field?: string;
  /** Event keys whose changes apply without creating an undo step. */
  skip?: readonly string[];
}

/** The value of the history field: snapshots of the state without that field. */
export interface HistoryState<S = any> {
  past: Omit<S, 'history'>[];
  future: Omit<S, 'history'>[];
}

/**
 * Undo and redo owned by middleware: the `undo` and `redo` keys need no
 * reducer. Put it after hooks that may reject.
 */
export function history<S = any>(options?: HistoryOptions): MiddlewareObject<S>;

export interface AllowOptions {
  /** Dot path of the guarded field. Default `'status'`. */
  field?: string;
}

/** Reject an update that changes the field to a value not listed under its current value. */
export function allow<S = any>(transitions: Record<string, readonly unknown[]>, options?: AllowOptions): UpdateHook<S>;

/** Write computed top-level fields after every update and on mount. Never rejects. */
export function derive<S = any>(fields: Record<string, (state: Frozen<S>) => unknown>): MiddlewareObject<S>;

/** Run the entries only for updates where `test` is truthy; others pass through approved. */
export function when<S = any>(
  test: (next: Frozen<S>, prev: Frozen<S>, event: EventSnapshot<any>, key: string) => unknown,
  ...entries: Middleware<S>[]
): MiddlewareObject<S>;

/** Run the entries only for updates whose event key is listed. */
export function only<S = any>(keys: string | readonly string[], ...entries: Middleware<S>[]): MiddlewareObject<S>;

/** Run the entries for every update except those whose event key is listed. */
export function except<S = any>(keys: string | readonly string[], ...entries: Middleware<S>[]): MiddlewareObject<S>;
