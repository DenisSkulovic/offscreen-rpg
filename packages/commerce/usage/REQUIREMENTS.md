# Usage requirements

The requirement set of `@offscreen/usage`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). It states what must hold, not how the current code does it. Cross-package obligations (authority order, the consumer duties of Story Play, Models, Agents and Entitlements, historical liability and activation gates) live in the [spending contract](../../../docs/technical/platform/spending-and-entitlements.md) and are linked, not restated. The source map, realization and known gaps live in the [package README](README.md).

**Standing.** Requirements-first consolidation candidate, prepared 2026-12-09 from `main` `19de59dea` for coordinator review. Statements restate accepted intent: USG-D01 E1 (owner-ratified 2026-12-04), the account-shared allowance decision (owner, 2026-12-07), USG-D01-02 recovery, the ADM-D01 A local administration and the dual execution-mode lanes. The [USG-D01 E2 candidate](../../../work/designs/open/usage/E2-CANDIDATE.md) is unratified and is not adopted here. Statements marked **Needs clarification** are unresolved; the behavior they describe stays until its owner settles it. Values labelled **policy** are selected choices that serve a requirement and change only through their owner with evidence.

## Purpose

Usage is the sole authority over provider expense. It decides whether a task may spend, holds the task's whole monetary exposure before any provider call, authorizes each physical provider send, records the exact supplier charge, and keeps every unknown or disputed expense held until it is conclusively resolved. Consumers: Story Play (the one trusted composer of funded execution and publication), the local Offscreen Control (account allowance), operator recovery tooling and the schema registry.

## Required behavior

**Admission: one financial operation per task.**

- A trusted composer opens one financial operation for a stable application task identity (task namespace and task ID). The admission names the server-admitted actor and beneficiary, the payer account, the lane, purpose, capability, approved route and version, provider and model, price digest, task cap, maximum number of physical dispatches, deadline, native execution identity, an optional story, and the exact current platform and account policy revisions.
- Opening holds the entire task cap against every applicable platform and account rule at once, before any physical send. If any rule lacks headroom, any required fact is missing, stale or ambiguous, or the admission is malformed, opening is refused with a typed reason and writes nothing.
- Opening the same task again with the identical admission returns the existing operation. The same task with a different admission is a conflict. Neither creates a second envelope. A duplicate of a stable task is observation-only: only the operation's current owner, or separately authorized cancellation or recovery, may close or change it.
- A composer that admits more than one envelope in one transaction gets a combined answer: each rule counts the caps of every proposal it matches, so envelopes that fit individually cannot together exceed shared headroom.
- The payer is the actor's single enabled payer account. None, several or a disabled one refuses. No prompt, tool result or client field selects the payer, the lane or the amount.
- Usage returns the current validated monetary policy so a composer can build an admission under the same lock.
- An operation is bound at most once to one durable execution (namespace, workflow and run). Reservation, dispatch, observation and release from any other execution are refused.

**Reservation and dispatch.**

