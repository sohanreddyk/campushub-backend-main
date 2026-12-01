/**
 * Test helpers for authenticated requests.
 *
 * `setup.ts` exports TEST_JWT_SECRET as JWT_SECRET for every test file, so
 * tokens minted here are accepted by the real `requireAuth` middleware.
 */
import { signToken } from "../services/auth.service.js";

/** Throwaway signing secret for tests only (at least 32 characters). */
export const TEST_JWT_SECRET = "test-secret-test-secret-test-secret-0123";

const TEST_TOKEN_TTL_SECONDS = 3600;

/** A valid `Authorization` header value for the given user. */
export function bearerFor(userId: string): string {
  return `Bearer ${signToken(userId, TEST_JWT_SECRET, TEST_TOKEN_TTL_SECONDS)}`;
}
