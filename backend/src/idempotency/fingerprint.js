/**
 * Request fingerprint for idempotency — detects same key with a different payload
 * (Stripe-style mismatch rejection).
 *
 * Why hash canonical JSON: key order in objects is not guaranteed across serializers;
 * we sort keys recursively so logically identical bodies produce identical digests.
 */

import { createHash } from "node:crypto";

/**
 * Deterministic JSON-like serialization for plain objects/arrays/primitives only.
 * (Lab scope: JSON request bodies; do not pass Map/Date/BigInt here.)
 *
 * @param {unknown} value
 * @returns {string}
 */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(obj).sort();
  const parts = keys.map(
    (k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`,
  );
  return `{${parts.join(",")}}`;
}

/**
 * @param {import("express").Request} req
 * @returns {string} hex sha256
 */
export function buildFingerprint(req) {
  const path = `${req.baseUrl ?? ""}${req.path ?? ""}`;
  const payload = `${req.method.toUpperCase()}\n${path}\n${stableStringify(req.body ?? {})}`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * Stable route key for the idempotency ledger (no query string — cache varies by path only).
 *
 * @param {import("express").Request} req
 * @returns {string}
 */
export function defaultRouteKey(req) {
  return `${req.method.toUpperCase()} ${req.baseUrl ?? ""}${req.path ?? ""}`;
}
