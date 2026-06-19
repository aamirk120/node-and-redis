/**
 * Logs one line per finished HTTP request (duration + status).
 * Placed after `requestId` so `log()` can pick up correlation from ALS.
 */

import { log } from "../utils/logger.js";

/**
 * @type {import("express").RequestHandler}
 */
export function httpLogger(req, res, next) {
  const start = performance.now();

  res.on("finish", () => {
    const durationMs = Math.round(performance.now() - start);
    log("info", "http_request", {
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      durationMs,
    });
  });

  next();
}
