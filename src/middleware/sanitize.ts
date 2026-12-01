/**
 * Request sanitization middleware (OWASP A03: injection).
 *
 * Rejects (400) any request whose JSON body or query string contains an
 * object key that MongoDB or JavaScript would treat specially:
 *   - keys containing `$`  (query operators such as `$ne`, `$gt`, `$where`,
 *     and bracket forms like `type[$ne]`);
 *   - keys containing `.`  (dotted field paths such as `a.b`);
 *   - the `__proto__` key  (prototype pollution).
 *
 * Why reject instead of strip (the express-mongo-sanitize behaviour):
 *   - Express 5 re-parses `req.query` on every access, so a stripped copy
 *     cannot be written back, and express-mongo-sanitize is known to fail on
 *     Express 5 for that reason;
 *   - silently rewriting a body changes its meaning, and hides the attack.
 *
 * This is defense in depth: controllers already require plain strings, so no
 * operator object reaches a Mongoose query today. Route params are always
 * strings and are validated in the controllers/services.
 */
import type { NextFunction, Request, Response } from "express";

import { ValidationError } from "../services/errors.js";

const PROTOTYPE_KEY = "__proto__";

function isUnsafeKey(key: string): boolean {
  return key.includes("$") || key.includes(".") || key === PROTOTYPE_KEY;
}

/**
 * True when any object key, at any depth, is unsafe. Iterative, so a deeply
 * nested payload cannot exhaust the call stack.
 */
function containsUnsafeKey(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (Array.isArray(current)) {
      for (const item of current) {
        pending.push(item);
      }
    } else if (typeof current === "object" && current !== null) {
      for (const [key, child] of Object.entries(current)) {
        if (isUnsafeKey(key)) {
          return true;
        }
        pending.push(child);
      }
    }
  }
  return false;
}

/** Reject requests whose body or query string carries operator-like keys. */
export function sanitizeRequest(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (containsUnsafeKey(req.body)) {
    throw new ValidationError("INVALID_BODY", "Request body contains a disallowed key");
  }
  if (containsUnsafeKey(req.query)) {
    throw new ValidationError(
      "INVALID_QUERY",
      "Query string contains a disallowed key",
    );
  }
  next();
}
