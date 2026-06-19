# Distributed Locks with Redis — Deep Dive

This document teaches **correct Redis locking** for engineers who have heard of `SETNX` but have not internalized **atomicity**, **ownership**, and **safe unlock**.

We will implement locks in code later; here we establish the **mental model** and **failure physics**.

---

## 1. What a Distributed Lock Is (and Is Not)

### What it is

A **distributed lock** is an agreement between processes:

> “Only one holder may execute this **critical section** at a time, **as long as** everyone cooperates and uses the same key and protocol.”

It provides **mutual exclusion** across nodes for **coarse coordination**.

### What it is not

- **Not** a database transaction across multiple tables by itself.
- **Not** an automatic guarantee of correctness for all business rules.
- **Not** a replacement for **unique constraints** or **idempotency**.

**Mentor line:** A lock reduces **concurrent interleaving**. Idempotency reduces **duplicate attempts**. Many payment-ish bugs need both lenses.

---

## 2. Why `SET key value NX EX ttl` (Modern Pattern)

Redis provides an **atomic** operation:

```text
SET lock_key <token> NX EX <seconds>
```

Meaning:

- **NX**: set **only if** the key does not exist (compare-and-set semantics for “free lock”).
- **EX**: set expiry in seconds (**TTL**), so a crashed holder cannot brick the resource forever.

### Why this beats `SETNX` + `EXPIRE` (two round trips)

The old pattern:

1. `SETNX lock 1` → success, you think you own the lock  
2. client crashes **before** `EXPIRE`  
3. lock key exists **with no TTL** → **permanent deadlock** for that lock name

Even without crashes, two separate commands are **not atomic** with respect to each other in your application’s story of “lock acquired.” Another window: you `SETNX` successfully, then stall; your lock has no TTL until `EXPIRE` runs.

**Teaching punchline:** correctness-sensitive acquisition must encode **claim + TTL** in **one atomic server-side operation**.

---

## 3. Lock Lifecycle (Mermaid)

```mermaid
stateDiagram-v2
  [*] --> Free: key missing
  Free --> Held: SET NX EX succeeds\n(holder = token)
  Held --> Free: Lua unlock\n(token match)
  Held --> Expired: TTL elapses\n(Redis deletes key)
  Expired --> Free: implicit
  Held --> Stolen: unsafe unlock\nor wrong semantics
  Stolen --> [*]: BUG class
```

**“Stolen”** is not an official Redis state—it represents **application-level bugs** (unlocking someone else’s lock).

---

## 4. Ownership Tokens (Why Random UUIDs)

If the lock value is a constant like `"1"`, then:

- Process A acquires lock.
- Process A finishes work and is slow to release.
- TTL expires; Process B acquires lock.
- Process A finally runs `DEL lock` → **deletes B’s lock**.

That is catastrophic mutual exclusion: two holders believe exclusivity.

### Correct approach

- On acquire, set value to a **cryptographically random token** (UUID v4 is typical in apps).
- On release, only delete if value **equals** your token.

Redis **single-key** compare-and-del can be done with a **Lua script** (atomic):

```lua
-- Pseudocode shape (final script in code repo)
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
```

**Why Lua?**  
You need **GET + conditional DEL** without another client interleaving between them.

---

## 5. TTL: Mandatory, but Not a Complete Story

### Why TTL matters

If a worker dies mid-flight, you must **automatically** recover liveness. TTL is your **safety valve**.

### Why TTL is also hazardous

If TTL is too short:

- Worker A still working… TTL expires.
- Worker B acquires lock.
- Now **two** processes run the critical section (A still thinks it is valid; B acquired legitimately).

This is not Redis being wrong—it is the **fundamental tradeoff** of lease-based locks:

> A lock is a **lease on time**, not a proof of global truth.

**Mitigations (conceptual)**

- Set TTL to **p99 processing time + margin** (still heuristic).
- Add **fencing tokens** for writes to external systems (advanced; not all labs need it).
- Prefer **short critical sections** and **heartbeat renew** if you must hold longer (adds complexity).

---

## 6. Sequence: Safe Acquire and Release

```mermaid
sequenceDiagram
  participant W as Worker
  participant R as Redis

  W->>R: SET lock:order:42 <token> NX EX 10
  alt NX success
    R-->>W: OK
    Note over W: critical section\n(process payment)
    W->>R: EVAL unlock.lua lock:order:42 <token>
    alt token matches
      R-->>W: deleted (1)
    else token mismatch
      R-->>W: not deleted (0)
    end
  else NX fail
    R-->>W: nil / false
    Note over W: backoff / conflict response
  end
```

---

## 7. Retry Strategy for Lock Acquisition (Client Side)

When `SET NX EX` fails, you have choices:

| Strategy | Pros | Cons |
|----------|------|------|
| Fail fast (409) | Simple, clear | pushes contention to UX |
| Sleep + retry (bounded) | smoother under bursts | risk of thundering herd |
| Jittered exponential backoff | spreads load | slower worst case |

**Production note:** also cap max wait; return a **typed error** so clients do not blindly retry forever.

---

## 8. Logging: What to Log for Locks

Log these fields (carefully, PII-aware):

- lock key (e.g., `lock:order:42`)
- whether acquire succeeded
- TTL seconds
- **never** log full payment PAN (not applicable here); tokens may be truncated

**Why logging matters:** lock contention is often the first symptom of **hot keys** or **wrong granularity**.

---

## 9. Common Wrong Patterns (Anti-patterns)

| Pattern | Why it breaks |
|---------|----------------|
| `SETNX` + separate `EXPIRE` | non-atomic; crash window → stuck lock |
| `DEL` without token check | deletes another holder’s lock |
| infinite lock hold | liveness loss; TTL exists for a reason |
| lock as “distributed mutex” across unrelated entities | unnecessary serialization |

---

## 10. Locks Alone Are Insufficient

Locks coordinate **simultaneity**. They do not magically solve:

- **Client retries** after timeouts (duplicate submissions).
- **At-least-once** message delivery duplicates.
- **Database uniqueness** races unless constraints exist.

**Pairing pattern (typical):**

- **Redis lock** for short mutual exclusion around a tricky check-then-act.
- **DB unique constraints** where possible (e.g., one `SUCCEEDED` payment per order—often modeled carefully).
- **Idempotency keys** for safe retries and response replay.

See [IDEMPOTENCY.md](IDEMPOTENCY.md) for the complementary story.

---

## 11. Mental Model Summary

```mermaid
flowchart TB
  Q["Do two workers run the critical section\nat the same real-world time?"]
  Q -->|Yes without coordination| BUG["Race / double effect"]
  Q -->|Use Redis lock lease| ME["Mutual exclusion\n(with TTL caveats)"]
  ME --> Q2["Can the same action be retried\nby the same user?"]
  Q2 -->|Yes| IDEM["Need idempotency\nseparate concern"]
```

---

## 12. Implementation Checklist (For Later Code)

When we implement the lock service, we will verify:

- [ ] Acquire uses **one** `SET ... NX EX ...` with random token.
- [ ] Release uses **Lua compare-and-del** (or equivalent atomic compare).
- [ ] Logs + metrics for acquire fail vs success.
- [ ] Clear API errors for “could not acquire within budget.”
- [ ] Documentation in code comments linking back to **§2** and **§4** here.

This document is the **why**; the service file will be the **how**.
