export interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}

export interface Err<E extends string = string, Data = unknown> {
  readonly ok: false;
  readonly error: E;
  readonly data: Data;
}

export type Result<T, E extends string = string, Data = unknown> = Ok<T> | Err<E, Data>;

export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

export function err<const E extends string, Data>(error: E, data: Data): Err<E, Data> {
  return { ok: false, error, data };
}
