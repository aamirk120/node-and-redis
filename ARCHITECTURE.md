# Architecture — Distributed Payments Lab

This document explains **what** we are building, **how** components interact, and **why** the boundaries exist. It is written for someone comfortable with a single-node web app who wants a **mentor-level** mental model for distributed behavior.

---

## 1. Problem Statement (Why This Architecture Exists)

A payment-like flow has three painful realities:

1. **Concurrency**: two requests can arrive “at the same time.”
2. **Ambiguity**: a client may not know whether the server processed a request (timeouts, disconnects).
3. **Partial failure**: the server can crash **after** charging money but **before** replying—so the client retries.

A naive CRUD app often “works” until these realities appear. This lab makes them **visible** and then shows **correct primitives**.

---

## 2. Goals and Non-Goals

### Goals

- Demonstrate **Redis distributed locks** with **atomic acquire** and **safe release** (token + Lua).
- Demonstrate **idempotency keys** persisted in PostgreSQL with **response replay**.
- Provide toggles for **unsafe vs safe** paths to compare outcomes.
- Containerize services for a **microservice-style** local dev experience (still a monolith backend for simplicity).

### Non-Goals

- PCI compliance, card networks, real money.
- Perfect “exactly-once” delivery across all side effects in the universe (generally impossible); we aim for **safe business invariants** and **operator clarity**.

---

## 3. Logical System Architecture

```mermaid
flowchart TB
  subgraph Presentation["Presentation Tier"]
    FE["React + Vite SPA"]
  end

  subgraph Application["Application Tier (single deployable in v1)"]
    EX["Express HTTP Server"]
    R["Routes / Controllers"]
    SVC["Services: Orders, Payments, Simulations"]
    MID["Middleware: requestId, logging, errors, idempotency"]
    RED["Redis modules: lock client, Lua scripts"]
    PRISMA["Prisma Client"]
  end

  subgraph Persistence["Persistence Tier"]
    PG[("PostgreSQL\norders, payments, idempotency_keys")]
    RDS[("Redis\nlocks + optional ephemeral state")]
  end

  FE -->|REST JSON| EX
  EX --> MID --> R --> SVC
  SVC --> PRISMA --> PG
  SVC --> RED --> RDS
```

**Why a “monolith” backend for a microservice-style demo?**  
You still get **separate processes** in Docker (frontend, backend, postgres, redis)—which is what many teams mean by “microservice dev environment”—without the operational overhead of multiple deployables on day one. The **service layer** inside Express mirrors how you would split boundaries later.

---

## 4. Docker Architecture (Planned)

```mermaid
flowchart LR
  subgraph compose["docker-compose network"]
    F[frontend container\nnginx or dev server]
    B[backend container\nnode]
    P[(postgres container)]
    R[(redis container)]
  end

  Dev[Developer laptop browser] --> F
  F -->|API proxy or direct URL| B
  B --> P
  B --> R
```

### Planned services

| Service | Image / build | Responsibility |
|---------|----------------|------------------|
| `frontend` | Dockerfile (multi-stage) | Serve SPA; dev hot reload optional |
| `backend` | Dockerfile | Express API, Prisma migrations at startup policy TBD |
| `postgres` | official `postgres` | System of record |
| `redis` | official `redis` | Locks, ephemeral coordination |

### Persistence (planned)

- **Named volumes** for Postgres data so restarts do not erase lessons.
- Redis can be ephemeral; locks must still be safe with TTL.

### Health checks (planned)

- Postgres: `pg_isready`
- Redis: `redis-cli ping`
- Backend: `/health` returning dependency status (DB + Redis reachable)

### Configuration (planned)

- `.env` files *ignored* from git; `.env.example` committed with **non-secret** placeholders.
- Twelve-factor style config: **environment variables** are the source of truth inside containers.

---

## 5. Data Model (Conceptual)

We will persist three core entities:

```mermaid
erDiagram
  ORDER ||--o{ PAYMENT : has
  IDEMPOTENCY_KEY ||--o| PAYMENT : dedupes

  ORDER {
    uuid id PK
    string status
    int amount_cents
    datetime created_at
    datetime updated_at
  }

  PAYMENT {
    uuid id PK
    uuid order_id FK
    string status
    string idempotency_key UK "nullable but recommended"
    datetime created_at
  }

  IDEMPOTENCY_KEY {
    string key_hash PK "or composite key+route"
    string fingerprint
    int response_status
    string response_body "JSON text or blob"
    datetime locked_until "optional in-flight lock"
    datetime created_at
    datetime updated_at
  }
```

