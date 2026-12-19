# Usage requirements

Component requirements of `@offscreen/usage`, ID prefix `USG`. **Owns:** paying accounts, spending limits, the pre-authorization of provider spending (holding a task's cap, reserving and authorizing each provider call, settling its exact cost, releasing the rest), the expense ledger with its flags, and the reads over them. **Does not own:** what a call will cost (the caller's quote, from the route's price in [Models](../../ai/models/CONTRACT.md)), who may act on a story or an account (the [domain](../../../docs/system/identity-and-access.md#authorization) and [Admin](../../domain/admin/README.md)), payments and invoices ([Billing](../billing/README.md)), or the cross-package spending guarantees, which are [financial integrity](../../../docs/system/financial-integrity.md) and are linked, not restated. The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Usage is the one authority over money spent on external providers. It answers "may this task spend, and how much", holds that answer against every limit before anything is sent, records exactly what each provider call cost, and keeps what is not yet known counted until it is known. It is source-agnostic: a provider call is described by its source (the kind of usage, such as language-model generation), its provider and the provider's priced item, and its measurements are named quantities in the source's own units. Language-model generation through OpenRouter is the first source; image generation or any other paid provider call uses the same contract unchanged. Consumers: Story Play (the composer of funded story work), Admin (the operator's account reads and limits), and the local provisioning and recovery scripts in `infra/development/`.

## Required behavior

