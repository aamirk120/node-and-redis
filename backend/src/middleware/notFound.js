/**
 * Catches unmatched routes — distinct from 500 (server knew it had no handler).
 */

import { AppError } from "../utils/AppError.js";

/**
 * @type {import("express").RequestHandler}
 */
export function notFoundHandler(req, _res, next) {
  next(new AppError(404, "NOT_FOUND", `No route for ${req.method} ${req.originalUrl}`));
}
