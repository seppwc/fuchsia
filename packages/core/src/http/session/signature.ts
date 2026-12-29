import { createHmac, timingSafeEqual } from "node:crypto";

export function hmacSign(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/** Signs with the first secret, and accepts the signatures of all of them. */
export function createSigner(secret: string | readonly [string, ...string[]]): {
  sign(value: string): string;
  verify(value: string, signature: string): boolean;
} {
  const secrets = Array.isArray(secret) ? [...secret] : [secret];
  const [signingSecret] = secrets;
  if (!signingSecret || secrets.some((candidate) => !candidate)) {
    throw new Error("Cookie session secret must be a non-empty string, or a list of them.");
  }
  return {
    sign: (value) => hmacSign(signingSecret, value),
    verify: (value, signature) =>
      secrets.some((candidate) => constantTimeEqual(signature, hmacSign(candidate, value))),
  };
}
