declare const RESULT_BRAND: unique symbol;

export interface Ok<T> {
  readonly [RESULT_BRAND]?: "ok";
  readonly ok: true;
  readonly value: T;
}

export interface Err<E extends string = string, Data = unknown> {
  readonly [RESULT_BRAND]?: "err";
  readonly ok: false;
  readonly error: E;
  readonly data: Data;
}

export type Result<T, E extends string = string, Data = unknown> = Ok<T> | Err<E, Data>;

const okInstances = new WeakSet<object>();
const errInstances = new WeakSet<object>();

export function ok<T>(value: T): Ok<T> {
  const result: Ok<T> = { ok: true, value };
  okInstances.add(result);
  return result;
}

export function err<const E extends string, Data>(error: E, data: Data): Err<E, Data> {
  const result: Err<E, Data> = { ok: false, error, data };
  errInstances.add(result);
  return result;
}

export function isOk<T, E extends string, Data>(value: Result<T, E, Data>): value is Ok<T>;
export function isOk(value: unknown): value is Ok<unknown>;
export function isOk(value: unknown): value is Ok<unknown> {
  return typeof value === "object" && value !== null && okInstances.has(value);
}

export function isErr<T, E extends string, Data>(value: Result<T, E, Data>): value is Err<E, Data>;
export function isErr(value: unknown): value is Err<string, unknown>;
export function isErr(value: unknown): value is Err<string, unknown> {
  return typeof value === "object" && value !== null && errInstances.has(value);
}
