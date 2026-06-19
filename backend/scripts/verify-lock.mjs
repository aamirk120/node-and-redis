/**
 * Manual verification script for the Redis lock implementation (Phase 6).
 *
 * Run from `backend/` with Redis reachable:
 *   node scripts/verify-lock.mjs
 *
 * Proves:
 * - Correct token deletes the key (via `releaseLock`).
 * - Wrong token is a no-op (Lua compare fails — key must remain).
 * - After correct release, a new acquire succeeds (bounded retry path exercised).
 */

import { randomUUID } from "node:crypto";
import Redis from "ioredis";

import { acquireLock, releaseLock } from "../src/locks/lockService.js";

const url = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
const redis = new Redis(url, { maxRetriesPerRequest: 2 });

const resourceKey = `verify:${randomUUID()}`;

try {
  const handle = await acquireLock(redis, {
    resourceKey,
    ttlSeconds: 30,
    maxAttempts: 1,
  });

  if (!handle) {
    console.error("FAIL: expected acquire to succeed");
    process.exit(1);
  }

  const wrongReleased = await releaseLock(redis, {
    redisKey: handle.redisKey,
    token: "00000000-0000-0000-0000-000000000000",
  });

  if (wrongReleased) {
    console.error("FAIL: wrong token must not delete key");
    process.exit(1);
  }

  const stillThere = await redis.get(handle.redisKey);
  if (stillThere !== handle.token) {
    console.error("FAIL: key should still exist with correct token");
    process.exit(1);
  }

  const ok = await releaseLock(redis, handle);
  if (!ok) {
    console.error("FAIL: release with correct token should succeed");
    process.exit(1);
  }

  const gone = await redis.get(handle.redisKey);
  if (gone !== null) {
    console.error("FAIL: key should be deleted after correct release");
    process.exit(1);
  }

  const second = await acquireLock(redis, {
    resourceKey,
    ttlSeconds: 10,
    maxAttempts: 3,
    maxWaitMs: 500,
    baseBackoffMs: 10,
  });

  if (!second) {
    console.error("FAIL: second acquire after release should succeed");
    process.exit(1);
  }

  await releaseLock(redis, second);

  console.log("OK: lock acquire, wrong-token no-op, correct release, re-acquire verified");
} finally {
  redis.disconnect();
}
