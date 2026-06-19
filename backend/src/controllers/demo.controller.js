/**
 * Demo handlers for teaching HTTP primitives (idempotency replay visible in payloads).
 */

/**
 * POST /api/demo/idempotent-echo — returns a random `nonce` each **first** successful
 * execution; retries with the same `Idempotency-Key` + body replay the stored nonce.
 *
 * @type {import("express").RequestHandler}
 */
export function postIdempotentEcho(req, res) {
  res.status(200).json({
    ok: true,
    echo: req.body ?? {},
    nonce: Math.random().toString(36).slice(2, 12),
    at: new Date().toISOString(),
  });
}
