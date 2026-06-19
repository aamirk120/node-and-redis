/**
 * Central route registration — single place to see the URL map (high-level).
 */

import * as rootController from "../controllers/root.controller.js";
import { apiRouter } from "./api.routes.js";
import { healthRouter } from "./health.routes.js";

/**
 * @param {import("express").Express} app
 */
export function registerRoutes(app) {
  app.get("/", rootController.getRoot);
  app.use("/health", healthRouter);
  app.use("/api", apiRouter);

  // Placeholder for Phase 7+ payment routes:
  // app.use("/api/orders", ordersRouter);
}
