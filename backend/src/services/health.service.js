/**
 * Dependency health aggregation for load balancers / Compose healthchecks.
 *
 * Why a service layer: routes stay thin; the same checks can be reused from a
 * future CLI or readiness vs liveness split without duplicating I/O code.
 */

import { prisma } from "../db/prisma.js";
import { getRedis } from "../redis/client.js";
import { log } from "../utils/logger.js";

/**
 * @returns {Promise<{ status: string, checks: Record<string, string> }>}
 */
export async function getHealthStatus() {
  const body = {
    status: "ok",
    checks: {},
  };

  try {
    await getRedis().ping();
    body.checks.redis = "ok";
  } catch (err) {
    body.checks.redis = "error";
    body.status = "degraded";
    log("error", "health_redis_failed", {
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    body.checks.postgres = "ok";
  } catch (err) {
    body.checks.postgres = "error";
    body.status = "degraded";
    log("error", "health_postgres_failed", {
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return body;
}
