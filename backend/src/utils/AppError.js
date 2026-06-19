/**
 * Operational error: safe to send a **typed** message to clients (still curated).
 * Distinct from programmer bugs (null dereference) which become generic 500s.
 */

export class AppError extends Error {
  /**
   * @param {number} statusCode HTTP status
   * @param {string} code Stable machine-readable code, e.g. "ORDER_NOT_FOUND"
   * @param {string} message Human-readable message
   */
  constructor(statusCode, code, message) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
  }
}
