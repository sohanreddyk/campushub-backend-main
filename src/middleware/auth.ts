/**
 * Authentication middleware.
 *
 * `requireAuth` reads `Authorization: Bearer <jwt>`, verifies it through the
 * auth service, and stores the token's subject on `res.locals` as the
 * authenticated user id. Handlers must take the caller's identity from here
 * (see `getAuthenticatedUserId`) and never from the request body or URL.
 *
 * Authorization of a specific record (does this user own reservation X?) is
 * NOT decided here: it needs the stored reservation, and middleware may not
 * touch models (CLAUDE.md §2). The reservation service receives the
 * authenticated id and enforces ownership atomically with the query.
 * Failures throw UnauthorizedError; the central error handler formats them.
 */
import type { NextFunction, Request, Response } from "express";

import { getJwtSecret } from "../config/env.js";
import { AUTH_REQUIRED_MESSAGE, verifyToken } from "../services/auth.service.js";
import { UnauthorizedError } from "../services/errors.js";

const BEARER_PREFIX = "Bearer ";

/** Reject the request with 401 unless it carries a valid bearer token. */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const header = req.get("Authorization");
  if (header === undefined || !header.startsWith(BEARER_PREFIX)) {
    throw new UnauthorizedError("UNAUTHORIZED", AUTH_REQUIRED_MESSAGE);
  }
  res.locals.authUserId = verifyToken(
    header.slice(BEARER_PREFIX.length).trim(),
    getJwtSecret(),
  );
  next();
}

/**
 * The user id that `requireAuth` authenticated for this request.
 * @throws UnauthorizedError when called on a route without `requireAuth`.
 */
export function getAuthenticatedUserId(res: Response): string {
  const userId: unknown = res.locals.authUserId;
  if (typeof userId !== "string" || userId === "") {
    throw new UnauthorizedError("UNAUTHORIZED", AUTH_REQUIRED_MESSAGE);
  }
  return userId;
}
