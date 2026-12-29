import { randomBytes } from "node:crypto";
import { parseCookies } from "./cookies";
import { createSigner } from "./signature";

const DEFAULT_COOKIE_NAME = "fuchsia_session";
const DEFAULT_PATH = "/";
const DEFAULT_SAME_SITE = "Lax";
const DEFAULT_MAX_AGE_SECONDS = 86_400;
const CSRF_NONCE_BYTES = 16;

export type CookieSameSite = "Lax" | "Strict" | "None";

export interface CookieSessionOptions {
  /**
   * Signs sessions. To change it without signing anyone out, put the new secret in front
   * of the old one: the first signs, and all of them are accepted.
   */
  readonly secret: string | readonly [string, ...string[]];
  readonly cookieName?: string;
  /** How long after signing in a session ends. Defaults to a day. */
  readonly maxAgeSeconds?: number;
  readonly path?: string;
  readonly sameSite?: CookieSameSite;
  /**
   * Whether browsers only send the cookie over HTTPS. Defaults to `true`. Chrome and
   * Firefox make an exception for `localhost`, and Safari does not.
   */
  readonly secure?: boolean;
  readonly now?: () => number;
}

export interface CookieSession<TData = Record<string, unknown>> {
  readonly cookieName: string;
  sign(payload: TData): string;
  verify(token: string): TData | null;
  createSessionCookie(payload: TData): string;
  clearSessionCookie(): string;
  readRawSessionToken(
    headers: Readonly<Record<string, string | string[] | undefined>> | undefined,
  ): string | null;
  readSession(
    headers: Readonly<Record<string, string | string[] | undefined>> | undefined,
  ): TData | null;
  generateCsrfToken(sessionToken?: string): string;
  verifyCsrfToken(token: string, sessionToken?: string): boolean;
}

interface SignedEnvelope<TData> {
  readonly data: TData;
  readonly exp: number;
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

export function createCookieSession<TData = Record<string, unknown>>(
  options: CookieSessionOptions,
): CookieSession<TData> {
  const signer = createSigner(options.secret);
  if (options.maxAgeSeconds !== undefined && !isPositiveInteger(options.maxAgeSeconds)) {
    throw new Error("Cookie session maxAgeSeconds must be a positive integer.");
  }

  const cookieName = options.cookieName ?? DEFAULT_COOKIE_NAME;
  const path = options.path ?? DEFAULT_PATH;
  const sameSite = options.sameSite ?? DEFAULT_SAME_SITE;
  const secure = options.secure ?? true;
  const maxAgeSeconds = options.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS;
  const now = options.now ?? Date.now;

  function sign(payload: TData): string {
    const envelope: SignedEnvelope<TData> = {
      data: payload,
      exp: now() + maxAgeSeconds * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
    const signature = signer.sign(encoded);
    return `${encoded}.${signature}`;
  }

  function verify(token: string): TData | null {
    const dotIndex = token.indexOf(".");
    if (dotIndex <= 0) {
      return null;
    }
    const encoded = token.slice(0, dotIndex);
    const providedSig = token.slice(dotIndex + 1);
    if (!encoded || !providedSig) {
      return null;
    }
    if (!signer.verify(encoded, providedSig)) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      ) as Partial<SignedEnvelope<TData>>;
      if (parsed.data === undefined || parsed.exp === undefined || now() > parsed.exp) {
        return null;
      }
      return parsed.data;
    } catch {
      return null;
    }
  }

  function formatCookieAttributes(value: string, cookieMaxAge: number): string {
    const parts = [
      `${cookieName}=${value}`,
      `Path=${path}`,
      "HttpOnly",
      `SameSite=${sameSite}`,
      `Max-Age=${cookieMaxAge}`,
    ];
    if (secure) {
      parts.push("Secure");
    }
    return parts.join("; ");
  }

  function createSessionCookie(payload: TData): string {
    return formatCookieAttributes(sign(payload), maxAgeSeconds);
  }

  function clearSessionCookie(): string {
    return formatCookieAttributes("", 0);
  }

  function readRawSessionToken(
    headers: Readonly<Record<string, string | string[] | undefined>> | undefined,
  ): string | null {
    if (!headers) {
      return null;
    }
    const cookies = parseCookies(headers["cookie"]);
    const token = cookies[cookieName];
    return token && token.length > 0 ? token : null;
  }

  function readSession(
    headers: Readonly<Record<string, string | string[] | undefined>> | undefined,
  ): TData | null {
    const token = readRawSessionToken(headers);
    if (!token) {
      return null;
    }
    return verify(token);
  }

  function generateCsrfToken(sessionToken = ""): string {
    const nonce = randomBytes(CSRF_NONCE_BYTES).toString("base64url");
    const signature = signer.sign(`csrf:${sessionToken}:${nonce}`);
    return `${nonce}.${signature}`;
  }

  function verifyCsrfToken(token: string, sessionToken = ""): boolean {
    const dotIndex = token.indexOf(".");
    if (dotIndex <= 0) {
      return false;
    }
    const nonce = token.slice(0, dotIndex);
    const providedSig = token.slice(dotIndex + 1);
    if (!nonce || !providedSig) {
      return false;
    }
    return signer.verify(`csrf:${sessionToken}:${nonce}`, providedSig);
  }

  return {
    cookieName,
    sign,
    verify,
    createSessionCookie,
    clearSessionCookie,
    readRawSessionToken,
    readSession,
    generateCsrfToken,
    verifyCsrfToken,
  };
}
