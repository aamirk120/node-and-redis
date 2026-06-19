/**
 * Redis (ioredis) singleton for connection reuse across the process.
 * Lock service (Phase 6) and health checks will share this client.
 */

import Redis from "ioredis";

/** @type {Redis | null} */
let client = null;

/**
 * @returns {Redis}
 */
export function getRedis() {
  if (!client) {
    const url = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
    client = new Redis(url, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
  }
  return client;
}

export function disconnectRedis() {
  if (client) {
    client.disconnect();
    client = null;
  }
}
