/**
 * Redis distributed lock helper — teaching-oriented but production-patterned.
 *
 * Acquire: one atomic `SET key token NX EX ttl` (never SETNX + EXPIRE separately).
 * Release: Lua script compares token before DEL so we never drop another holder's lock.
 *
 * See repository DISTRIBUTED_LOCKS.md for failure modes (TTL expiry, unsafe unlock).
 */

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { log } from "../utils/logger.js";
import { sleep } from "../utils/sleep.js";
import { AppError } from "../utils/AppError.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Loaded once at module init — small file, avoids per-request disk I/O. */
const UNLOCK_SCRIPT = readFileSync(join(__dirname, "unlock.lua"), "utf8");

/** Namespace prefix so lab locks never collide with unrelated Redis keys. */
const KEY_PREFIX = "locks:v1:";

/**
 * @param {string} resourceKey
 * @returns {string}
 */
function toRedisKey(resourceKey) {
  const trimmed = resourceKey.trim();
  if (!trimmed) {
    throw new AppError(400, "INVALID_LOCK_KEY", "resourceKey must be non-empty");
  }
  return `${KEY_PREFIX}${trimmed}`;
}

/**
 * @typedef {Object} LockHandle
 * @property {string} token   Ownership token (UUID) — treat as secret; do not log in full in production logs.
 * @property {string} redisKey Full Redis key used for SET / EVAL.
 */

/**
 * @typedef {Object} AcquireLockOptions
 * @property {string} resourceKey Logical resource id, e.g. `order:${uuid}` (prefix added internally).
 * @property {number} ttlSeconds  Lease TTL; must be long enough for critical section, short enough for liveness.
 * @property {number} [maxAttempts=1] Number of SET attempts (1 = fail-fast after first miss).
 * @property {number} [maxWaitMs=2500] Wall-clock budget for retries (ignored if maxAttempts is 1).
 * @property {number} [baseBackoffMs=25] First backoff base before exponential growth + jitter.
 */

/**
 * Try to acquire a lock using `SET key token NX EX ttl`.
 *
 * @param {import("ioredis").Redis} redis
 * @param {AcquireLockOptions} options
 * @returns {Promise<LockHandle | null>} handle or null if not acquired within policy
 */
export async function acquireLock(redis, options) {
  const {
    resourceKey,
    ttlSeconds,
    maxAttempts = 1,
    maxWaitMs = 2500,
    baseBackoffMs = 25,
  } = options;

  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 86400) {
    throw new AppError(
      400,
      "INVALID_LOCK_TTL",
      "ttlSeconds must be an integer between 1 and 86400",
    );
  }

  const redisKey = toRedisKey(resourceKey);
  const token = randomUUID();
  const started = Date.now();
  let attempt = 0;

  while (true) {
    attempt += 1;

    // ioredis: SET key value EX ttl NX  →  atomic claim + lease (see DISTRIBUTED_LOCKS.md).
    const result = await redis.set(redisKey, token, "EX", ttlSeconds, "NX");

    if (result === "OK") {
      log("info", "lock_acquired", {
        redisKey,
        attempt,
        ttlSeconds,
        waitedMs: Date.now() - started,
      });
      return { token, redisKey };
    }

    if (attempt >= maxAttempts) {
      log("warn", "lock_acquire_exhausted_attempts", {
        redisKey,
        attempt,
        maxAttempts,
      });
      return null;
    }

    if (Date.now() - started >= maxWaitMs) {
      log("warn", "lock_acquire_exhausted_time", {
        redisKey,
        attempt,
        maxWaitMs,
      });
      return null;
    }

    // Exponential backoff with bounded jitter to reduce thundering herd under contention.
    const exp = Math.min(
      baseBackoffMs * 2 ** (attempt - 1),
      500,
    );
    const jitter = Math.floor(Math.random() * 50);
    await sleep(exp + jitter);
  }
}

/**
 * Release a lock only if the token still matches the stored value.
 *
 * @param {import("ioredis").Redis} redis
 * @param {LockHandle} handle
 * @returns {Promise<boolean>} true if DEL ran (we owned the key), false otherwise
 */
export async function releaseLock(redis, handle) {
  const deleted = await redis.eval(UNLOCK_SCRIPT, 1, handle.redisKey, handle.token);
  const ok = deleted === 1;

  if (!ok) {
    log("warn", "lock_release_noop", {
      redisKey: handle.redisKey,
      hint: "token mismatch, key missing, or lease already expired",
    });
  } else {
    log("info", "lock_released", { redisKey: handle.redisKey });
  }

  return ok;
}

/**
 * Run `fn` while holding the lock; always attempts unlock in `finally`.
 * Throws `AppError` 409 if the lock cannot be acquired under the retry policy.
 *
 * @template T
 * @param {import("ioredis").Redis} redis
 * @param {AcquireLockOptions} options
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withLock(redis, options, fn) {
  const handle = await acquireLock(redis, options);
  if (!handle) {
    throw new AppError(
      409,
      "LOCK_NOT_ACQUIRED",
      "Could not acquire distributed lock within retry budget",
    );
  }

  try {
    return await fn();
  } finally {
    await releaseLock(redis, handle);
  }
}
