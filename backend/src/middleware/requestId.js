/**
 * Assigns a per-request correlation id, exposed as `X-Request-Id` on the response.
 * If the client already sent `X-Request-Id`, we echo it back — useful when a gateway
 * generates the id and you want logs to match upstream tracing.
 */

import { randomUUID } from "node:crypto";

import { requestContext } from "../utils/requestContext.js";

const HEADER = "x-request-id";

/**
 * @type {import("express").RequestHandler}
 */
export function requestIdMiddleware(req, res, next) {
  const incoming = req.get(HEADER);
  const id = incoming && incoming.trim().length > 0 ? incoming.trim() : randomUUID();
  res.setHeader(HEADER, id);

  requestContext.run({ requestId: id }, () => next());
}
