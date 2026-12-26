import type { CookieSession } from "./cookie-session";

/** The part of a session that `serve()` uses. `CookieSession` provides it. */
export type SessionStore = Pick<
  CookieSession<unknown>,
  | "clearSessionCookie"
  | "createSessionCookie"
  | "generateCsrfToken"
  | "readRawSessionToken"
  | "readSession"
  | "verifyCsrfToken"
>;
