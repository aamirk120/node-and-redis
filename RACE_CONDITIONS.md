# Race Conditions, Concurrency, and Retry Safety

This document is the **storytelling layer**: concrete timelines of bugs you will *see in the demo*, then the primitives that remove those timelines.

It pairs with:

- [DISTRIBUTED_LOCKS.md](DISTRIBUTED_LOCKS.md)
- [IDEMPOTENCY.md](IDEMPOTENCY.md)

---

## 1. What We Mean by “Race Condition”

A **race condition** is a defect where correctness depends on **timing/luck**: reordering steps changes observable behavior.

In distributed payment-ish flows, races usually show up as:

- **duplicate effects** (two charges)
- **inconsistent inventory** (quantity goes negative or “lost updates”)
- **status corruption** (order marked `PAID` twice with different payment rows)

---

## 2. Classic Pattern: Check-Then-Act (TOCTOU)

Time-of-check to time-of-use (TOCTOU) is the bread-and-butter teaching race.

### Broken mental model

```text
read balance
if balance >= price:
  charge
```

### Concurrent interleaving (two threads)

```mermaid
sequenceDiagram
  participant A as Request A ($60)
  participant B as Request B ($60)
  participant DB as Balance=100

  A->>DB: read balance (100)
  B->>DB: read balance (100)
  A->>DB: write balance 40 (ok)
  B->>DB: write balance 40 (ok)
  Note over DB: should have been -20 if serial\nor second should fail
```

**Why it hurts:** each check passed independently.

**Fix classes**

- **Database transaction** with correct isolation / row locks.
- **Single writer** serialization (Redis lock) around the check+act block.
- **Constraints** (`CHECK`, conditional update) to make invalid states impossible.

---

## 3. Payment Demo: Race Without a Distributed Lock

Assume two concurrent `/pay` calls for the same order:

```mermaid
sequenceDiagram
  participant C1 as Client 1
  participant C2 as Client 2
  participant S as Server
  participant PG as Postgres

  par concurrent pay
    C1->>S: POST /pay unsafe order=42
    C2->>S: POST /pay unsafe order=42
  end
  S->>PG: insert payment P1 (processing)
  S->>PG: insert payment P2 (processing)
  Note over PG: both may succeed\nif code only checks status loosely
```

**Symptoms you might observe**

- two `SUCCEEDED` payments for one order
- duplicated ledger entries
- “impossible” audit trails

**Why locks help here:** they serialize the **critical section** that transitions order + payment states.

---

## 4. Inventory Inconsistency (Teaching Stand-In)

Even if you do not model SKUs, you can model **inventory units** or **attempt counters** to visualize **lost updates**:

```text
inventory = 1
two buyers concurrently purchase
both succeed
```

```mermaid
flowchart LR
  I0[inventory=1] --> A[read 1]
  I0 --> B[read 1]
  A --> A2[write 0]
  B --> B2[write 0]
  A2 --> BUG[Two sales confirmed?\nDepends on app logic]
```

If your code uses **read-modify-write** without atomicity, you get drift.

**Fix:** SQL `UPDATE inventory SET qty = qty - 1 WHERE id=? AND qty > 0` returning rowcount, etc.

---

## 5. Retry Race: Double Charge Without Idempotency

This race is not “two tabs”; it is **time-separated duplicates**:

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server

  C->>S: POST /pay (no idempotency)
  Note over S: succeeds
  S--xC: timeout (response lost)
  C->>S: POST /pay retry (no idempotency)
  Note over S: succeeds again
```

**Symptom:** two successful payments for one user intent.

**Fix:** idempotency key + durable record + replay.

---

## 6. Retry Safety: What “Safe” Means

Retry safety is not “never fail twice.” It is:

> Retries do not create **new unintended business effects** beyond what the first successful attempt would create.

Practically:

- **Same idempotency key** + same body → **same replayed response** after completion.
- While in-flight, behavior is explicit (wait, conflict, etc.).

---

## 7. Concurrent Request Handling (Client Burst)

The UI will fire N parallel requests. Teach students to watch:

- HTTP status distribution (200 vs 409)
- number of rows inserted in Postgres
- Redis lock acquisition failures vs successes

```mermaid
flowchart TB
  BURST[N parallel POSTs] --> SRV[Server]
  SRV -->|no lock| CHAOS[interleaved handler codepaths]
  SRV -->|with lock| SERIAL[serialized critical section\nhigher latency, fewer duplicates]
  SRV -->|with idempotency| DEDUP[duplicates collapse\nafter first completion]
```

---

## 8. Failure Scenarios Matrix (Teaching)

| Scenario | Without lock | With lock | Without idempotency | With idempotency |
|----------|-------------|-----------|---------------------|------------------|
| Two concurrent pays | duplicate risk | mitigated (lease caveats) | may still duplicate if lock absent | mitigated after first completion |
| Timeout retry spaced apart | duplicate risk | may still duplicate after TTL | duplicate risk | mitigated |
| Server slow | more overlap | more lock contention | more retries | more replays |

**No silver bullet column:** correctness is compositional.

---

## 9. Artificial Delays and Why We Use Them

We will add intentional sleeps to widen race windows **on purpose**:

- makes bugs reproducible in dev
- shows why “works in unit tests” is insufficient

**Production parallel:** slow I/O, GC pauses, contended DB, cold caches.

---

## 10. “Server Crash Simulation” (Pedagogical Danger Button)

A credible teaching crash is:

1. perform debit side effect
2. **exit process** before replying

Then the client retries.

**Expected lesson:**

- without idempotency → duplicate side effects possible
- with idempotency + durable state machine → retry converges

We will gate this feature behind **dev flags** and loud warnings.

---

## 11. Observability: How You *See* the Race

Students should rely on:

- structured logs with **requestId**
- DB queries listing payments per order
- optional Redis lock key visualization (TTL remaining)

**Mentor tip:** if you cannot observe it, you cannot claim you fixed it.

---

## 12. Summary

- **Races** come from **unserialized shared mutable state** + **ambiguous retries**.
- **Locks** reduce concurrent overlap.
- **Idempotency** deduplicates logical retries.
- **DB constraints** make illegal states unrepresentable.

Next: implementation phases in [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md).
