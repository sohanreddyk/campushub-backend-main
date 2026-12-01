/**
 * Auth token service — issues and verifies HS256 JSON Web Tokens.
 *
 * Built on node:crypto so the backend needs no extra dependency. Hardening:
 *   - only HS256 is accepted (the header's `alg` is checked, so "none" and
 *     algorithm-confusion tokens fail);
 *   - the signature is checked first and compared in constant time;
 *   - a token must carry a non-empty string `sub` (the user id) and an
 *     unexpired numeric `exp`;
 *   - every rejection throws the same UnauthorizedError, so a caller learns
 *     nothing about why a token failed.
 * No HTTP concerns live here; middleware/auth.ts reads the header.
 */
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

import { UnauthorizedError } from "./errors.js";

const JWT_ALGORITHM = "HS256" as const;
const HMAC_DIGEST = "sha256" as const;

/** Message sent for every authentication failure (deliberately uninformative). */
export const AUTH_REQUIRED_MESSAGE = "A valid bearer token is required";

function unauthorized(): UnauthorizedError {
  return new UnauthorizedError("UNAUTHORIZED", AUTH_REQUIRED_MESSAGE);
}

function nowInSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function encodeSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** Decode one base64url JSON segment, or throw UnauthorizedError. */
function decodeSegment(segment: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
  } catch {
    throw unauthorized();
  }
  if (!isRecord(parsed)) {
    throw unauthorized();
  }
  return parsed;
}

function computeSignature(signingInput: string, secret: string): Buffer {
  return createHmac(HMAC_DIGEST, secret).update(signingInput).digest();
}

/**
 * Issue a signed token for a user.
 * @param ttlSeconds - Lifetime from `nowSeconds`; the token expires after it.
 * @param nowSeconds - Issue time (Unix seconds); injectable for tests.
 */
export function signToken(
  userId: string,
  secret: string,
  ttlSeconds: number,
  nowSeconds: number = nowInSeconds(),
): string {
  const header = encodeSegment({ alg: JWT_ALGORITHM, typ: "JWT" });
  const payload = encodeSegment({
    sub: userId,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  });
  const signature = computeSignature(`${header}.${payload}`, secret).toString(
    "base64url",
  );
  return `${header}.${payload}.${signature}`;
}

/**
 * Verify a token and return the user id (`sub`) it was issued to.
 * @param nowSeconds - Current time (Unix seconds); injectable for tests.
 * @throws UnauthorizedError when the token is malformed, forged, signed with
 *   another secret or algorithm, expired, or lacks a usable `sub`/`exp`.
 */
export function verifyToken(
  token: string,
  secret: string,
  nowSeconds: number = nowInSeconds(),
): string {
  const segments = token.split(".");
  const [encodedHeader, encodedPayload, encodedSignature] = segments;
  if (
    segments.length !== 3 ||
    encodedHeader === undefined ||
    encodedPayload === undefined ||
    encodedSignature === undefined
  ) {
    throw unauthorized();
  }

  // Signature first: nothing in an unauthenticated payload is trusted.
  const expected = computeSignature(`${encodedHeader}.${encodedPayload}`, secret);
  const provided = Buffer.from(encodedSignature, "base64url");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw unauthorized();
  }

  const header = decodeSegment(encodedHeader);
  if (header["alg"] !== JWT_ALGORITHM) {
    throw unauthorized();
  }

  const claims = decodeSegment(encodedPayload);
  const subject = claims["sub"];
  const expiresAt = claims["exp"];
  if (
    typeof subject !== "string" ||
    subject.trim() === "" ||
    typeof expiresAt !== "number" ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= nowSeconds
  ) {
    throw unauthorized();
  }
  return subject;
}
