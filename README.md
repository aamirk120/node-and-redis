# Distributed Payments Lab

A **production-style teaching project**: a mini payment-processing system that demonstrates **distributed locks (Redis)**, **idempotency keys**, **race conditions**, **retry safety**, **concurrent request handling**, and **Dockerized microservice-style development**.

This repository is intentionally structured like a **learning lab** and a **credible demo** you could extend toward real patterns—without pretending to be a full PCI-compliant payment processor.

---

## Who This Is For

- Engineers who understand **HTTP + databases** but want **intuition** for distributed failure modes.
- Teams onboarding to **Redis**, **idempotency**, and **safe retries**.
- Anyone who has been burned by “it works on my machine” until **concurrency** and **timeouts** appear.

---

## What You Will Learn (Concrete Outcomes)

After working through the docs and running the demo, you should be able to:

1. **Explain** why `SET key value NX EX ttl` is the modern atomic alternative to `SETNX` + `EXPIRE`.
2. **Implement** a Redis lock with an **ownership token** and a **Lua compare-and-del** unlock.
3. **Contrast** **locks** (mutual exclusion) vs **idempotency** (exactly-once *effect* across retries).
4. **Reproduce** duplicate charges / inconsistent inventory **without** locks or idempotency—and **eliminate** those classes of bugs **with** the right primitives.
5. **Reason** about **timeouts**, **crashes**, and **partial failures** using request IDs, logs, and persisted idempotency records.

---

## Documentation Map (Start Here)

Read in this order:

| Document | Purpose |
|----------|---------|
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, containers, data flow, API surface, scaling mental model |
| [DISTRIBUTED_LOCKS.md](DISTRIBUTED_LOCKS.md) | Redis locking done correctly: NX + EX, tokens, Lua unlock, TTL hazards |
| [IDEMPOTENCY.md](IDEMPOTENCY.md) | Stripe-style idempotency: headers, fingerprints, replay, persistence |
| [RACE_CONDITIONS.md](RACE_CONDITIONS.md) | Race examples, retries without idempotency, TOCTOU, inventory drift |
| [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md) | Phased implementation plan, milestones, testing & failure scenarios |

---

## Planned Tech Stack

| Layer | Technology | Role |
|-------|------------|------|
| Backend | Node.js + Express | HTTP API, orchestration, demos |
| ORM | Prisma | Schema, migrations, type-safe DB access |
| Database | PostgreSQL | Orders, payments, idempotency ledger |
| Cache / locks | Redis + **ioredis** | Distributed locks, optional caching |
| Frontend | React + Vite | Dashboard, concurrent/retry/failure controls |
| Styling | Tailwind or simple CSS | Readable UI for teaching |
| Runtime | Docker + Docker Compose | Four services: frontend, backend, postgres, redis |

---

## The Mini Domain: Orders and Payments

Users will be able to:

- **Create orders** (a unit of work with a price and status).
- **Pay for orders** through endpoints that can be toggled between “unsafe” and “safe” modes.
- **Fire concurrent payment requests** to observe contention.
- **Retry** failed or ambiguous requests—and see why idempotency matters.
- **Simulate** delayed responses, flaky networks, and server-side failures.

The goal is not “payments in production” but **faithful distributed systems mechanics** with realistic timing and persistence.

---

## Teaching Axes: With vs Without

The demo exposes two independent dimensions:

1. **Mutual exclusion (locks)**  
   - *Without*: overlapping work can double-charge or corrupt inventory-style counters.  
   - *With*: Redis lock serializes *critical sections* around shared mutable state.

2. **Retry semantics (idempotency)**  
   - *Without*: retries can create **new side effects** (duplicate rows, duplicate charges).  
   - *With*: the same idempotency key yields the **same outcome** and **same response**.

**Critical insight:** locks solve **concurrent** writers; idempotency solves **duplicate** attempts (often from retries). You frequently need **both** in real systems, for different reasons.

---

## High-Level Architecture (Preview)

```mermaid
flowchart LR
  subgraph Client["Browser (React + Vite)"]
    UI[Dashboard + Demo Controls]
  end

  subgraph Edge["Backend (Express)"]
    API[HTTP API]
    MW[Middleware: logging, errors, idempotency]
    PAY[Payment Service]
    LOCK[Redis Lock Service]
  end

  subgraph Data["Data Stores"]
    PG[(PostgreSQL)]
    RD[(Redis)]
  end

  UI -->|JSON / SSE or polling| API
  API --> MW --> PAY
  PAY --> PG
  PAY --> LOCK --> RD
```

The full diagrams, sequence charts, and failure narratives live in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Repository Layout (Target)

```text
nodeAndRedis/
  README.md                 ← you are here
  ARCHITECTURE.md           ← Phase 1 teaching corpus (root-level for easy discovery)
  DISTRIBUTED_LOCKS.md
  IDEMPOTENCY.md
  RACE_CONDITIONS.md
  PROJECT_ROADMAP.md
  docs/                     ← optional: extra diagrams, ADRs, exports
  backend/                  ← Phase 2 skeleton → Express + Prisma + Redis (Phase 3+)
  frontend/                 ← Phase 2 skeleton → React + Vite (Phase 9)
  docker-compose.yml        ← Phase 3: postgres, redis, backend, frontend
```

Phase 1 (this step) delivers **documentation only** so you can understand *why* each line of code will exist before it appears.

---

## Docker (Phase 3)

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine + Compose v2) on your PATH.

From the repo root:

```bash
docker compose up --build
```

- **Frontend:** [http://localhost:5173](http://localhost:5173) (Vite dev server)
- **Backend:** [http://localhost:3000/health](http://localhost:3000/health) (JSON status for Postgres + Redis)

Optional: copy [`.env.example`](.env.example) to `.env` and adjust ports or URLs. Compose uses safe defaults when `.env` is missing.

### Database (Phase 4)

- SQL migrations live under [backend/prisma/migrations](backend/prisma/migrations). The backend container runs `prisma migrate deploy` on startup.
- From `backend/` on the host (Postgres up, `DATABASE_URL` pointing at it, e.g. `localhost`): `npx prisma migrate dev` to create/adjust migrations in development, and `npx prisma db seed` for sample rows.

---

## How to Use This Repo as a Student

1. Read **ARCHITECTURE** for the end-to-end story.  
2. Read **DISTRIBUTED_LOCKS** until the lock lifecycle feels obvious.  
3. Read **IDEMPOTENCY** until you can explain a timeout retry scenario out loud.  
4. Read **RACE_CONDITIONS** and sketch your own broken timeline on a whiteboard.  
5. Follow **PROJECT_ROADMAP** when the implementation lands—run scenarios, break things on purpose, read logs.

---

## Safety and Ethics

This project simulates payments for **education**. Do not ship demo endpoints as real money movement. Real systems add PCI scope, settlement, reconciliation, fraud, dispute handling, and regulatory controls—this lab focuses on **distributed correctness** primitives.

---

## License

Specify a license when the project matures (e.g. MIT). Until then, treat as educational source.

---

## Next Step

Open [ARCHITECTURE.md](ARCHITECTURE.md) and continue through the documentation set. Implementation (Docker, backend, Redis locks, idempotency middleware, frontend) follows in later phases per [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md).
