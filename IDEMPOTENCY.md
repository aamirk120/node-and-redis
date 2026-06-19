# Idempotency Keys — Stripe-Style Semantics for Mortals

This document explains **idempotent HTTP requests** the way large APIs (notably Stripe) popularized them: a client-provided key that makes **retries safe** by turning duplicates into **replays**.

Locks and idempotency overlap in beginners’ minds; we disentangle them with diagrams, tables, and failure stories.

---

## 1. Why Retries Happen in Distributed Systems

Networks and processes fail in **ambiguous** ways:

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server

  C->>S: POST /pay (charge $10)
  Note over S: charge succeeds
  S--xC: response lost (timeout)
  Note over C: client unsure:\ndid it succeed?
  C->>S: POST /pay retry (charge $10 again)
```

If the server cannot distinguish the retry from a **new intentional** charge, you get **double spend** (business invariant broken).

**Key realization:** at-least-once delivery is the default everywhere (TCP retries, proxies, mobile networks, message queues). Your API must define **what “once” means**.

---

## 2. What an Idempotency Key Is

An **idempotency key** is a unique identifier supplied by the client (usually a UUID) that means:

> “All requests carrying this key are **the same logical operation** from my perspective.”

Typical header:

```http
Idempotency-Key: 7b2f3b2a-8c21-4f0a-9d11-3c2e1f0a9b87
```

The server stores a row keyed by:

- **tenant/user** (if multi-tenant) + idempotency key (Stripe ties to account)
- or simply key + route fingerprint in a teaching app

---

## 3. Stripe-Style Flow (Conceptual)

```mermaid
flowchart TD
  A[Incoming request with Idempotency-Key] --> B{Record exists\nfor key + route?}
  B -->|Yes + completed| R[Return stored HTTP status + body]
  B -->|Yes + in-flight| P[Policy: 409 or wait\nimplementation choice]
  B -->|No| L[Create in-flight record\noptional request hash]
  L --> X[Execute handler]
  X --> S[Persist response + mark completed]
  S --> O[Return response]
```

**Why store the response**  
Idempotency is not only “do not charge twice”—it is “return the **same outcome representation**,” so clients can reconcile state deterministically.

---

## 4. Request Fingerprinting / Hashing

If a client reuses an idempotency key but **changes the payload** (different amount), what should happen?

Common strict behavior:

- Reject with **422** / **400**: key already used with a different body fingerprint.

Implementation sketch:

- `fingerprint = hash(method + path + canonical_json(body))`
- Persist fingerprint with the idempotency record.

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  participant DB as Postgres

  C->>S: POST /pay Key=K body={amount:10}
  S->>DB: upsert idempotency (K, fp=A)
  Note over S: succeeds, store response R1
  C->>S: POST /pay Key=K body={amount:20}
  S->>DB: lookup K sees fp mismatch
  S-->>C: 409/422 conflict
```

**Why this matters:** without fingerprinting, a malicious or buggy client could “lock in” a key and later send different payloads.

---

## 5. Lock vs Idempotency — Comparison Table

| Dimension | Distributed lock (Redis) | Idempotency key (durable store) |
|-----------|--------------------------|-----------------------------------|
| Primary goal | **mutual exclusion** | **duplicate suppression + replay** |
| Solves | overlapping concurrent work | ambiguous retries / duplicates |
| Typical scope | short critical section | entire logical HTTP operation |
| Storage | Redis (ephemeral OK for lock lease) | Postgres (durable strongly preferred) |
| Failure axis | TTL expiry, unsafe unlock | crash before persist, in-flight races |

**Mentor line:**  
Lock answers: “**Who** may execute right now?”  
Idempotency answers: “**Have we already executed this logical request?**”

---

## 6. Idempotency + Concurrency (Same Key, Two Tabs)

Two parallel requests with the **same** idempotency key:

```mermaid
sequenceDiagram
  participant T1 as Tab 1
  participant T2 as Tab 2
  participant S as Server
  participant DB as Postgres

  par race
    T1->>S: POST Key=K
    T2->>S: POST Key=K
  end
  S->>DB: transactional claim\nfirst writer wins
  alt first completes claim
    Note over S: only one executes charge
    S-->>T1: 200
    S-->>T2: replay or 409\n(policy)
  end
```

**Design decision:** choose one:

- **Single-flight**: second waits (harder; needs streaming or polling).
- **Fail second fast**: simpler; client retries naturally.

For teaching, we often pick **first wins + replay** for duplicates after completion, and a **clear conflict** while in-flight.

---

## 7. Crash Recovery Scenarios

### Scenario A: crash after side effect, before persisting idempotency completion

This is dangerous. Mitigations in real systems:

- **Transactional outbox**: write business row + idempotency row in **same DB transaction** where possible.
- Two-phase patterns: mark “processing” first, then finalize.

For Postgres + Express, we will emphasize:

> Put the **money movement** and the **idempotency completion** under a **single transaction** when feasible.

### Scenario B: client never retries

Server did work; client gave up—**still not a duplicate bug**, but support workflows exist in real life.

---

## 8. Network Timeout Semantics (Client Guidance)

Teach clients to:

1. Generate idempotency key **once per user intent** (button click), not per HTTP attempt.
2. On timeout, **retry with same key** and same body.
3. Expect either:
   - same success response, or
   - a **typed error** explaining conflict.

```mermaid
flowchart LR
  U[User clicks Pay] --> K[Create Idempotency-Key K]
  K --> A1[Attempt 1]
  A1 -->|timeout| A2[Attempt 2 same K]
  A2 -->|server recognizes K| R[Replay or continue in-flight policy]
```

---

## 9. Why Locks Alone Cannot Replace Idempotency

Locks expire. Clients retry unpredictably. Processes die mid-handler.

If you only lock:

- You reduce concurrent overlap **during the lease window**.
- You do not inherently deduplicate **two separate HTTP calls** spaced apart (after TTL) that represent the **same user intent**.

Idempotency keys are **durable intent records**.

---

## 10. Database Table: `idempotency_keys` (Teaching Fields)

We will implement something equivalent to:

| Column | Purpose |
|--------|---------|
| `id` | surrogate key (optional) |
| `key` | client idempotency key string |
| `route` / `scope` | disambiguate endpoints |
| `fingerprint` | hash of canonical request |
| `status` | `IN_FLIGHT`, `COMPLETED`, `FAILED` (teaching clarity) |
| `response_status` | replay HTTP code |
| `response_body` | JSON string to replay |
| `created_at`, `updated_at` | audit |

**Indexes**

- unique (`key`, `route`, maybe `client_id`) depending on app tenancy model.

---

## 11. Failure Modes Checklist (Idempotency-Specific)

| Failure | Symptom | Mitigation idea |
|---------|---------|-----------------|
| fingerprint mismatch | wrong money intent | reject |
| in-flight duplicate | double execution risk | DB unique partial index / transactional claim |
| replay stale error | client confused | include stable error codes |
| huge response bodies | DB bloat | cap size / store reference ids |

---

## 12. How This Connects to the Payment Lab

The React UI will:

- generate and display an idempotency key per “payment intent”
- allow retries with the **same** key
- show server logs proving replay vs fresh execution

The Express middleware will:

- short-circuit duplicates
- persist enough to survive restarts

---

## 13. One-Sentence Summary

**Idempotency keys convert “maybe duplicated requests” into a deterministic state machine backed by durable storage—while locks only coordinate simultaneous workers.**

For Redis locking details, see [DISTRIBUTED_LOCKS.md](DISTRIBUTED_LOCKS.md). For race timelines, see [RACE_CONDITIONS.md](RACE_CONDITIONS.md).
