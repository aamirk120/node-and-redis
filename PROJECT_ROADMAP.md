# Project Roadmap — Phased Delivery and Verification

This roadmap matches the **intended generation order** for the repository: documentation first, then infrastructure, then application layers, then demos and test instructions.

Phase 1 is **complete** when the markdown teaching corpus is done (you are reading its output).

---

## Phase 1 — Documentation (Current)

**Deliverables**

- [x] `README.md` (entry + doc map)
- [x] `ARCHITECTURE.md`
- [x] `DISTRIBUTED_LOCKS.md`
- [x] `IDEMPOTENCY.md`
- [x] `RACE_CONDITIONS.md`
- [x] `PROJECT_ROADMAP.md` (this file)

**Exit criteria**

- A new engineer can explain: `SET NX EX`, token unlock, idempotency replay, and a TOCTOU race **without reading code**.

---

## Phase 2 — Repository Skeleton

**Deliverables**

- [x] `backend/` — `README.md`, `src/{routes,controllers,services,middleware,redis,locks,idempotency,db,utils}/`, `prisma/`
- [x] `frontend/` — `README.md`, `src/`, `public/`
- [x] `docs/` — reserved (see root teaching `.md` files)

**Exit criteria**

- Folders exist with placeholder `README` snippets optional (avoid noise unless helpful).

---

## Phase 3 — Docker + Compose

**Deliverables**

- [x] `docker-compose.yml` with services: `frontend`, `backend`, `postgres`, `redis`
- [x] `backend/Dockerfile`, `frontend/Dockerfile`
- [x] Named volumes (`postgres_data`, `redis_data`), service `healthcheck`s, `.env.example`
- [x] Minimal backend `GET /health` (Prisma `SELECT 1` + Redis `PING`) and minimal Vite frontend so images build

**Exit criteria**

- `docker compose up --build` boots all dependencies; `GET /health` on the backend returns **200** with `{ "status": "ok", "checks": { "postgres": "ok", "redis": "ok" } }` when Postgres and Redis are healthy.

---

## Phase 4 — Database + Prisma

**Deliverables**

- [x] Prisma models: `Order`, `Payment`, `IdempotencyKey` (+ enums for statuses)
- [x] Initial migration `20260511120000_phase4_init` (indexes, FKs, unique `(route, idempotency_key)`)
- [x] Optional seed: `prisma/seed.js` (`npm run prisma:seed` / `npx prisma db seed`)
- [x] Docker backend runs `prisma migrate deploy` before `node src/index.js`

**Exit criteria**

- With Postgres reachable: `npx prisma migrate dev` (or `migrate deploy` in Docker) applies migrations; schema matches `ARCHITECTURE.md` §5.

---

## Phase 5 — Backend Core (Express)

**Deliverables**

- [x] Bootstrap: `src/index.js` + `src/app.js` (`createApp()` factory)
- [x] Middleware: `requestId` (ALS correlation), structured `httpLogger`, `notFound`, `errorHandler`
- [x] Routes / controllers / services split (health + `/api/meta` stub)
- [x] ESM (`"type": "module"`), async/await throughout

**Exit criteria**

- predictable error JSON: `{ error: { code, message, requestId } }`; stdout logs include `requestId` when inside a request.

---

## Phase 6 — Redis Lock Service (Correctness First)

**Deliverables**

- [x] Acquire via `SET key token NX EX ttl` (`acquireLock` in `src/locks/lockService.js`)
- [x] UUID ownership token per successful acquire
- [x] Lua unlock script [src/locks/unlock.lua](backend/src/locks/unlock.lua) (compare + `DEL`)
- [x] Explicit retry policy: `maxAttempts`, `maxWaitMs`, exponential backoff + jitter
- [x] Structured logs: `lock_acquired`, `lock_released`, `lock_release_noop`, acquire exhaustion
- [x] Manual verifier: `npm run verify:lock` → [scripts/verify-lock.mjs](backend/scripts/verify-lock.mjs)

**Exit criteria**

- `npm run verify:lock` with Redis up proves wrong-token unlock is a no-op and correct token releases; TTL liveness is documented in DISTRIBUTED_LOCKS.md (shorten `ttlSeconds` in a scratch test if you want to watch expiry).

---

## Phase 7 — Idempotency Middleware

**Deliverables**

- [x] `Idempotency-Key` header parsing (`createIdempotencyMiddleware`)
- [x] Fingerprint = SHA-256 of method + path + stable JSON body ([fingerprint.js](backend/src/idempotency/fingerprint.js))
- [x] DB persistence + replay ([idempotencyMiddleware.js](backend/src/idempotency/idempotencyMiddleware.js), [persist.js](backend/src/idempotency/persist.js))
- [x] In-flight policy: `409 IDEMPOTENCY_IN_FLIGHT` for same key + fingerprint while row is `IN_FLIGHT`
- [x] Error-path persistence from [errorHandler.js](backend/src/middleware/errorHandler.js)
- [x] Demo route `POST /api/demo/idempotent-echo`

**Exit criteria**

- Same `Idempotency-Key` + body → same JSON replay after completion; fingerprint mismatch → `422`.

---

## Phase 8 — Payment Service + Demo Modes

**Deliverables**

- pay endpoints:
  - without lock / with lock
  - without idempotency / with idempotency
- artificial delay knobs (`?delayMs=` or env)
- crash simulation guarded by env flag

**Exit criteria**

- matrix of modes matches teaching claims in README.

---

## Phase 9 — Frontend (React + Vite)

**Deliverables**

- Order dashboard + create order
- pay / concurrent / retry controls
- simulate network failure (client abort / drop)
- live logs panel (polling or SSE—choose one; document tradeoff)
- lock visualization (key name + acquired flag + ttl remaining if available)

**Exit criteria**

- a student can reproduce duplicate charge **without** guards in one click, and show prevention **with** guards.

---

## Phase 10 — Demo Scripts + Testing Instructions

**Deliverables**

- `scripts/` curl examples OR a tiny node script using `fetch`
- manual test checklist
- optional integration tests (supertest) for idempotency replay

**Exit criteria**

- a TA can grade the lab using only the checklist.

---

## Phase 11 — Failure Simulation Scenarios (Acceptance)

Run these scenarios and capture expected observations:

| # | Scenario | Expected “bad” world | Expected “good” world |
|---|----------|----------------------|------------------------|
| 1 | Concurrent unsafe pay | >1 payment / inconsistent | reduced duplicates / explicit conflicts |
| 2 | Timeout retry without idempotency | duplicates | replay / no duplicate charge |
| 3 | Slow handler + short lock TTL | potential double lease (explain) | tune TTL + shorten critical section |
| 4 | Crash after commit before idempotency completion | risk window | minimized via transactional design |

---

## Dependency Graph (What Blocks What)

```mermaid
flowchart TD
  P1[Phase 1 Docs] --> P2[Skeleton]
  P2 --> P3[Docker]
  P3 --> P4[Prisma/Postgres]
  P4 --> P5[Express core]
  P5 --> P6[Redis locks]
  P5 --> P7[Idempotency]
  P6 --> P8[Payment modes]
  P7 --> P8
  P8 --> P9[Frontend]
  P9 --> P10[Scripts/Tests]
  P10 --> P11[Acceptance scenarios]
```

---

## Stretch Goals (Optional)

- OpenTelemetry traces across services
- rate limiting + basic auth for demo endpoints
- separate `payments` microservice behind gateway (same compose network)

---

## Maintainer Note

When implementation lands, update this roadmap checkboxes from `[ ]` to `[x]` and link PRs/commits in a short changelog section at the bottom.
