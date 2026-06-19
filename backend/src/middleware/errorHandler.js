/**
 * Central error boundary — last Express middleware.
 *
 * Contract (predictable JSON for clients and the React lab UI later):
 *   { "error": { "code": string, "message": string, "requestId": string } }
 *
 * Why separate operational vs 500: retries and alerts depend on **typed** errors;
 * leaking stack traces to browsers is a security footgun in production.
 *
 * Idempotency (Phase 7): if `req.idempotencyContext` exists and the handler failed
 * before the patched `res.json` could persist, we still finalize the ledger row so
 * retries replay the same failure envelope (or mark FAILED for 5xx).
 */

import { AppError } from "../utils/AppError.js";
import { getRequestId } from "../utils/requestContext.js";
import { log } from "../utils/logger.js";
import { voidMarkIdempotencyFromError } from "../idempotency/persist.js";

/**
 * @param {import("express").Response} res
 * @param {import("express").Request} req
 * @param {number} status
 * @param {string} code
 * @param {string} message
 */
function sendErrorJson(res, req, status, code, message) {
  const requestId = getRequestId() ?? "unknown";
  const payload = {
    error: {
      code,
      message,
      requestId,
    },
  };
  voidMarkIdempotencyFromError(req, status, payload);
  return res.status(status).json(payload);
}

/**
 * @type {import("express").ErrorRequestHandler}
 */
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    log("warn", "app_error", {
      code: err.code,
      statusCode: err.statusCode,
      detail: err.message,
    });
    return sendErrorJson(res, req, err.statusCode, err.code, err.message);
  }

  if (err instanceof SyntaxError && "body" in err) {
    log("warn", "bad_json", { detail: err.message });
    return sendErrorJson(
      res,
      req,
      400,
      "INVALID_JSON",
      "Request body could not be parsed as JSON",
    );
  }

  log("error", "unhandled_error", {
    name: err?.name,
    message: err?.message,
    stack: process.env.NODE_ENV === "development" ? err?.stack : undefined,
  });

  const message =
    process.env.NODE_ENV === "development" && err instanceof Error
      ? err.message
      : "Internal server error";

  return sendErrorJson(res, req, 500, "INTERNAL", message);
}
