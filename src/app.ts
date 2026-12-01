/**
 * Express application factory.
 *
 * Builds the Express (v5) application, mounts the versioned API router, and
 * registers not-found and error-handling middleware. Importing this module
 * has no side effects: src/server.ts connects to MongoDB and listens. Business
 * logic and DB access live in the service/model layers, not here.
 */
import express from "express";
import type { Request, Response, Express } from "express";

import { errorHandler } from "./middleware/errorHandler.js";
import { sanitizeRequest } from "./middleware/sanitize.js";
import { apiRouter } from "./routes/index.js";

const API_PREFIX = "/api/v1" as const;

/** Largest accepted JSON request body (the API's payloads are tiny). */
const JSON_BODY_LIMIT = "16kb" as const;

export function createApp(): Express {
  const app: Express = express();

  // Don't advertise the framework, and cap the body size.
  app.disable("x-powered-by");
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  // Reject NoSQL-operator and prototype-pollution keys before any route runs.
  app.use(sanitizeRequest);

  app.use(API_PREFIX, apiRouter);

  // 404 for unmatched routes.
  app.use((_req: Request, res: Response): void => {
    res.status(404).json({ error: "Not Found" });
  });

  // Centralized error handling: formats every error response (registered
  // last so it sees errors from routes, controllers, and body parsing).
  app.use(errorHandler);

  return app;
}
