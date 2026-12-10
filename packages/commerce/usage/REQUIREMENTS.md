# Usage requirements

The requirement set of `@offscreen/usage`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). It states what must hold, not how the current code does it. Cross-package obligations (authority order, the consumer duties of Story Play, Models, Agents and Entitlements, historical liability and activation gates) live in the [spending contract](../../../docs/system/platform/spending-and-entitlements.md) and are linked, not restated. The source map, realization and known gaps live in the [package README](README.md).

**Standing.** Requirements-first consolidation candidate, prepared 2026-12-09 from `main` `19de59dea` for coordinator review. Statements restate accepted intent: USG-D01 E1 (owner-ratified 2026-12-04), the account-shared allowance decision (owner, 2026-12-07), USG-D01-02 recovery, the ADM-D01 A local administration, the dual execution-mode lanes, the target concurrency, failure-isolation and qualification requirements the owner ratified on 2026-12-09 ([record](../../../work/backlog/usage/BASELINE-APPROVAL.md#target-requirements-2026-12-09)), and the incident, retention, maintenance and allowance decisions the owner ratified on 2026-12-10 ([record](../../../work/backlog/usage/BASELINE-APPROVAL.md#e2-target-policy-decisions-2026-12-10)). Statements marked `(not built)` are required but not yet realized; the current E1 restrictions in [bounds](#bounds) stay binding until a successor is implemented, independently qualified and authorized. The [USG-D01 E2 candidate](../../../work/backlog/usage/E2-CANDIDATE.md) is unratified: its projections, incident classifications, tables and concurrency mechanisms are not selected here. Statements marked **Needs clarification** are unresolved; the behavior they describe stays until its owner settles it. Values labelled **policy** are selected choices that serve a requirement and change only through their owner with evidence.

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

**Concurrent funded execution.**

- Independent tasks of the same or different users execute concurrently, up to a bounded number, without weakening any monetary rule, authorization, effect custody, dispatch identity or provider constraint. `(not built)`: today one possibly sent attempt per lane and one open operation per live lane ([bounds](#bounds)).
- An attributable financial incident restricts the narrowest scope that is demonstrably safe: the attempt, operation or payer it belongs to. Isolation is operation-local by default and escalates to the payer or the supplier lane only when evidence requires it. Unrelated operations stay available wherever their financial safety can be established. Systemic or insufficiently attributable uncertainty suspends the affected supplier lane. No count or money threshold of unknown outcomes triggers a wider restriction (owner decision 2026-12-10). `(not built)`: today every hold suspends the lane.
- Protected maintenance of derived accounting may suspend fresh funded work for the affected scope only, for a variable duration: for platform accounting, the scope's transport; for account accounting, that account on that transport. Settlement, release, closure and authenticated recovery always stay available during it. Outstanding unknown exposure is accounted for and need not resolve first. Maintenance completes only by an exact activation after relevant monetary mutations subside; a mutation during it requires an explicit rebuild. There is no automatic endless retry, forced settlement, liability expiry or guaranteed completion time (owner decisions 2026-12-10). `(not built)`

**Composition with a domain transaction.**

- A domain owner composes its own writes into a financial transaction only through Usage's composition entry. Usage opens the transaction, takes the finance lock before any finance read or write, bounds the lock wait, and runs the composed body with a handle that is valid only inside that transaction. The body is store work only.
- A failure after the composed body has returned is classified commit-unknown ([invariants](#invariants)).

**Reservation and dispatch.**

- Each physical send reserves a conservative bound inside the operation's envelope. The bound comes from the composer's quote (trusted final wire, approved immutable price and the route's native unit and fee maxima; see the [quote obligation](../../../docs/system/platform/spending-and-entitlements.md#window-accounting-and-admission)). A reservation above the unreserved amount, beyond the dispatch maximum, after the deadline, after closure or under drifted authority or policy is refused.
- Only a fresh, acknowledged transition of a reserved attempt to dispatch-committed produces a dispatch permit. The permit is private, expiring, cannot be serialized, and is bound to the exact operation, attempt, execution, route, price, wire, credential and billing namespace, and deadline. The transport consumes it synchronously with the exact wire bytes immediately before the send.
- A duplicate request, readback, restart or lost acknowledgement never produces a second permit for the same attempt. Revocation committed before authorization refuses it; an authorization committed first allows only its one already-authorized send.
- A reserved attempt can be released only by a conditional transition from `reserved` (or by closure), returning its bound to the envelope. Once an attempt is dispatch-committed it is never released this way.

**Settlement.**

- An observation of an attempt is stored immutably with its source (transport guard, runtime or operator) and its evidence. Only authenticated evidence from a trusted source settles an attempt or changes its custody. A final known charge books the exact supplier amount once, matched by durable supplier correlation (issuer, billing namespace, provider effect ID). A late compatible observation settles even after closure, revocation or restart. While the operation is open, the unused part of a settled bound returns to the envelope.
- An attempt settles at zero only on affirmative evidence. Ordinarily this is a known non-charge carrying the supplier effect ID. After dispatch commitment, a zero settlement without that ID requires qualified affirmative non-execution evidence and fencing of the original sender. A timeout, missing record, expired receipt or not-found response is never sufficient.
- Unknown effect identity, monetary amount or finality leaves the attempt uncertain and retains its original conservative exposure. A charge above the bound (overrun) is booked in full and raises a hold.
- Missing native-unit measurement (metering) coverage may coexist with a conclusively settled exact monetary charge and an unresolved metering incident. Financial settlement, measurement completeness, incident acknowledgement and publication clearance are distinct facts; none implies another.
- Evidence that conflicts with recorded facts keeps the original charge and claims and adds a hold. Correcting a supplier invoice needs a separately approved adjustment; Usage has no refund.

**Closure.**

- Closing an operation stops new reservations and returns the unused envelope and unsent reservations. Uncertain and committed exposure stays held. Settlement and closure never read current policy, so an old liability always settles and closes.

**Incidents and recovery.**

- Every hold names its reason: `not_final`, `missing_effect_id`, `malformed_evidence`, `missing_metering`, `overrun`, `route_anomaly`, `effect_conflict`, `amount_conflict`, `state_mismatch` or `reported_conflict`.
- A protected operator command can reconcile a held attempt with qualified supplier evidence, acknowledge one resolved incident, or resume a lane. Each command carries a stable command ID, a canonical digest, the expected revision and exact resolution evidence. Replaying the same command returns its historical result; a different command under the same ID is a conflict.
- Acknowledgement is incident-specific: other unresolved incidents do not block acknowledging a resolved one. A `state_mismatch` on a released attempt that carries no charge and no effect ID can be acknowledged on its stored custody evidence.
- Recovery inspection is bounded and fails closed: when the evidence it can read is incomplete (for example, more sibling observations than the scan limit), it refuses rather than inferring safety.
- Protected recovery exists wherever conclusive evidence permits a resolution. Uncertainty that is not conclusively resolved stays held. Today each hold is acknowledged only on evidence for its own reason: finality holds once settled, `missing_metering` once settled with verified metering, `overrun` once booked, `effect_conflict`, `route_anomaly` and `reported_conflict` once settled with compatible custody, and `state_mismatch` once settled or released without effect, with compatible custody. `(not built)`: `amount_conflict` always refuses acknowledgement pending invoice correction, and incompatible-custody cases have no recovery through the current commands.
- Under the binding E1 policy, until a successor meeting the failure-isolation requirement is approved: a lane with any unresolved exposure or unacknowledged incident stays held. After the last acknowledgement it stays held until an explicit, separately authorized resume with reconciled allowance and caps, which publishes a lane revision greater than every hold revision. A later hold fences the lane again. Replaying a historical command returns its historical result and grants no fresh authority.

**Publication clearance.**

- Usage tells the composer whether an operation is financially clear for publishing a result: the operation is closed, no attempt is reserved, committed or uncertain, no incident is unresolved, and nothing is pending. A `settled` disposition alone is never clearance.

**Inspection and expense read.**

- A read-only inspection returns one operation's disposition, attempts and totals by operation ID or task identity, scoped to the reader.
- A read-only expense projection returns one operation's dispatch rows (paged), exact booked USD, micro-USD totals, final-observation token coverage and the admitted sponsored-lifetime limit. It runs inside the caller's repeatable-read transaction, takes no finance lock and writes nothing. A scope that does not exactly match the stored operation, or an account the reader does not own, yields `unavailable`; a cursor beyond the admitted dispatch bound yields `invalid-after`.

**Account administration (local Offscreen Control).**

- Reading one user's account usage returns a consistent snapshot of allowance, usage and headroom for one lane: the live lane when one exists, otherwise the sole scripted lane. It names that lane and its transport. With no single lane to administer it returns the account without any policy or money figure, never zeros. When the account has no `sponsored-lifetime` rule, the read reports exact lifetime usage computed from the raw expense facts; that figure is read-only, is never an admission authority, and never stands in for the usage of a rule that exists (existing selected behavior, retained). It returns `unavailable` rather than partial totals.
- Setting an account allowance publishes an absolute `sponsored-lifetime` limit as a new policy revision through the ordinary policy publication, against an expected revision, under a replay-safe command ID. It leaves every other rule unchanged, and does not enable a payer, resume a lane, change a platform limit, resolve a hold or touch recorded expense. It publishes to exactly the lane whose policy the operator read; that lane is fixed through publication, replay and receipt recovery, and a different or ambiguous administered lane refuses rather than redirects (owner decision 2026-12-09). Receipts written before lane binding still replay with their original digests and cannot be extended to a new change.
- An allowance change when the account already has a `sponsored-lifetime` rule publishes the new limit immediately, with no rebuild, maintenance or asynchronous step. When the rule is absent and the account has no operation on that lane's transport, proven under the finance lock, the rule, its empty accounting and the receipt are created in one commit. When the rule is absent and the account has attributable history, the change is refused definitely as `allowance_preparation_required`, writing no policy revision, receipt, maintenance session or accounting. A protected financial operator prepares such an account by adding the unfiltered `sponsored-lifetime` rule at a zero limit through protected maintenance, preserving every other rule and all settled and held expenditure; the desired limit is then a new command against the current revision. There is no pending result, background completion or stored asynchronous request (owner decision 2026-12-10). `(not built)`
- Both operations check the caller's grants at database time.

**Allowances.** Three kinds of limit are distinct and never stand in for one another:

- **Sponsored allowance (current):** the account's `sponsored-lifetime` rule, a nonrenewing amount the operator sets. Exhausting it never resets with time.
  - **Shape.** Sponsored gameplay admits only when the account's current policy holds exactly one rule with key `sponsored-lifetime`, a `lifetime` window and no selector at all.
  - **Refusals.** A missing rule refuses with `sponsored_rule_missing`; more than one refuses with `sponsored_rule_ambiguous`. A same-key rule with another window, or with any selector (an empty one included), is not the allowance.
  - **Headroom.** The shape check grants no spending. A valid allowance of zero admits the shape, and the ordinary rule headroom still refuses any expense.
  - **Reads and administration.** Historical expense inspection and the local administration read and change only a rule of this exact shape.
- **Platform safety ceilings:** the platform's lifetime and local-day rules protecting the supplier lane, independent of any account allowance.
- **Renewable customer usage (future):** a customer-facing allowance that renews. Its renewal periods, subscription terms and concrete allowance policies are not selected.

Pausing on exhausted usage and continuing automatically when allowance becomes available is owner-accepted future product behavior ([continuation design](../../../work/backlog/usage-exhaustion-continuation/PROPOSAL.md), deferred for construction). Usage supplies the admission answers it needs; the pause and resumption belong to their execution owners.

**Lanes, policy and operator administration.**

- A lane is one supplier billing namespace (issuer and billing namespace) with a transport: `scripted` (disabled or synthetic-only) or `live` (disabled or live-enabled). An operation's transport is its lane's.
- The schema permits more than one lane of a transport, but that configuration is not supported: creating a second lane of an existing transport is refused, and administration refuses an ambiguous configuration rather than choosing a lane. A rule belongs to the lane whose policy defines it and counts the expense of every lane of that lane's transport, exactly (existing selected behavior, retained). Activating an additional supplier lane is not selected.
- Protected operator commands create and configure lanes, create and enable or disable payer accounts (created disabled), publish policy, reconcile attempts, acknowledge incidents and resume lanes, with the same command ID, digest and expected-revision rules as recovery.
- Policy revisions are immutable and keyed by lane, scope kind, scope key and revision. A new revision keeps each stable rule's identity and meaning, and may lower or raise limits or add rules; it never resets, reuses a key or silently retires a rule. Admission requires an unfiltered nonrenewing lifetime rule for the platform and for the account, plus a platform local-day rule, and names exactly the platform and account revisions it was checked against.
- A live operation additionally requires a live-enabled lane, an approved route and a matching live price digest.

## Invariants

**Money.**

- All amounts are exact. Supplier USD is kept as its exact decimal; budget projections use integer micro-USD, rounding each attempt's charge up individually, never the aggregate. No floating-point money and no overflow clipping.
- Per operation: A is the sum of each settled attempt's actual charge rounded up individually to micro-USD; P is the sum of the bounds of reserved, committed and uncertain attempts; U = max(0, cap − A − P) while the operation is open, otherwise zero; H = U + P. While open, A + H equals the cap unless an overrun exceeded it, and the overrun is booked in full.
- Each applicable rule counts its matching settled charges in the window of their original authorization time, plus every matching H regardless of period. Opening adds the cap once; reservation and authorization consume hold already counted and never count the operation's hold twice. A window rollover never releases uncertain exposure. Fixed windows are half-open: local days follow the Europe/Vilnius calendar with its daylight-saving changes, anchored durations their anchor. Rolling windows cover (now − duration, now].
- An account rule stops counting an operation's settled charges when the operation closes as a resolved failure without publication; platform rules keep counting them. Exposure whose outcome is not yet known stays counted by both (owner decision 2026-12-10). `(not built)`
- Unknown expense, effect or finality is never treated as zero. Absent, not-found or expired is not zero.
- A lowered limit or drifted policy refuses new admission and reservation, never settlement or closure.

**Concurrency and identity.**

- Concurrent admissions, reservations and publications cannot together allocate more than any rule allows, however they interleave.
- No retry, replay, recovery, restart or Temporal re-execution creates a new task envelope, replenishes an allowance, mints another permit or books a charge twice. A fresh attempt the player explicitly consents to after a conclusively resolved failure is a new task with its own consent, quote and envelope.
- A transaction whose commit is not acknowledged is classified commit-unknown and resolved by an exact durable readback on the authoritative primary. It is never replayed blindly, never resends and never mints; only a confirmed abort permits replaying the transaction.
- One supplier effect ID is claimed by at most one attempt. Logical attempt identity is not physical dispatch identity.
- No provider or network call runs inside a financial transaction.

**Custody and history.**

- Authoritative financial facts are retained with no automatic expiry. Growth beyond the qualified capacity is monitored and never by itself denies settlement, release, closure or recovery (owner decision 2026-12-10).
- Exact charges, holds and liabilities survive cancellation, failure, logout, revocation, expiry, story erasure and policy changes. Settlement may proceed after the actor loses access, without granting resource reads, task ownership, retry or publication.
- Financial evidence holds only attributable financial facts: correlation identities, the amount, finality and named measurements. It never holds raw prompts, provider payloads or credentials, and it is bounded in size.
- Policy revisions, observations and operator actions are append-only; neither the runtime nor an operator can rewrite or delete them.
- Acknowledgement and resume never enable an account, resend, deliver a result, debit money or reset a limit.

**Scope and separation.**

- Usage belongs to the account and is shared across all its stories and other eligible activities. A story identifies and authorizes the resource and attributes expense; it is never a budget.
- **Historical compatibility, eligible for retirement.** Story-scope policy and live mission-permission spending are retired, not capabilities. While stored records depend on them: a story policy that still holds rules refuses new funding for its story; an operation admitted with a story scope or a mission permission gains no new reservation or dispatch; inspection, settlement, closure and unsent release stay available. They may be retired only by a change that preserves admission digests, replay semantics, attribution and custody of any outstanding liability; settlement alone does not show that their persisted fields are removable. History is never deleted or rewritten.
- Platform protection is independent of account allowance; both apply to every admission.
- Scripted (synthetic) and live lanes never read, consume or replace each other's policy or allowance, and a lane without policy refuses new expenditure instead of falling back to another lane's. No administrative read mixes them.
- Ordinary application roles have no access to Usage tables; the creating migration revokes it. Narrow per-column grants exist only for local development (the composed gameplay runtime and the administration login). No production role is provisioned.

## Bounds

| Bound                                                             | Kind  | Value                    | Standing                                                                                                                                                                      |
| ----------------------------------------------------------------- | ----- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Possibly sent attempts (dispatch-committed or uncertain) per lane | Limit | 1                        | Policy (E1)                                                                                                                                                                   |
| Open operations per live lane                                     | Limit | 1                        | Policy: the first-playable single-active-operation restriction (C01, OD-W6-10), kept at funded activation unless a relaxation is separately approved and proven               |
| Physical dispatches per operation                                 | Limit | admission value, 1–1,000 | Policy                                                                                                                                                                        |
| Rules per scope / per admission                                   | Limit | 20 / 100                 | Policy. An ordinary two-scope admission checks at most 40; that does not narrow the persisted admission vector or historical compatibility (planner clarification 2026-12-10) |
| Wait for the finance lock                                         | Limit | 1 s, then refuse         | Policy                                                                                                                                                                        |
| Administration transaction                                        | Limit | 5 s, then `unavailable`  | Policy                                                                                                                                                                        |
| Identity text                                                     | Limit | 1–256 UTF-8 bytes        | Persisted contract                                                                                                                                                            |
| Integer money amounts and revisions                               | Limit | 0 to 2⁶³ − 1             | Persisted contract (signed PostgreSQL bigint); exact supplier USD is stored as unconstrained numeric and never clipped                                                        |
| Financial evidence                                                | Limit | 16 KiB canonical UTF-8   | Policy (fundamental safeguard: evidence must be bounded)                                                                                                                      |
| Evidence measurements / amount lexeme                             | Limit | 20 / 64 UTF-8 bytes      | Policy                                                                                                                                                                        |
| Recovery sibling-observation scan                                 | Limit | 1,000, then refuse       | Policy (fundamental safeguard: bounded, fail-closed inspection)                                                                                                               |
| Currency                                                          | Limit | USD only                 | Selected (E1)                                                                                                                                                                 |

The first two rows are the current E1 restrictions: one unresolved attempt stops every payer on its lane until it is settled. They stay binding until a successor meeting [concurrent funded execution](#required-behavior) is implemented, independently qualified and authorized.

**Initial production qualification envelope (objectives, owner-ratified 2026-12-09).** A successor is qualified against all of these together. They are measured conditions and targets, not application limits or permission for live provider concurrency.

| Condition or objective                                     | Value         |
| ---------------------------------------------------------- | ------------- |
| Historical operations present                              | 1,000,000     |
| Operations of one account (stress case, owner 2026-12-10)  | 100,000       |
| Concurrently active operations (simulated)                 | 100           |
| Sustained financial transactions                           | 20 per second |
| Ordinary financial gate latency, including lock contention | p95 ≤ 100 ms  |

Selected local-development configuration, not requirements: the live lane's platform has a 1 USD lifetime and 1 USD daily limit and each live account starts with a zero `sponsored-lifetime` allowance raised in Offscreen Control; the scripted lane's platform has 1,000 synthetic units lifetime and daily, each scripted account 20 units.

## Not required

- Customer payment, subscriptions, invoices and service credits belong to [Billing](../billing/README.md); catalogue and tariffs to [Pricing](../pricing/README.md).
- Capability permission belongs to [Entitlements](../entitlements/CONTRACT.md); resource authorization to the domain ([resource authorization](../../../docs/system/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)).
- Logical execution and retry policy belong to Agents and Story Play; wire construction, transport and metering normalization to [Models](../../../docs/system/platform/inference.md).
- Publishing a result, story state and durable scheduling belong to Story Play. Usage only answers clearance.
- Pausing on exhausted usage and continuing automatically is intended product behavior owned by the [deferred continuation design](../../../work/backlog/usage-exhaustion-continuation/PROPOSAL.md), not a queue inside Usage.
- Per-story budgets.
- Refunds or arbitrary balance edits.
- Production role provisioning and funded production activation are not selected (spending contract, [historical liability and paid activation](../../../docs/system/platform/spending-and-entitlements.md#historical-liability-and-paid-activation)).
- Importing, replaying or deleting retired-implementation records.
- The mechanism for concurrency, failure isolation and headroom projection. It belongs to the successor target design; the E2 candidate's proposals are not selected.
- Renewal periods and commercial terms for customer usage.
