/**
 * Tiny API metadata endpoint so the frontend can verify base URL / version later.
 *
 * @type {import("express").RequestHandler}
 */
export function getApiMeta(_req, res) {
  res.json({
    name: "payments-lab-backend",
    phase: 7,
    docs: "See repository README and ARCHITECTURE.md",
  });
}
