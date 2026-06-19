/**
 * Best-effort persistence helpers for the idempotency ledger.
 *
 * Why "best-effort" in the error path: Express error handlers must still respond;
 * we avoid `await` there to keep the handler synchronous, at the cost that a process
 * crash immediately after `res.json` might skip the DB write. Payment-critical flows
 * should later move to "persist before ack" (transactional outbox / two-phase patterns).
 */

import { prisma } from "../db/prisma.js";
import { log } from "../utils/logger.js";

/**
 * @param {string} rowId
 * @param {number} responseStatus
 * @param {string} responseBody JSON text to replay verbatim
 */
export function persistIdempotencyCompleted(rowId, responseStatus, responseBody) {
  return prisma.idempotencyKey.update({
    where: { id: rowId },
    data: {
      status: "COMPLETED",
      responseStatus,
      responseBody,
    },
  });
}

/**
 * Marks an in-flight idempotency row as FAILED so a client may retry the same key
 * after an internal server error (distinct from COMPLETED replay semantics).
 *
 * @param {string} rowId
 */
export function persistIdempotencyFailed(rowId) {
  return prisma.idempotencyKey.update({
    where: { id: rowId },
    data: { status: "FAILED" },
  });
}

/**
 * Fire-and-forget wrapper with logging (see module header for tradeoffs).
 *
 * @param {Promise<unknown>} p
 * @param {string} label
 */
export function voidPersist(p, label) {
  void p.catch((err) => {
    log("error", label, {
      detail: err instanceof Error ? err.message : String(err),
    });
  });
}

/**
 * Persists terminal idempotency state for requests that failed before `res.json` ran
 * (so the `res.json` monkey-patch never fired). See `idempotencyMiddleware.js` header.
 *
 * @param {import("express").Request} req
 * @param {number} statusCode
 * @param {unknown} errorJsonBody Object that will be JSON.stringify'd for replay
 */
export function voidMarkIdempotencyFromError(req, statusCode, errorJsonBody) {
  const id = req.idempotencyContext?.rowId;
  if (!id) {
    return;
  }
  const serialized = JSON.stringify(errorJsonBody);
  if (statusCode >= 500) {
    voidPersist(
      persistIdempotencyFailed(id),
      "idempotency_persist_failed_mark_error",
    );
  } else {
    voidPersist(
      persistIdempotencyCompleted(id, statusCode, serialized),
      "idempotency_persist_completed_error_path_failed",
    );
  }
}
