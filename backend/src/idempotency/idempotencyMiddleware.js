/**
 * Stripe-style idempotency for mutating routes (Phase 7).
 *
 * Flow:
 * 1. Read `Idempotency-Key` (optional or required per options).
 * 2. Fingerprint = SHA-256 of method + path + canonical JSON body (sorted keys).
 * 3. Upsert / read `idempotency_keys` for composite (route, idempotencyKey).
 *    - COMPLETED → replay stored HTTP status + body if fingerprint matches; else 422.
 *    - IN_FLIGHT (same fingerprint) → 409 concurrent duplicate.
 *    - FAILED (same fingerprint) → reset row to IN_FLIGHT and allow retry.
 *    - Missing → INSERT IN_FLIGHT (race: catch P2002 and re-evaluate).
 * 4. Patch `res.json` once to mark COMPLETED after the handler serializes the payload.
 *
 * See IDEMPOTENCY.md for why this complements locks (retries vs concurrency).
 */

import { AppError } from "../utils/AppError.js";
import { log } from "../utils/logger.js";
import { prisma } from "../db/prisma.js";
import { buildFingerprint, defaultRouteKey } from "./fingerprint.js";
import { persistIdempotencyCompleted, voidPersist } from "./persist.js";

/**
 * @typedef {Object} IdempotencyMiddlewareOptions
 * @property {boolean} [required=false] When true, missing header yields 400.
 * @property {(req: import("express").Request) => string} [routeKey] Defaults to `METHOD baseUrl+path`.
 */

/**
 * @param {import("@prisma/client").IdempotencyKey} row
 * @param {string} fingerprint
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {boolean} true if response was fully handled (caller should stop)
 */
function tryReplayCompleted(row, fingerprint, res, next, route) {
  if (row.status !== "COMPLETED" || row.responseBody == null) {
    return false;
  }
  if (row.fingerprint !== fingerprint) {
    next(
      new AppError(
        422,
        "IDEMPOTENCY_FINGERPRINT_MISMATCH",
        "Idempotency-Key was already used with a different request body",
      ),
    );
    return true;
  }
  log("info", "idempotency_replay", { route });
  res
    .status(row.responseStatus ?? 200)
    .type("application/json")
    .send(row.responseBody);
  return true;
}

/**
 * @param {import("@prisma/client").IdempotencyKey} row
 * @param {string} fingerprint
 * @param {import("express").NextFunction} next
 * @returns {boolean} true if handled (error passed to next)
 */
function assertNotBlockingInFlight(row, fingerprint, next) {
  if (row.status !== "IN_FLIGHT") {
    return false;
  }
  if (row.fingerprint !== fingerprint) {
    next(
      new AppError(
        422,
        "IDEMPOTENCY_FINGERPRINT_MISMATCH",
        "Idempotency-Key is in flight for a different payload",
      ),
    );
    return true;
  }
  next(
    new AppError(
      409,
      "IDEMPOTENCY_IN_FLIGHT",
      "An identical request is still being processed; retry with the same Idempotency-Key",
    ),
  );
  return true;
}

/**
 * @param {IdempotencyMiddlewareOptions} [options]
 * @returns {import("express").RequestHandler}
 */
export function createIdempotencyMiddleware(options = {}) {
  const { required = false, routeKey = defaultRouteKey } = options;

  return async function idempotencyMiddleware(req, res, next) {
    const headerRaw = req.get("Idempotency-Key");
    const header = headerRaw?.trim();

    if (!header) {
      if (required) {
        return next(
          new AppError(
            400,
            "IDEMPOTENCY_KEY_REQUIRED",
            "Idempotency-Key header is required for this endpoint",
          ),
        );
      }
      return next();
    }

    const route = routeKey(req);
    const fingerprint = buildFingerprint(req);

    try {
      let row = await prisma.idempotencyKey.findUnique({
        where: {
          route_idempotencyKey: {
            route,
            idempotencyKey: header,
          },
        },
      });

      if (row && tryReplayCompleted(row, fingerprint, res, next, route)) {
        return;
      }

      if (row && assertNotBlockingInFlight(row, fingerprint, next)) {
        return;
      }

      if (row?.status === "FAILED") {
        if (row.fingerprint !== fingerprint) {
          return next(
            new AppError(
              422,
              "IDEMPOTENCY_FINGERPRINT_MISMATCH",
              "Idempotency-Key failed previously and does not match this payload",
            ),
          );
        }
        row = await prisma.idempotencyKey.update({
          where: { id: row.id },
          data: {
            status: "IN_FLIGHT",
            responseStatus: null,
            responseBody: null,
          },
        });
      }

      if (!row) {
        try {
          row = await prisma.idempotencyKey.create({
            data: {
              route,
              idempotencyKey: header,
              fingerprint,
              status: "IN_FLIGHT",
            },
          });
        } catch (err) {
          const code = /** @type {{ code?: string }} */ (err).code;
          if (code !== "P2002") {
            throw err;
          }
          row = await prisma.idempotencyKey.findUnique({
            where: {
              route_idempotencyKey: { route, idempotencyKey: header },
            },
          });
          if (!row) {
            throw err;
          }
          if (tryReplayCompleted(row, fingerprint, res, next, route)) {
            return;
          }
          if (assertNotBlockingInFlight(row, fingerprint, next)) {
            return;
          }
          return next(err);
        }
      }

      if (!row || row.status !== "IN_FLIGHT") {
        return next(
          new AppError(500, "IDEMPOTENCY_STATE", "Unexpected idempotency row state"),
        );
      }

      if (row.fingerprint !== fingerprint) {
        return next(
          new AppError(
            422,
            "IDEMPOTENCY_FINGERPRINT_MISMATCH",
            "Stored fingerprint does not match this request",
          ),
        );
      }

      const ctx = { rowId: row.id, route, key: header };
      req.idempotencyContext = ctx;

      const originalJson = res.json.bind(res);
      res.json = function idempotentJson(body) {
        const status = res.statusCode;
        const serialized = JSON.stringify(body);
        voidPersist(
          persistIdempotencyCompleted(ctx.rowId, status, serialized),
          "idempotency_persist_completed_failed",
        );
        return originalJson(body);
      };

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
