/**
 * Express application factory.
 *
 * Why `createApp()` instead of exporting a singleton app: tests (later) can build
 * an isolated instance per case; Docker / index.js just call this once at boot.
 */

import express from "express";

import { errorHandler } from "./middleware/errorHandler.js";
import { httpLogger } from "./middleware/httpLogger.js";
import { notFoundHandler } from "./middleware/notFound.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { registerRoutes } from "./routes/index.js";

export function createApp() {
  const app = express();

  // Body parser — size kept modest; payment JSON payloads should stay small in the lab.
  app.use(express.json({ limit: "64kb" }));

  // Order: request id before logs so every line carries correlation.
  app.use(requestIdMiddleware);
  app.use(httpLogger);

  registerRoutes(app);

  // 404 then errors — Express matches middleware in registration order.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
