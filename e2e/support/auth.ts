/**
 * E2E authentication helpers (Lab 10).
 *
 * The API now requires a bearer token on /reservations routes. The E2E
 * launcher fixes the API's JWT_SECRET to E2E_JWT_SECRET, and this module mints
 * matching HS256 tokens for the browser app (via VITE_CAMPUSHUB_TOKEN in
 * playwright.config.ts) and for the specs' direct API calls.
 *
 * It signs with node:crypto on purpose instead of importing the backend: the
 * launcher runs under Node's type stripping and the backend is only compiled
 * into dist/ at startup. The secret is for throwaway E2E runs only.
 */
import { createHmac } from "node:crypto";

/** Signing secret shared by the E2E API process and the tokens below. */
export const E2E_JWT_SECRET = "e2e-only-secret-e2e-only-secret-0123456789";

const TOKEN_TTL_SECONDS = 3600;

function encodeSegment(value: object): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** A signed token whose subject is `userId`, valid for an hour. */
export function e2eToken(userId: string): string {
  const issuedAt = Math.floor(Date.now() / 1000);
  const signingInput = `${encodeSegment({ alg: "HS256", typ: "JWT" })}.${encodeSegment(
    { sub: userId, iat: issuedAt, exp: issuedAt + TOKEN_TTL_SECONDS },
  )}`;
  const signature = createHmac("sha256", E2E_JWT_SECRET)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

/** The `Authorization` header value for `userId`. */
export function bearerHeader(userId: string): string {
  return `Bearer ${e2eToken(userId)}`;
}
