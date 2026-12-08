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
