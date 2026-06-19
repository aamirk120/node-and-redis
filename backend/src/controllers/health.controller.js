/**
 * HTTP adapter for health checks — maps service result to status code.
 * Controllers own HTTP concerns (status codes, headers), not business rules.
 */

import { getHealthStatus } from "../services/health.service.js";

/**
 * GET /health — 200 if all checks ok, 503 if any dependency degraded.
 *
 * @type {import("express").RequestHandler}
 */
export async function getHealth(_req, res, next) {
  try {
    const body = await getHealthStatus();
    const code = body.status === "ok" ? 200 : 503;
    res.status(code).json(body);
  } catch (err) {
    next(err);
  }
}