**Why `idempotency_keys` is its own table**  
Retries must survive **process crashes**. Memory-only deduplication is wrong for payment-ish flows. A durable ledger lets you **replay** the stored response for duplicates.

---

## 6. Request Flow — Happy Path Payment (Idempotent + Locked)

This is the “good citizen” path we will implement after docs:

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (React)
  participant B as Backend (Express)
  participant I as Idempotency Middleware
  participant L as Redis Lock Service
  participant PG as PostgreSQL
  participant R as Redis

  C->>B: POST /pay (Idempotency-Key, body)
  B->>I: compute fingerprint, lookup key
  alt cache hit (completed)
    I-->>C: replay stored response
  else miss or in-flight policy
    I->>L: acquire lock(order:pay)
    L->>R: SET lock NX EX + token
    alt lock not acquired
      L-->>B: 409/423 style conflict
      B-->>C: explain concurrency
    else lock acquired
      B->>PG: begin business txn / write payment
      PG-->>B: commit ok
      I->>PG: persist idempotency record + response
      L->>R: Lua unlock if token matches
      B-->>C: 200 + payment result
    end
  end
```

**Design decision:** middleware ordering matters. We will document the final order in code comments; typically **requestId** first, then **idempotency**, then route handler—but **idempotency persistence** must happen **after** you know the real outcome.

---

## 7. API Surface (Teaching-Oriented)

We will expose explicit endpoints (names may vary slightly in implementation) so the UI can call “bad” and “good” patterns:

| Intent | Behavior |
|--------|----------|
| Pay **without** lock | Allows overlapping “processing” |
| Pay **with** lock | Serializes payer-critical section |
| Pay **without** idempotency | Retries may duplicate effects |
| Pay **with** idempotency | Retries replay same response |
| Concurrent simulation | Server-side fan-out or client-driven burst |
| Delay simulation | `setTimeout` / sleep in critical path |
| Crash simulation | `process.exit` after side effect (dev only) |

**Why explicit “bad endpoints” exist**  
You cannot appreciate guardrails if you never see the cliff. We keep unsafe paths **separate** and clearly labeled.

---

## 8. Cross-Cutting Concerns

### Request IDs

Every request gets a **request ID** (UUID) attached to logs and error payloads. In distributed systems, **correlation** beats intuition.

### Centralized logging shape (planned)

- timestamp
- level
- requestId
- route
- idempotencyKey (hashed or truncated)
- lockKey + lockTokenPresent boolean
- durationMs

### Error handling (planned)

- Operational errors (409 conflict, 400 validation) vs programmer errors (500).
- Never leak raw DB exceptions to clients in production; this lab may show more detail in `NODE_ENV=development`.

---

## 9. Scaling Story (Honest)

```mermaid
flowchart LR
  LB[Load Balancer] --> B1[Backend instance 1]
  LB --> B2[Backend instance 2]
  B1 --> PG[(Postgres)]
  B2 --> PG
  B1 --> RDS[(Redis)]
  B2 --> RDS
```

**What still works when you scale horizontally**

- **Postgres** remains the system of record (with transactional constraints).
- **Redis locks** coordinate across instances *if* everyone uses the same keyspace and lock protocol.

**What becomes harder**

- **Idempotency** must be centrally durable (Postgres), not local memory.
- **Clock skew** matters for `locked_until` style constructs—prefer DB timestamps for correctness-critical comparisons when needed.
- **Hot keys** (everyone locks `order:123`) serialize throughput—sometimes you **shard** business flows or use finer-grained entities.

---

## 10. Production Considerations (Checklist)

This lab implements a subset; real production adds:

- **Authorization** and strong authentication on payment endpoints.
- **Rate limiting** and abuse controls.
- **Outbox pattern** for reliable async side effects.
- **Reconciliation jobs** to detect drift between systems.
- **Metrics + tracing** (OpenTelemetry) across services.
- **Lock observability**: lock wait time, hold time, deadlock-ish patterns (not true deadlocks in Redis, but “never acquired” storms).

---

## 11. How This Document Relates to the Other Docs

- **DISTRIBUTED_LOCKS.md**: deep dive on Redis primitives and unlock correctness.
- **IDEMPOTENCY.md**: retry ambiguity and response replay.
- **RACE_CONDITIONS.md**: concrete timelines of bugs.
- **PROJECT_ROADMAP.md**: phased delivery and test scenarios.

When code lands, **each file’s header comment** will point back to the relevant section here to reinforce “why this exists.”
