import type { Actor, Authenticate, EntryPointCall } from "fuchsiajs";
import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyOptions,
} from "jose";

/** The claims of a token whose signature, issuer, audience, and expiry are valid. */
export interface JwtClaims extends JWTPayload {
  readonly sub: string;
  readonly exp: number;
}

export type JwtKeySource =
  | {
      /** Where the issuer publishes its public keys. They are fetched when needed, and cached. */
      readonly jwksUrl: string;
      readonly secret?: never;
    }
  | {
      /** A secret of at least 32 bytes that is shared with the issuer. Only accepts `HS256`. */
      readonly secret: string;
      readonly jwksUrl?: never;
    };

export type JwtAuthenticationOptions = JwtKeySource & {
  /** The exact `iss` claim that tokens must have. */
  readonly issuer: string;
  /**
   * The `aud` claim that tokens must have, or several of which one must match. `null` turns
   * the check off, for issuers that leave the claim out. `actor` must then check another
   * claim that says which app the token is for.
   */
  readonly audience: string | readonly string[] | null;
  /** Returns the actor for a valid token, or `null` to refuse it. */
  readonly actor: (claims: JwtClaims) => Promise<Actor | null> | Actor | null;
};

type VerifyToken = (
  token: string,
  options: JWTVerifyOptions,
) => Promise<{ payload: JWTPayload }>;

const MIN_SECRET_BYTES = 32;
const BEARER_TOKEN = /^Bearer +(\S+)$/i;

/** Errors that the caller causes. Others, such as a key server that is down, are not its fault. */
const INVALID_TOKEN_ERRORS = [
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
  errors.JWKSMultipleMatchingKeys,
  errors.JWKSNoMatchingKey,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWTClaimValidationFailed,
  errors.JWTExpired,
  errors.JWTInvalid,
];

function createVerifier({ jwksUrl, secret }: JwtKeySource): VerifyToken {
  if (jwksUrl !== undefined) {
    const publicKeys = createRemoteJWKSet(new URL(jwksUrl));
    return (token, options) => jwtVerify(token, publicKeys, options);
  }
  const key = new TextEncoder().encode(secret);
  if (key.length < MIN_SECRET_BYTES) {
    throw new Error(
      `jwtAuthentication() requires a secret of at least ${MIN_SECRET_BYTES} bytes.`,
    );
  }
  return (token, options) =>
    jwtVerify(token, key, { ...options, algorithms: ["HS256"] });
}

/** Environment variables can be missing despite their type, and `jose` then skips the check. */
function toRequiredValues(
  name: string,
  value: string | readonly string[],
): string[] {
  const values = [value ?? []].flat();
  if (values.length === 0 || values.some((entry) => !entry)) {
    throw new Error(
      `jwtAuthentication() requires ${name}, which must not be empty.`,
    );
  }
  return values;
}

function readBearerToken({ headers }: EntryPointCall): string | null {
  const authorization = headers?.authorization;
  if (typeof authorization !== "string") {
    return null;
  }
  return BEARER_TOKEN.exec(authorization)?.[1] ?? null;
}

function isInvalidToken(error: unknown): boolean {
  return INVALID_TOKEN_ERRORS.some(
    (InvalidTokenError) => error instanceof InvalidTokenError,
  );
}

/**
 * Finds the actor in the JSON Web Token of the `Authorization: Bearer` header, for
 * `app({ authenticate })`. There is no actor without a valid token. Rejects when the
 * keys of the issuer cannot be fetched.
 */
export function jwtAuthentication(
  options: JwtAuthenticationOptions,
): Authenticate {
  const { issuer, audience, actor } = options;
  const verify = createVerifier(options);
  const verifyOptions: JWTVerifyOptions = {
    issuer: toRequiredValues("an issuer", issuer),
    audience:
      audience === null ? undefined : toRequiredValues("an audience", audience),
    requiredClaims: ["sub", "exp"],
  };

  async function readClaims(token: string): Promise<JwtClaims | null> {
    try {
      const { payload } = await verify(token, verifyOptions);
      return typeof payload.sub === "string" ? (payload as JwtClaims) : null;
    } catch (error) {
      if (isInvalidToken(error)) {
        return null;
      }
      throw new Error("Could not verify a JSON Web Token.", { cause: error });
    }
  }

  return async (call) => {
    const token = readBearerToken(call);
    const claims = token === null ? null : await readClaims(token);
    return claims && actor(claims);
  };
}
