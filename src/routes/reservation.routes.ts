/**
 * Reservation routes — route definitions only.
 *
 * Wires HTTP method + path to controller handlers per the OpenAPI contract
 * (docs/openapi.yaml). No request parsing, no business logic, no DB access.
 *
 * Endpoints:
 *   GET  /resources                 -> resource.controller listResources (public)
 *   POST /reservations              -> requireAuth, createReservation
 *   GET  /reservations/user/:userId -> requireAuth, getUserReservations
 *   PATCH /reservations/:id/cancel  -> requireAuth, cancelReservation
 */
import { Router } from "express";

import {
  cancelReservation,
  createReservation,
  getUserReservations,
} from "../controllers/reservation.controller.js";
import { listResources } from "../controllers/resource.controller.js";
import { requireAuth } from "../middleware/auth.js";

const reservationRouter: Router = Router();

reservationRouter.get("/resources", listResources);
reservationRouter.post("/reservations", requireAuth, createReservation);
reservationRouter.get(
  "/reservations/user/:userId",
  requireAuth,
  getUserReservations,
);
reservationRouter.patch(
  "/reservations/:id/cancel",
  requireAuth,
  cancelReservation,
);

export { reservationRouter };