**Accounts.** Constrained by [who pays](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-1** `lockPayer(userId)` returns the user's enabled paying account and holds it for the rest of the transaction. If the user has no account it refuses with `payer_missing`; if the account is disabled, with `payer_disabled`.
- **USG-2** `createAccount(userId)` creates the user's paying account, disabled, and returns it; for a user who already has one it returns that account unchanged. `setAccountEnabled(accountId, enabled)` enables or disables an account; a missing account refuses with `account_missing`.

**Modes.** Constrained by [scripted and live spending are separate](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-3** Every limit, operation, attempt and total belongs to exactly one mode, `scripted` or `live`. An operation is checked only against limits of its own mode, and spending in one mode never changes a total or a headroom of the other.

**Limits.**

- **USG-4** `setLimit` sets one limit, identified by mode, scope (the platform, or one account) and window (`lifetime` or `day`), to an absolute amount of micro-USD. The caller names the limit's current version, or none for a limit that does not exist yet; if that differs from the stored version, the call refuses with `version_mismatch` and changes nothing. A change gives the limit the next version and is recorded with the caller's change identity, the previous and new amount, the operator and the reason. Repeating a change identity with the same input returns `existing` with the version it gave and changes nothing; with a different input it returns `conflict`. An account limit for an account that does not exist refuses with `account_missing`. Setting a limit never changes a recorded cost or another limit.
- **USG-5** A `lifetime` window never resets. A `day` window is the calendar day in the platform time zone (`Europe/Vilnius`), and an operation counts in the day it was opened.
- **USG-6** A limit counts the settled cost of the operations in its scope and window plus everything those operations still hold, whichever day they were opened. A held amount stays counted when its day ends.
- **USG-7** An account's limits count the settled cost of an operation unless the operation was closed as failed; once it is, that cost counts against the platform's limits only. What a failed operation still holds stays counted against both until it is settled ([failures are free](../../../docs/product/policies/charges-and-spending.md#invariants)).
- **USG-8** Lowering a limit below what it already counts refuses new operations. It never refuses a reservation, authorization, settlement, release or closure of an operation already open.

**Opening an operation.** Constrained by [admission](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-9** `openOperation` opens one operation for one task, identified by a task key, in one mode, for one paying account, with a cap, a maximum number of attempts, a deadline and an attribution (the acting user, the purpose and an optional story). It holds the whole cap against every limit of its mode that applies to the platform and to the account, at once.
- **USG-10** If the platform has no `lifetime` or no `day` limit in the operation's mode, or the account has no `lifetime` limit in it, opening refuses with `limit_missing`. If the cap does not fit within an applicable limit, it refuses with `account_limit_exceeded` or `platform_limit_exceeded`. A refusal writes nothing.
- **USG-11** Opening a task key that already has an operation returns that operation when every opening input is the same, and `conflict` when any differs. Neither opens a second operation.
- **USG-12** Operations opened one after another in one transaction are each checked against what the earlier ones hold. `checkHeadroom(accountId, mode, amount)` answers whether an operation with that cap would be admitted now, with the refusal `openOperation` would give, and writes nothing.
- **USG-13** If the account is missing or disabled, opening refuses with `payer_missing` or `payer_disabled`.

**Execution binding.** Constrained by [authorization is bound to the exact execution](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-14** `bindExecution(operationId, execution)` binds an open operation to one execution reference, once. Binding it again to the same reference returns `bound`; to another, `conflict`, and the binding is unchanged.
- **USG-15** A reservation, authorization or release that names an execution other than the bound one, or comes before any binding, refuses with `execution_mismatch` and changes nothing. A closure names the bound execution, or none while the operation was never bound; otherwise it refuses the same way.

**Reserving and authorizing a provider call.** Constrained by [dispatch](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-16** `reserveAttempt` reserves an amount for one provider call inside an open operation, identified by an attempt key unique in the operation, and records the call's source, provider and item. The amount is the caller's quote for the call.
- **USG-17** A reservation refuses with `envelope_exceeded` when the amount is more than the operation's unreserved remainder, `attempts_exhausted` at the operation's maximum number of attempts, `operation_expired` after its deadline, `operation_closed` once it is closed, and `payer_disabled` when the account is disabled. A refusal writes nothing.
- **USG-18** Reserving an attempt key again returns the existing attempt when the source, provider, item and amount are the same, and `conflict` when any differs.
- **USG-19** `authorizeAttempt` moves a reserved attempt to authorized and returns `authorized` to the one call that made that change. Every other call for the same attempt returns `not_reserved`, so a repeated request, a retry or a lost acknowledgement never authorizes a second send. The caller sends only after the transaction that returned `authorized` has committed.
- **USG-20** Authorization refuses with `operation_expired` after the deadline, `operation_closed` once the operation is closed and `payer_disabled` when the account is disabled; the attempt stays reserved.
- **USG-21** `releaseAttempt` returns an attempt's amount to its operation and returns `released`. A reserved attempt is released on the caller's request. An authorized attempt is released only when the caller presents `notSent`, the Models outcome's proof that the request was never sent (`possiblySent` false, MOD-36), and Usage holds no sign of a send for it: no settlement report of any kind and no recorded effect identity. A release without `notSent`, or after any such sign, returns `not_reserved` and changes nothing. An attempt released once is no longer reserved or authorized, so a second release returns `not_reserved`, and a later settlement refuses with `not_authorized` (USG-28).

**Live concurrency.** A selected restriction on real-money spending, binding until concurrent live spending is qualified against [USG-49](#bounds) and authorized by the owner; it is not a limit of the ledger.

- **USG-50** In `live` mode at most one operation is open at a time, and at most one attempt is authorized and not yet settled, whichever account it belongs to. Opening a second live operation, or authorizing a second live attempt while one is authorized and unsettled (including one held as `unknown_outcome`), refuses with `live_busy`. `scripted` mode has no such restriction.

**Settling a provider call.** Constrained by [settlement](../../../docs/system/financial-integrity.md#required-behavior) and [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).

- **USG-22** `settleAttempt` with `charged` records the provider's exact cost in USD and the provider's identity for the charge, and returns `settled`. The operation's settled total grows by the cost rounded up to whole micro-USD, and while the operation is open the rest of the attempt's reservation returns to it.
- **USG-23** `settleAttempt` with `not_charged` settles the attempt at zero, and requires the provider's identity for the effect; without it the call refuses with `evidence_required` and the attempt stays held. A timeout, a missing record or a not-found answer is reported as `unknown`, never as `not_charged`.
- **USG-24** `settleAttempt` with `unknown` keeps the attempt's whole reservation held and flags it `unknown_outcome`. An `unknown` report may carry the provider's identity for the effect; the attempt then shows that identity, under the same uniqueness as USG-26, so its charge can be looked up. A later `charged` or `not_charged` settlement resolves the flag.
- **USG-25** A cost above the attempt's reservation is recorded in full and flags the attempt `overrun`.
- **USG-26** One provider's effect identity settles at most one attempt. Settling another attempt with an identity already recorded for that provider leaves that attempt held and flags it `effect_conflict`.
- **USG-27** Settling a settled attempt again with the same result returns `settled` and changes nothing; an `unknown` report changes nothing either. A different `charged` or `not_charged` result keeps the recorded cost, records the conflicting report and flags the attempt `amount_conflict`.
- **USG-28** Only an authorized attempt settles; any other refuses with `not_authorized`. Settlement is accepted after the operation's deadline, after its closure and while the account is disabled.
- **USG-29** A settlement may carry measurements: named whole-number quantities in the source's own units, such as input and output tokens or images. Usage stores and reports them and never derives a cost from them.

**Flags and recovery.** Constrained by [incidents, refusals and recovery](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-30** A flag restricts nothing but its own attempt: the attempt's amount stays counted, and no other attempt, operation, account or mode is refused because of it, except that a held live attempt is still unsettled under [USG-50](#required-behavior).
- **USG-31** `resolveAttempt` lets an operator settle an authorized attempt with `charged` or `not_charged` evidence, under the same rules as `settleAttempt`, and records the operator and the reason.
- **USG-32** `acknowledgeFlag` lets an operator acknowledge an `overrun`, `effect_conflict` or `amount_conflict` flag, recording the operator and the reason, and returns `acknowledged`. Acknowledging never changes a cost or a total. A flag that does not exist refuses with `flag_missing`; an `unknown_outcome` flag is resolved only by settlement.

**Closing and clearance.** Constrained by [a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior).

- **USG-33** `closeOperation(operationId, execution, outcome)` closes an open operation as `delivered` or `failed`, releasing every reserved attempt and the unreserved remainder; authorized attempts stay held. Closing again with the same outcome returns `closed`; with the other, `conflict`.
- **USG-34** `clearance(operationId)` returns `clear` only when the operation is closed, none of its attempts is reserved or authorized, and none of its flags is unacknowledged. Otherwise it returns `blocked` with every reason.

**Step result clearance.** Selected by the [generation-step design](../../../work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/PROPOSAL.md); its consumer is Story Play's [SP-66](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step).

- **USG-56** Inside `financeTransaction`, a trusted composer can read one exact physical attempt by its operation, attempt key and binding: its state, its settlement and whether a flag is open on it. It reports `clear` only when the attempt is settled with no unacknowledged flag. It does not consult current spending eligibility, does not require the operation to be closed and never stands in for `clearance` (USG-34).
- **USG-57** A reservation call that names an expected existing attempt only verifies that attempt against its original facts. If the attempt is missing, differs or is no longer reserved, the call refuses with `reservation_mismatch` and allocates nothing.
- **USG-58** Inside `financeTransaction`, a trusted composer can ask whether an operation is deliverable, whether it is still open or already closed: `clear` only when none of its attempts is reserved or authorized and none of its flags is unacknowledged. Otherwise it returns `blocked` with every reason, without `operation_open`; a missing operation is `absent`, and a closed operation is `closed` whatever its attempts hold, so a composer whose operation was closed learns that before it writes (`clearance`, USG-34, still answers for a closed operation's result). Publication of a step result uses it, because the operation is still open at that point.

**Reads.**

- **USG-35** `readOperation` returns one operation, found by id or by task key, with its attempts, their costs, measurements, flags and who booked each cost (the runtime or the operator), and its totals: the exact settled USD, and settled, reserved for attempts, unreserved and held micro-USD. It writes nothing.
- **USG-36** `readAccountUsage(userId, mode)` returns, as of one moment, the account, each of its limits in that mode with its version and what it counts, settled, held and remaining, the platform's limits in that mode the same way, and the account's settled cost by source. A user without an account gets `account_missing`, never zeros.
- **USG-51** `countOperations(userId, mode)` returns how many of the user's account's operations in that mode were opened in the current day (USG-5), not counting those closed as failed, and when that day ends. A user without an account has none. It writes nothing. Consumer: [Entitlements](../entitlements/CONTRACT.md) for the daily step limit.
- **USG-59** `liveHeld` reports whether the platform-wide live restriction of USG-50 is held now: `held` when a live operation is open or a live attempt is authorized and unsettled (including one held as `unknown_outcome`), otherwise `free`. It writes nothing, takes no lock and runs on the caller's executor, so it can answer a read; the answer is a moment's state, and opening or authorizing still decides. Consumer: Story Play's story view ([SP-91](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step)).

**Public surface.** The entries of the package's export map are the contract consumers import.

- **USG-52** `@offscreen/usage` exports at runtime exactly `clearance`, `countOperations`, `liveHeld` and `readOperation`. Nothing else is exported.
- **USG-53** `@offscreen/usage/administration` exports at runtime exactly `acknowledgeFlag`, `createAccount`, `financeTransaction`, `readAccountUsage`, `readOperation`, `resolveAttempt`, `setAccountEnabled` and `setLimit`. Nothing else is exported.
- **USG-54** `@offscreen/usage/composition` exports at runtime exactly `attemptClearance`, `authorizeAttempt`, `bindExecution`, `checkHeadroom`, `clearance`, `closeOperation`, `deliverability`, `financeTransaction`, `lockPayer`, `openOperation`, `readOperation`, `releaseAttempt`, `reserveAttempt` and `settleAttempt`. Nothing else is exported.
- **USG-55** `@offscreen/usage/db` exports at runtime exactly the constants `ATTEMPT_STATES`, `FLAGS`, `MODES`, `SETTLEMENT_KINDS` and `WINDOWS` and the tables `usageAccount`, `usageAttempt`, `usageFlag`, `usageLimit`, `usageLimitChange`, `usageOperation`, `usageSettlement` and `usageTotal`. Nothing else is exported.
- **USG-60** `@offscreen/usage/testing` exports at runtime exactly `createAccount`, `resolveAttempt`, `setAccountEnabled` and `setLimit`, the account and attempt operations of `@offscreen/usage/administration`, so that a consumer's tests can seed and resolve Usage state without importing the operator entry. Only test files import it (the `testing-subpath-test-only` dependency rule); nothing else is exported.

## Owned data

The interface specification is the schema in [`src/db/tables.ts`](src/db/tables.ts); its migrations are in [`@offscreen/db`](../../foundation/db/README.md).

- **USG-37** Usage is the authority for accounts, limits and their change records, operations, attempts, settlement records and flags. An account is identified by its user, one per user; an operation by its task key; an attempt by its operation and attempt key.
- **USG-38** Running totals per mode, scope and window change in the same transaction as the operation or attempt that moves them, and always equal the totals computed from the operations and attempts.
- **USG-39** Nothing in Usage expires or is deleted. Limit changes, settlement records and operator actions are only ever added, and a recorded cost is never rewritten. Records stay when a story is erased or its user loses access ([liabilities survive](../../../docs/system/financial-integrity.md#invariants)).
- **USG-40** A settlement record holds only the provider's identity for the effect, the cost, the measurements, who reported it and when, never a prompt, a provider payload or a credential.

## Invariants

- **USG-41** Money is exact: a cost is kept as the provider's exact decimal USD, and totals are whole micro-USD with each attempt's cost rounded up on its own, never floating point and never clipped.
- **USG-42** While an operation is open, its settled total plus what it holds equals its cap, unless an overrun exceeded it.
- **USG-43** Concurrent openings, however they interleave, never let what a limit counts exceed it, and concurrent settlements never book one charge identity twice.
- **USG-44** Every Usage change runs inside `financeTransaction`, which serializes Usage's changes (its lock is first in the [cross-unit lock order](../../../docs/system/data-integrity.md#invariants)), refuses with `busy` when it waits too long for them, and reports a commit that was not acknowledged as `commitUnknown` instead of guessing. A database failure is an error carrying a PostgreSQL SQLSTATE (a five-character `code` on an error that also has the driver's `severity`), found on the error or its `cause` chain, and is refused as `transaction_failed` (a lock timeout while waiting for Usage's own lock is `busy`; one inside the body is `transaction_failed`); every other thrown error propagates unchanged. The driver's error class is never tested, because duplicate copies of the driver would defeat it. Every change is idempotent by its keys, so a caller retries after either.
- **USG-45** Usage applies no rule that depends on a particular source, provider or item, and makes no provider call. (inspection)

## Bounds

- **USG-46** **Limit:** an operation allows 1 to 1,000 attempts; a key, source, provider, item, purpose, charge identity, user or execution reference is 1 to 256 UTF-8 bytes; amounts and caps are whole micro-USD from 0 to 2⁶³ − 1, and a cap is at least 1. A call outside these bounds refuses with `invalid_input` and writes nothing.
- **USG-47** **Limit:** a settlement carries at most 20 measurements and a cost of at most 64 characters. Policy: `MAX_MEASUREMENTS` in [`src/inputs.ts`](src/inputs.ts).
- **USG-48** **Limit:** `financeTransaction` waits at most 1 s for Usage's lock, then refuses with `busy`. Policy: `LOCK_WAIT` in [`src/transaction.ts`](src/transaction.ts).
- **USG-49** **Objective:** opening, reserving, authorizing, settling and closing read and write a fixed number of rows found by key, whatever the number of past operations, so their duration does not grow with history; target p95 ≤ 100 ms at 1,000,000 past operations and 20 changes per second. (analysis)

## Not required

- Working out what a call will cost: the caller's quote, from the route's price ([Models](../../ai/models/CONTRACT.md)). Usage holds and books the amounts it is given.
- Limits per source or per story: every source spends from the same account and platform limits, and a story is never a budget ([who pays](../../../docs/system/financial-integrity.md#required-behavior)).
- Deciding who may read or change an account or a limit: [Admin](../../domain/admin/README.md) for operators, the domain for participants.
- Payments, invoices, refunds and renewing allowances: [Billing](../billing/README.md) and [Pricing](../pricing/README.md). A cost is never refunded.
- Pausing a task when its account runs out and continuing when it is topped up: the [continuation design](../../../work/backlog/usage-exhaustion-continuation/PROPOSAL.md).
- Reading a provider's records to resolve an unknown outcome: the recovery scripts in `infra/development/` gather that evidence and call `resolveAttempt`.
- Database roles and grants for production: not selected ([financial integrity](../../../docs/system/financial-integrity.md#required-behavior)).
