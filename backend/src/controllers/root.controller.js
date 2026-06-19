/**
 * Root landing — human-friendly pointer for operators curling the service.
 *
 * @type {import("express").RequestHandler}
 */
export function getRoot(_req, res) {
  res
    .type("text/plain")
    .send("payments-lab backend — try GET /health and GET /api/meta\n");
}
