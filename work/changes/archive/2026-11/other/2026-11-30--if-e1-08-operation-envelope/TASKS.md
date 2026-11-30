# IF-E1-08 | task queue

Base SHA: `e4d5f24bf6ad45602f053cf72a20d4af676d3efc`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: No legacy shared write paths; same financial lock for all new transitions.

Tasks: T01 → T02 → T03 → T04; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Implement exact vector arithmetic and headroom | PLANNER-READY

DEPTH=PATCH

Requires: 06/07 joined; 03 frozen descriptor, 12 legacy verifier before exposure; no actual paid profile
May write: `packages/commerce/usage-custody/src/accounting.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §1,3,5; `packages/usage-policy/src/budget-types.ts`; `packages/commerce/usage-custody/src/contracts.ts`
Algorithm: Implement checked bigint vector codec/arithmetic E=A+U+P, fixed envelope and child transfer, request-specific dispatch accounting helpers, actual settlement pure arithmetic and release. Separate operation counters from window projections; no SQL or provider logic. Reject overflow/negative; preserve full representable overrun.
Test: none — T04.
Negative: Child reservation does not add account money, request counted once; overrun not clipped.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Open operation under complete current authority | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/admission.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §3; `packages/commerce/usage-custody/src/authority.ts`, `history.ts`, `storage.ts`; `packages/commerce/usage-custody/src/schema/operations.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §1.2
Algorithm: Implement locked open, exact admission/native binding, grant/route/vector and current headroom, zero unmatched reserve/legacy exposure, all window checks before mutation. Insert op/window rows and increment existing account/run reserved once; duplicate exact open no replenishment; CAS and rollback all. 12 verifier required for historical payable rows; no activation. Use locked method openOperation, shared issued-grant verifier, persist immutable authorityVector.sourceDigest and exact fixture activation match.
Test: none — SQL proof 16; T04 pure discriminator.
Negative: Any exhausted applicable window causes zero writes; wrong native binding, stopped lane or competing operation refuse.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Resolve invocation and reserve child exactly once | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/attempts.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §3; `packages/commerce/usage-custody/src/admission.ts`, `accounting.ts`; `packages/commerce/usage-custody/src/schema/operations.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §1.2
Algorithm: Resolve same Activity before selecting next phase; return persisted deadline and same-transaction DB time with exact phase and prior tool receipt. Return exact reserve union from custody §3; direct or required tool then terminal only with settled tool receipt. Lock/recheck op/grant/vector and remaining U/headroom; one outstanding child, unique ordinal and attempt key; transfer U to P, allocations reserved, increment admitted attempts, no account reserve increment. Confirmed new commit returns private branded reserve handle from attempts.ts store-owned WeakSet; expose only private consume-once method to 09; duplicate/lost ACK never returns fresh send handle. Use resolveInvocation/reserveAttempt method gate; return immutable pinned sourceDigest even for exact settled replay; fresh attempt rechecks authority.
Test: none — T04 pure/ABI, 16 SQL.
Negative: Same Activity changed wire or new Activity beyond ordinal refuses; reserved duplicate cannot dispatch.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T04 | Prove envelope arithmetic and admission discriminators | PLANNER-READY

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/test/accounting.test.ts`, `test/admission.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/commerce/usage-custody/src/accounting.ts`, `admission.ts`, `attempts.ts`; [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §3
Algorithm: Pure arithmetic and selection cases: exact E=10000, two child reserves/settlements with A5500 U4500; overlap money/token/request windows; rejected headroom, >2^53, no clipping overrun, duplicate phase selection, same hash vs mismatch. Static fake transaction receipts only for algorithm/ABI, not SQL proof. Assert no transport/call or send permit in exports.
Test: repo root: `pnpm exec turbo run build --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` (pure/source only).
Negative: A second reserve does not replenish or double-charge envelope; held/uncertain no fresh invocation.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
