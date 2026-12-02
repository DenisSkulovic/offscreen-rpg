# IF-E1-10 | task queue

Base SHA: `e4d5f24bf6ad45602f053cf72a20d4af676d3efc`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: Same transaction/lock; no split money/window writes.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Implement exclusive receipt claim and compatibility | PLANNER-READY

DEPTH=PATCH

Requires: 09 joined; 05 normalized receipt ABI fixed (no dependency on provider implementation in custody)
May write: `packages/commerce/usage-custody/src/generation-claims.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §5; [CUSTODY-SCHEMA](../../../../open/inference-foundation/CUSTODY-SCHEMA.md) §4; `packages/commerce/usage-custody/src/schema/allocations.ts`; `packages/commerce/usage-custody/src/encoding.ts`
Algorithm: Implement exact issuer+byte ID ownership lookup on both axes, same-owner compatible merge, first trustworthy observation including partial metering, unique insert and conflict outcome. Legacy claim lookup participates same registry, no overwrite/delete/reassignment. Compare actual canonical immutable fields; preserve conflicting bounded evidence without copying raw provider data.
Test: none — T03; actual unique SQL in 16.
Negative: Second local attempt or legacy collision cannot own same receipt or settle it.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Settle or retain exposure atomically | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/settlement.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §5; `packages/commerce/usage-custody/src/accounting.ts`, `generation-claims.ts`, `storage.ts`; `packages/commerce/usage-custody/src/schema/operations.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §1.2
Algorithm: Implement locked finishAttempt exact dispatch receipt and provider observation; independently recompute custody §1 evidence digest and return exact custody §5 outcome union; exclusive claim, known/invalid/unknown distinctions, actual counter and each window projection in one tx. Preserve full representable C, stop on overrun/route anomaly, no delivered result on held/invalid; unknown retains U/P and stops. Exact settled duplicate read, lost ACK exact persisted receipt, no repeat send. Do not mutate closed result, never expose raw error. Use finishAttempt method gate; known-invalid H02 normalized receipt never delivered. Private shared settlement may run under fixed operator reconciliation authorization for existing claim only, never mint.
Test: none — T03 pure/source, 16 actual SQL.
Negative: Invalid content with valid charge debits once; missing usage retains all outstanding, duplicate generation never charges twice.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Prove settlement and claim discriminators | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/test/settlement.test.ts`, `test/generation-claims.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/commerce/usage-custody/src/settlement.ts`, `generation-claims.ts`, `accounting.ts`; [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §5
Algorithm: Fixtures known-valid, known-invalid, missing metering, header conflict, same owner exact duplicate, conflicting content/ID, legacy collision, key rotation same namespace, unrelated registered issuer, incomplete then compatible metering, over P or E, unknown and lost ACK. Verify canonical bounded receipt and result hash, no raw response/credential; pure fixture receipts only; SQL uniqueness/rollback actual 16.
Test: repo root: `pnpm exec turbo run build --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` (pure/source only).
Negative: One actual supplier debit even with two windows; conflicting attempt remains unresolved; no result before settlement.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
