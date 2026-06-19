/**
 * Request-scoped context via AsyncLocalStorage (Node.js async_hooks).
 *
 * Why: In distributed systems you need **correlation IDs** on every log line and
 * error payload. Passing `req` through every service method is noisy; ALS lets any
 * async code in the request chain read `requestId` without threading parameters.
 *
 * Caveat: context does not propagate through some userland queue libraries unless
 * they preserve async resource continuity — fine for typical Express + Prisma flows.
 */

import { AsyncLocalStorage } from "node:async_hooks";

/** @typedef {{ requestId: string }} RequestContextStore */

export const requestContext = new AsyncLocalStorage();

/**
 * @returns {string | undefined}
 */
export function getRequestId() {
  return requestContext.getStore()?.requestId;
}
