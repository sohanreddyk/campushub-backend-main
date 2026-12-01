/**
 * The current student.
 *
 * CampusHub has no login screen. The backend requires a bearer token for
 * reservations, and the client sends the one configured here. Both values come
 * from Vite environment variables (e.g. in client/.env.local):
 *   VITE_CAMPUSHUB_USER_ID  the `userId` sent with bookings (default student-001)
 *   VITE_CAMPUSHUB_TOKEN    a JWT whose `sub` is that same user id
 * A VITE_* value is compiled into the page, so this is a development and demo
 * mechanism only: a real deployment needs a login flow that issues the token.
 */

const FALLBACK_USER_ID = "student-001";

function resolveCurrentUserId(): string {
  const configured: string | undefined = import.meta.env.VITE_CAMPUSHUB_USER_ID;
  if (configured === undefined || configured.trim() === "") {
    return FALLBACK_USER_ID;
  }
  return configured.trim();
}

function resolveCurrentUserToken(): string | undefined {
  const configured: string | undefined = import.meta.env.VITE_CAMPUSHUB_TOKEN;
  if (configured === undefined || configured.trim() === "") {
    return undefined;
  }
  return configured.trim();
}

export const CURRENT_USER_ID: string = resolveCurrentUserId();

/** Bearer token for the API, or undefined when none is configured. */
export const CURRENT_USER_TOKEN: string | undefined = resolveCurrentUserToken();
