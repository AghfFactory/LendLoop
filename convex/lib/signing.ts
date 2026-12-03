// Signed tokens for the Convex <-> n8n integration.
//
// Each request carries `Authorization: Bearer <token>`: a compact JWS signed
// with HMAC-SHA256 (HS256) and a shared secret. One secret per direction. The
// claims carry the payload itself (`data`), so the signature covers exactly
// what the receiver acts on, and nothing outside the token is trusted.
//
// Why the JWS format rather than a hand-rolled "t=...,v1=..." header? n8n can
// sign and verify HS256 with a secret held in an n8n credential (encrypted at
// rest), so the secret never appears in workflow JSON, Code nodes or
// $env expressions. On this side it is plain Web Crypto HMAC, shown below.
//
// Checks on verify: alg pinned to HS256 (no "none" or alg confusion),
// constant-time signature check (crypto.subtle.verify), issuer, audience,
// scope, issued-at and expiry with a short maximum lifetime (replay window).

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const MIN_SECRET_LENGTH = 32;
export const MAX_TOKEN_LIFETIME_SECONDS = 300;
export const CLOCK_SKEW_SECONDS = 30;

export type TokenClaims = {
  iss: string;
  aud: string;
  scope: string;
  iat: number;
  exp: number;
  jti?: string;
  data?: unknown;
};

export type VerifyResult =
  | { ok: true; claims: TokenClaims }
  | { ok: false; reason: string };

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) throw new Error("not base64url");
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function assertStrongSecret(secret: string | undefined): asserts secret is string {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`Signing secret must be at least ${MIN_SECRET_LENGTH} characters.`);
  }
}

async function hmacKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export async function signToken(claims: TokenClaims, secret: string): Promise<string> {
  assertStrongSecret(secret);
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = base64UrlEncode(encoder.encode(JSON.stringify(claims)));
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(secret, "sign"),
    encoder.encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifyToken(
  token: string,
  secret: string | undefined,
  expected: { issuer: string; audience: string; scope: string },
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    return { ok: false, reason: "receiver secret not configured" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed token" };
  const [headerPart, payloadPart, signaturePart] = parts;

  let header: { alg?: unknown };
  let claims: Partial<TokenClaims>;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    header = JSON.parse(decoder.decode(base64UrlDecode(headerPart)));
    signature = base64UrlDecode(signaturePart);
  } catch {
    return { ok: false, reason: "malformed token" };
  }
  if (header.alg !== "HS256") return { ok: false, reason: "unexpected algorithm" };

  // Check the signature before reading the claims.
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret, "verify"),
    signature,
    encoder.encode(`${headerPart}.${payloadPart}`),
  );
  if (!valid) return { ok: false, reason: "bad signature" };

  try {
    claims = JSON.parse(decoder.decode(base64UrlDecode(payloadPart)));
  } catch {
    return { ok: false, reason: "malformed claims" };
  }

  if (claims.iss !== expected.issuer) return { ok: false, reason: "wrong issuer" };
  if (claims.aud !== expected.audience) return { ok: false, reason: "wrong audience" };
  if (claims.scope !== expected.scope) return { ok: false, reason: "wrong scope" };
  if (typeof claims.iat !== "number" || typeof claims.exp !== "number") {
    return { ok: false, reason: "missing iat/exp" };
  }
  if (claims.iat > nowSeconds + CLOCK_SKEW_SECONDS) return { ok: false, reason: "issued in the future" };
  if (claims.exp <= nowSeconds - CLOCK_SKEW_SECONDS) return { ok: false, reason: "expired" };
  if (claims.exp - claims.iat > MAX_TOKEN_LIFETIME_SECONDS) {
    return { ok: false, reason: "lifetime too long" };
  }

  return { ok: true, claims: claims as TokenClaims };
}

export function readBearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(authorization.trim());
  return match ? match[1] : null;
}