- Each physical send reserves a conservative bound inside the operation's envelope. The bound comes from the composer's quote (trusted final wire, approved immutable price and the route's native unit and fee maxima; see the [quote obligation](../../../docs/technical/platform/spending-and-entitlements.md#window-accounting-and-admission)). A reservation above the unreserved amount, beyond the dispatch maximum, after the deadline, after closure or under drifted authority or policy is refused.
- Only a fresh, acknowledged transition of a reserved attempt to dispatch-committed produces a dispatch permit. The permit is private, expiring, cannot be serialized, and is bound to the exact operation, attempt, execution, route, price, wire and deadline. The transport consumes it synchronously with the exact wire bytes immediately before the send.
- A duplicate request, readback, restart or lost acknowledgement never produces a second permit for the same attempt. Revocation committed before authorization refuses it; an authorization committed first allows only its one already-authorized send.
- A reserved attempt that was never sent can be released, returning its bound to the envelope.

**Settlement.**

- An observation of an attempt is stored immutably with its source (transport guard, runtime or operator) and its evidence. A final known charge books the exact supplier amount once, matched by durable supplier correlation (issuer, billing namespace, provider effect ID). A late compatible observation settles even after closure, revocation or restart. While the operation is open, the unused part of a settled bound returns to the envelope.
- An attempt settles at zero only on affirmative evidence: a known non-charge or a verified pre-send abort with the original sender fenced.
- Missing, partial or unavailable finality, metering or effect identity leaves the attempt uncertain and keeps its full bound held. Missing metering can coexist with a settled charge and a blocking incident. A charge above the bound (overrun) is booked in full and raises a hold.
- Evidence that conflicts with recorded facts keeps the original charge and claims and adds a hold. Correcting a supplier invoice needs a separately approved adjustment; Usage has no refund.

**Closure.**

- Closing an operation stops new reservations and returns the unused envelope and unsent reservations. Uncertain and committed exposure stays held. Settlement and closure never read current policy, so an old liability always settles and closes.

**Incidents and recovery.**

- Every hold names its reason: `not_final`, `missing_effect_id`, `malformed_evidence`, `missing_metering`, `overrun`, `route_anomaly`, `effect_conflict`, `amount_conflict`, `state_mismatch` or `reported_conflict`.
- A protected operator command can reconcile a held attempt with qualified supplier evidence, acknowledge one resolved incident, or resume a lane. Each command carries a stable command ID, a canonical digest, the expected revision and exact resolution evidence. Replaying the same command returns its historical result; a different command under the same ID is a conflict.
- Acknowledgement is incident-specific: other unresolved incidents do not block acknowledging a resolved one. A `state_mismatch` on a released attempt that carries no charge and no effect ID can be acknowledged on its stored custody evidence.
- A lane with any unresolved exposure or unacknowledged incident stays held. After the last acknowledgement it stays held until an explicit, separately authorized resume that publishes a lane revision greater than every hold revision. A later hold fences the lane again.

> **Needs clarification.** `reported_conflict` and `amount_conflict` holds have no correction operation, so they cannot be acknowledged and keep their lane held (USG-R01-H02, C01). Whether the required recovery is a protected correction command, an operator-only lane retirement, or the current permanent hold is an owner decision. See question Q4 in the README.

**Publication clearance.**

- Usage tells the composer whether an operation is financially clear for publishing a result: the operation is closed, no attempt is reserved, committed or uncertain, no incident is unresolved, and nothing is pending. A `settled` disposition alone is never clearance.

**Inspection and expense read.**

- A read-only inspection returns one operation's disposition, attempts and totals by operation ID or task identity, scoped to the reader.
- A read-only expense projection returns one operation's dispatch rows (paged), exact booked USD, micro-USD totals, final-observation token coverage and the admitted sponsored-lifetime limit. It runs inside the caller's repeatable-read transaction, takes no finance lock and writes nothing. A scope that does not exactly match the stored operation, or an account the reader does not own, yields `unavailable`; a cursor beyond the admitted dispatch bound yields `invalid-after`.

**Account administration (local Offscreen Control).**

- Reading one user's account usage returns a consistent snapshot of allowance, usage and headroom for one lane: the live lane when one exists, otherwise the sole scripted lane. It returns `unavailable` rather than partial totals.
- Setting an account allowance publishes an absolute `sponsored-lifetime` limit as a new policy revision through the ordinary policy publication, against an expected revision, under a replay-safe command ID. It leaves every other rule unchanged, and does not enable a payer, resume a lane, change a platform limit, resolve a hold or touch recorded expense.
- Both operations check the caller's grants at database time.

**Lanes, policy and operator administration.**

- A lane is one supplier billing namespace (issuer and billing namespace) with a transport: `scripted` (disabled or synthetic-only) or `live` (disabled or live-enabled). An operation's transport is its lane's.
- Protected operator commands create and configure lanes, create and enable or disable payer accounts (created disabled), publish policy, reconcile attempts, acknowledge incidents and resume lanes, with the same command ID, digest and expected-revision rules as recovery.
- Policy revisions are immutable and keyed by lane, scope kind, scope key and revision. A new revision keeps each stable rule's identity and meaning, and may lower or raise limits or add rules; it never resets, reuses a key or silently retires a rule. Admission requires an unfiltered nonrenewing lifetime rule for the platform and for the account, plus a platform local-day rule, and names exactly the platform and account revisions it was checked against.
- A live operation additionally requires a live-enabled lane, an approved route and a matching live price digest.

## Invariants

**Money.**

- All amounts are exact. Supplier USD is kept as its exact decimal; budget projections use integer micro-USD, rounding each attempt's charge up individually, never the aggregate. No floating-point money and no overflow clipping.
- Per operation, with A the booked actual charges, P the bounds of reserved, committed and uncertain attempts, and U the unreserved remainder (zero once closed): while open, A + U + P equals the cap unless an overrun exceeded it, and the overrun is booked in full.
- Each rule counts every matching settled charge in the window of its original authorization time, plus every matching held amount regardless of period, exactly once. A window rollover never releases uncertain exposure. Fixed windows are half-open: local days follow the Europe/Vilnius calendar with its daylight-saving changes, anchored durations their anchor. Rolling windows cover (now − duration, now].
- Unknown expense, effect or finality is never treated as zero. Absent, not-found or expired is not zero.
- A lowered limit or drifted policy refuses new admission and reservation, never settlement or closure.

**Concurrency and identity.**

- Concurrent admissions, reservations and publications cannot together allocate more than any rule allows; every finance read and write that decides headroom is serialized.
- No retry, replay, recovery, restart or Temporal re-execution creates a new task envelope, replenishes an allowance, mints another permit or books a charge twice. A fresh attempt the player explicitly consents to after a conclusively resolved failure is a new task with its own consent, quote and envelope.
- A transaction whose commit is not acknowledged is classified commit-unknown and resolved by reading the durable record. It is never replayed blindly and never mints; only a confirmed abort permits replaying the transaction.
- One supplier effect ID is claimed by at most one attempt. Logical attempt identity is not physical dispatch identity.
- No provider or network call runs while finance locks are held.

**Custody and history.**

- Exact charges, holds and liabilities survive cancellation, failure, logout, revocation, expiry, story erasure and policy changes. Settlement may proceed after the actor loses access, without granting resource reads, task ownership, retry or publication.
- Policy revisions, observations and operator actions are append-only; neither the runtime nor an operator can rewrite or delete them.
- Acknowledgement and resume never enable an account, resend, deliver a result, debit money or reset a limit.

**Scope and separation.**

- Usage belongs to the account and is shared across all its stories and other eligible activities. A story identifies and authorizes the resource and attributes expense; it is never a budget. A story policy stored under the earlier contract refuses new funding for its story while it still holds rules, and an operation admitted with a story scope gains no new reservation or dispatch, while inspection, settlement, closure and unsent release stay available.
- Platform protection is independent of account allowance; both apply to every admission.
- Scripted (synthetic) and live lanes never read, consume or replace each other's policy or allowance, and a lane without policy refuses new expenditure instead of falling back to another lane's. No administrative read mixes them.
- Ordinary application roles have no access to Usage tables; the creating migration revokes it. Narrow per-column grants exist only for local development (the composed gameplay runtime and the administration login). No production role is provisioned.

## Bounds

| Bound                                                             | Kind  | Value                    | Standing                                                                                                                                                        |
| ----------------------------------------------------------------- | ----- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Possibly sent attempts (dispatch-committed or uncertain) per lane | Limit | 1                        | Policy (E1)                                                                                                                                                     |
| Open operations per live lane                                     | Limit | 1                        | Policy: the first-playable single-active-operation restriction (C01, OD-W6-10), kept at funded activation unless a relaxation is separately approved and proven |
| Physical dispatches per operation                                 | Limit | admission value, 1–1,000 | Policy                                                                                                                                                          |
| Rules per scope / per admission                                   | Limit | 20 / 100                 | Policy                                                                                                                                                          |
| Wait for the finance lock                                         | Limit | 1 s, then refuse         | Policy                                                                                                                                                          |
| Administration transaction                                        | Limit | 5 s, then `unavailable`  | Policy                                                                                                                                                          |
| Identity text                                                     | Limit | 1–256 UTF-8 bytes        | Persisted contract                                                                                                                                              |
| Currency                                                          | Limit | USD only                 | Selected (E1)                                                                                                                                                   |

The first two rows mean one unresolved attempt stops every payer on its lane until it is settled.

Selected local-development configuration, not requirements: the live lane's platform has a 1 USD lifetime and 1 USD daily limit and each live account starts with a zero `sponsored-lifetime` allowance raised in Offscreen Control; the scripted lane's platform has 1,000 synthetic units lifetime and daily, each scripted account 20 units.

> **Needs clarification.** No latency, throughput, concurrent-payer, history-size or retention objective is selected. Admission and administration reads currently grow with total platform history (README known gaps). The required production workload, and whether per-lane single flight is the required concurrency model or an interim restriction, are owner questions Q1 and Q3 in the README.

## Not required

- Customer payment, subscriptions, invoices and service credits belong to [Billing](../billing/README.md); catalogue and tariffs to [Pricing](../pricing/README.md).
- Capability permission belongs to [Entitlements](../entitlements/CONTRACT.md); resource authorization to the domain ([resource authorization](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)).
- Logical execution and retry policy belong to Agents and Story Play; wire construction, transport and metering normalization to [Models](../../../docs/technical/platform/inference.md).
- Publishing a result, story state and durable scheduling belong to Story Play. Usage only answers clearance.
- Pausing on exhausted usage and continuing automatically is intended product behavior owned by the [deferred continuation design](../../../work/designs/backlog/usage-exhaustion-continuation/README.md), not a queue inside Usage.
- Per-story budgets.
- Refunds or arbitrary balance edits.
- Production role provisioning, funded production activation and concurrent funded execution across payers are not selected (spending contract, [historical liability and paid activation](../../../docs/technical/platform/spending-and-entitlements.md#historical-liability-and-paid-activation)).
- Importing, replaying or deleting retired-implementation records.
