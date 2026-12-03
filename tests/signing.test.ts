import { describe, expect, test } from "vitest";
import { signToken, verifyToken, readBearerToken, type TokenClaims } from "../convex/lib/signing";

const secret = "a-very-long-shared-secret-for-tests-0123456789";
const expected = { issuer: "lendloop-n8n", audience: "lendloop-convex", scope: "automation-events:write" };
const now = 1_800_000_000;

function claims(overrides: Partial<TokenClaims> = {}): TokenClaims {
  return {
    iss: expected.issuer,
    aud: expected.audience,
    scope: expected.scope,
    iat: now,
    exp: now + 300,
    data: { hello: "world" },
    ...overrides,
  };
}

function b64url(value: unknown) {
  return btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("HS256 signed tokens", () => {
  test("round trip returns the signed claims", async () => {
    const token = await signToken(claims(), secret);
    const result = await verifyToken(token, secret, expected, now);
    expect(result).toEqual({ ok: true, claims: claims() });
  });

  test("a changed payload fails the signature check", async () => {
    const [header, , signature] = (await signToken(claims(), secret)).split(".");
    const forged = `${header}.${b64url(claims({ data: { hello: "attacker" } }))}.${signature}`;
    expect(await verifyToken(forged, secret, expected, now)).toEqual({ ok: false, reason: "bad signature" });
  });

  test("a different secret fails the signature check", async () => {
    const token = await signToken(claims(), secret);
    const result = await verifyToken(token, `${secret}-other`, expected, now);
    expect(result).toMatchObject({ ok: false, reason: "bad signature" });
  });

  test('alg "none" and other algorithms are rejected', async () => {
    const unsigned = `${b64url({ alg: "none", typ: "JWT" })}.${b64url(claims())}.`;
    expect(await verifyToken(unsigned, secret, expected, now)).toMatchObject({ ok: false });
    const rs256 = `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url(claims())}.c2ln`;
    expect(await verifyToken(rs256, secret, expected, now)).toMatchObject({ ok: false, reason: "unexpected algorithm" });
  });

  test("expired tokens and long-lived tokens are rejected", async () => {
    const expired = await signToken(claims({ iat: now - 400, exp: now - 100 }), secret);
    expect(await verifyToken(expired, secret, expected, now)).toMatchObject({ reason: "expired" });
    const longLived = await signToken(claims({ exp: now + 3600 }), secret);
    expect(await verifyToken(longLived, secret, expected, now)).toMatchObject({ reason: "lifetime too long" });
    const future = await signToken(claims({ iat: now + 600, exp: now + 700 }), secret);
    expect(await verifyToken(future, secret, expected, now)).toMatchObject({ reason: "issued in the future" });
  });

  test("issuer, audience and scope must all match", async () => {
    for (const [override, reason] of [
      [{ iss: "someone-else" }, "wrong issuer"],
      [{ aud: "lendloop-n8n" }, "wrong audience"],
      [{ scope: "overdue-loans:read" }, "wrong scope"],
    ] as const) {
      const token = await signToken(claims(override), secret);
      expect(await verifyToken(token, secret, expected, now)).toMatchObject({ ok: false, reason });
    }
  });

  test("weak or missing secrets are refused", async () => {
    await expect(signToken(claims(), "short")).rejects.toThrow(/at least 32/);
    const token = await signToken(claims(), secret);
    expect(await verifyToken(token, undefined, expected, now)).toMatchObject({ ok: false });
  });

  test("bearer header parsing", () => {
    expect(readBearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(readBearerToken("Basic abc")).toBeNull();
    expect(readBearerToken(null)).toBeNull();
  });
});
