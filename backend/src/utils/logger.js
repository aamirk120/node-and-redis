/**
 * Minimal structured logger (stdout JSON lines).
 *
 * Why not pino/winston yet: keep Phase 5 dependency-free; you can swap this module
 * later without touching controllers. Shape matches common production log objects
 * so the lab transfers to real observability stacks easily.
 */

import { getRequestId } from "./requestContext.js";

/**
 * @param {"debug"|"info"|"warn"|"error"} level
 * @param {string} message
 * @param {Record<string, unknown>} [meta]
 */
export function log(level, message, meta = {}) {
  const line = {
    ts: new Date().toISOString(),
    level,
    message,
    requestId: getRequestId(),
    ...meta,
  };
  const serialized = JSON.stringify(line);
  if (level === "error") {
    console.error(serialized);
  } else {
    console.log(serialized);
  }
}
