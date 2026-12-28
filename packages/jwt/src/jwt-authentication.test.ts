import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  exportJWK,
  generateKeyPair,
  SignJWT,
  UnsecuredJWT,
  type CryptoKey,
  type JWTPayload,
} from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jwtAuthentication, type JwtAuthenticationOptions } from "./index";

const SECRET = "a-secret-of-at-least-thirty-two-bytes";
const ISSUER = "https://id.example.com/";
const AUDIENCE = "https://api.example.com";
const IN_ONE_HOUR = Math.floor(Date.now() / 1000) + 3600;
const ONE_HOUR_AGO = IN_ONE_HOUR - 7200;
const CLAIMS = {
  iss: ISSUER,
  aud: AUDIENCE,
  sub: "cus_1",
  exp: IN_ONE_HOUR,
  role: "customer",
};

describe("jwtAuthentication()", () => {
  it.each(["Bearer", "bearer"])(
    "returns the actor of a valid token after %s",
    async (scheme) => {
      const authenticate = withSecret();
      const authorization = `${scheme} ${await signWithSecret(CLAIMS)}`;

      const actor = await authenticate(callWith({ authorization }));

      expect(actor).toEqual({ id: "cus_1", role: "customer" });
    },
  );

  it.each([
    ["no headers", undefined],
    ["no authorization header", {}],
    ["another scheme", { authorization: "Basic Y3VzXzE6c2VjcmV0" }],
    ["no token", { authorization: "Bearer " }],
    ["something that is not a token", { authorization: "Bearer demo" }],
  ])("returns no actor for %s", async (_, headers) => {
    const actor = await withSecret()(callWith(headers));

    expect(actor).toBeNull();
  });

  it.each([
    ["another issuer", { iss: "https://evil.example.com/" }],
    ["another audience", { aud: "https://other.example.com" }],
    ["no audience", { aud: undefined }],
    ["an expiry that has passed", { exp: ONE_HOUR_AGO }],
    ["no expiry", { exp: undefined }],
    ["no subject", { sub: undefined }],
    ["a subject that is not a string", { sub: 1 as unknown as string }],
    ["a start that is still to come", { nbf: IN_ONE_HOUR }],
  ])("refuses a token with %s", async (_, claims) => {
    const token = await signWithSecret({ ...CLAIMS, ...claims });

    const actor = await withSecret()(callWithToken(token));

    expect(actor).toBeNull();
  });

  it("refuses a token that was signed with another secret", async () => {
    const token = await signWithSecret(
      CLAIMS,
      "another-secret-of-thirty-two-bytes!!",
    );

    const actor = await withSecret()(callWithToken(token));

    expect(actor).toBeNull();
  });

  it("refuses a token without a signature", async () => {
    const token = new UnsecuredJWT(CLAIMS).encode();

    const actor = await withSecret()(callWithToken(token));

    expect(actor).toBeNull();
  });

  it("accepts any of several audiences", async () => {
    const authenticate = withSecret({
      audience: ["https://admin.example.com", AUDIENCE],
    });

    const actor = await authenticate(
      callWithToken(await signWithSecret(CLAIMS)),
    );

    expect(actor).toEqual({ id: "cus_1", role: "customer" });
  });

  it("does not check the audience when it is null", async () => {
    const authenticate = withSecret({ audience: null });
    const token = await signWithSecret({ ...CLAIMS, aud: undefined });

    const actor = await authenticate(callWithToken(token));

    expect(actor).toEqual({ id: "cus_1", role: "customer" });
  });

  it("returns no actor when `actor` refuses the claims", async () => {
    const authenticate = withSecret({ actor: () => null });

    const actor = await authenticate(
      callWithToken(await signWithSecret(CLAIMS)),
    );

    expect(actor).toBeNull();
  });

  it("passes on an error of `actor`", async () => {
    const authenticate = withSecret({
      actor: () => Promise.reject(new Error("database is down")),
    });

    const actor = authenticate(callWithToken(await signWithSecret(CLAIMS)));

    await expect(actor).rejects.toThrow("database is down");
  });

  it.each([
    [
      "issuer",
      { issuer: undefined as unknown as string },
      "requires an issuer",
    ],
    ["issuer that is empty", { issuer: "" }, "requires an issuer"],
    [
      "audience",
      { audience: undefined as unknown as string },
      "requires an audience",
    ],
    ["audience in the list", { audience: [] }, "requires an audience"],
    ["secret that is long enough", { secret: "short" }, "at least 32 bytes"],
  ])("cannot be created without an %s", (_, options, message) => {
    expect(() => withSecret(options)).toThrow(message);
  });

  describe("with the public keys of an issuer", () => {
    let server: Server;
    let origin: string;
    let privateKey: CryptoKey;

    beforeAll(async () => {
      const keys = await generateKeyPair("RS256");
      privateKey = keys.privateKey;
      const jwk = {
        ...(await exportJWK(keys.publicKey)),
        kid: "key_1",
        alg: "RS256",
      };
      server = createServer((request, response) => {
        response.statusCode = request.url === "/jwks.json" ? 200 : 503;
        response.end(JSON.stringify({ keys: [jwk] }));
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(() => {
      server.close();
    });

    it("returns the actor of a token that the issuer signed", async () => {
      const authenticate = withKeysFrom("/jwks.json");

      const actor = await authenticate(
        callWithToken(await signWithKey("key_1")),
      );

      expect(actor).toEqual({ id: "cus_1", role: "customer" });
    });

    it("refuses a token whose key the issuer does not have", async () => {
      const authenticate = withKeysFrom("/jwks.json");

      const actor = await authenticate(
        callWithToken(await signWithKey("key_2")),
      );

      expect(actor).toBeNull();
    });

    it("refuses a token that was signed with a shared secret", async () => {
      const authenticate = withKeysFrom("/jwks.json");

      const actor = await authenticate(
        callWithToken(await signWithSecret(CLAIMS)),
      );

      expect(actor).toBeNull();
    });

    it("rejects when the keys cannot be fetched", async () => {
      const authenticate = withKeysFrom("/unavailable");

      const actor = authenticate(callWithToken(await signWithKey("key_1")));

      await expect(actor).rejects.toThrow("Could not verify a JSON Web Token.");
    });

    function withKeysFrom(path: string) {
      return jwtAuthentication({
        jwksUrl: `${origin}${path}`,
        issuer: ISSUER,
        audience: AUDIENCE,
        actor: toActor,
      });
    }

    function signWithKey(kid: string): Promise<string> {
      return new SignJWT(CLAIMS)
        .setProtectedHeader({ alg: "RS256", kid })
        .sign(privateKey);
    }
  });

  function toActor({
    sub,
    role,
  }: {
    readonly sub: string;
    readonly role?: unknown;
  }) {
    return { id: sub, role: String(role) };
  }

  function withSecret(
    options: Partial<
      Pick<JwtAuthenticationOptions, "issuer" | "audience" | "actor">
    > & {
      readonly secret?: string;
    } = {},
  ) {
    return jwtAuthentication({
      secret: SECRET,
      issuer: ISSUER,
      audience: AUDIENCE,
      actor: toActor,
      ...options,
    });
  }

  function signWithSecret(
    claims: JWTPayload,
    secret = SECRET,
  ): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode(secret));
  }

  function callWith(headers: Record<string, string> | undefined) {
    return { name: "orders.getOrder", input: {}, headers };
  }

  function callWithToken(token: string) {
    return callWith({ authorization: `Bearer ${token}` });
  }
});
