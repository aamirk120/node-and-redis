# Backend (Express + Prisma + Redis)

This folder will hold the **Distributed Payments Lab** API: orders, payments, Redis locks, idempotency middleware, and demo endpoints (safe vs unsafe paths).

## Target layout (`src/`)

| Path | Responsibility |
|------|----------------|
| `src/routes/` | HTTP route wiring only |
| `src/controllers/` | Request/response mapping, validation entry |
| `src/services/` | Business logic (orders, payments, simulations) |
| `src/middleware/` | Logging, errors, request IDs, idempotency |
| `src/redis/` | ioredis client bootstrap, connection helpers |
| `src/locks/` | Distributed lock acquire/release (Lua unlock) |
| `src/idempotency/` | Key + fingerprint handling (used by middleware) |
| `src/db/` | Prisma singleton / DB helpers |
| `src/utils/` | Shared helpers (hashing, sleep, etc.) |

**Run in Docker (with Postgres + Redis):** from repo root, `docker compose up --build`, then open `http://localhost:3000/health`.

Local dev (without Docker): set `DATABASE_URL` and `REDIS_URL` to reachable instances, then `npm install` and `npm run dev` from this directory (after `npx prisma generate`).

### Idempotency (Phase 7)

- Middleware: `createIdempotencyMiddleware({ required?, routeKey? })` in [src/idempotency/idempotencyMiddleware.js](src/idempotency/idempotencyMiddleware.js).
- Demo: `POST /api/demo/idempotent-echo` with header `Idempotency-Key: <uuid>` and JSON body — repeat the request to see **replay** (same `nonce` as first success).
- Mismatch body with same key → `422 IDEMPOTENCY_FINGERPRINT_MISMATCH`. Concurrent duplicate → `409 IDEMPOTENCY_IN_FLIGHT` until the first completes.

### Distributed locks (Phase 6)

- Implementation: [src/locks/lockService.js](src/locks/lockService.js), Lua: [src/locks/unlock.lua](src/locks/unlock.lua).
- API: `acquireLock(redis, { resourceKey, ttlSeconds, maxAttempts?, maxWaitMs?, baseBackoffMs? })`, `releaseLock(redis, handle)`, `withLock(redis, options, fn)` (throws `409 LOCK_NOT_ACQUIRED` if starved).
- Verify Redis wiring: `npm run verify:lock` (needs `REDIS_URL`, default `redis://127.0.0.1:6379`).

### HTTP stack (Phase 5)

- Entry: [src/index.js](src/index.js) — listen + graceful shutdown.
- App factory: [src/app.js](src/app.js) — middleware + `registerRoutes()`.
- **Correlation:** [src/middleware/requestId.js](src/middleware/requestId.js) + [src/utils/requestContext.js](src/utils/requestContext.js) (AsyncLocalStorage); logs via [src/utils/logger.js](src/utils/logger.js).
- **Errors:** [src/middleware/errorHandler.js](src/middleware/errorHandler.js) returns `{ error: { code, message, requestId } }`.
- **Routes:** [src/routes/index.js](src/routes/index.js) — `GET /`, `GET /health`, `GET /api/meta`.

### Database (Phase 4)

- Schema: [prisma/schema.prisma](prisma/schema.prisma) — `Order`, `Payment`, `IdempotencyKey`.
- Apply migrations (host): set `DATABASE_URL` (see [../.env.example](../.env.example)), then `npx prisma migrate dev` or `npx prisma migrate deploy`.
- Seed demo rows: `npx prisma db seed` (skips if orders already exist).

API routes expand in **Phase 5+** per [../PROJECT_ROADMAP.md](../PROJECT_ROADMAP.md). Design intent is in [../ARCHITECTURE.md](../ARCHITECTURE.md).
