# IF-E1-11 | task queue

Base SHA: `e4d5f24bf6ad45602f053cf72a20d4af676d3efc`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: No live recovery, no scheduler; role mapping must be established before protected operator use.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Implement exact inspection and abandoned close | PLANNER-READY

DEPTH=PATCH

Requires: 10 joined (exclusive claim + settlement); 09 permit state; protected authority contract in 15 before use
May write: `packages/commerce/usage-custody/src/recovery.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §6; `packages/commerce/usage-custody/src/storage.ts`, `accounting.ts`, `attempts.ts`; `packages/commerce/usage-custody/src/schema/operations.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §1.2
Algorithm: Implement bounded inspection and same locked close from trusted exact native terminal evidence or persisted deadline. Independent operator role, original grant expiry irrelevant; exact identity/revision, no unresolved dispatch, CAS reserved→unsent with zero actual and allocations, return P to U then release once, immutable close receipt. Exact lost ACK read, no reopen. No native client/network implementation here. Use inspectOperation/closeOperation/closeAbandonedOperation fixed method gate, role-specific factory, no authority on caller input.
Test: none — T03 and 16.
Negative: Wrong Run, stale revision, early or unauthorized close, dispatched/uncertain refuse release; close winner fences stale permit.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Compose protected reconciliation and narrow public port | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/recovery.ts`, `src/index.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §6; `packages/commerce/usage-custody/src/settlement.ts`, `generation-claims.ts`, `dispatch.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §1.2
Algorithm: Compose factory private trusted authority and separate operator methods; lookup only already exclusive claim, outside lock injected exact trusted adapter, locked revalidate and settle known-invalid charge only, no new success. Expose narrow methods, no raw tx/SQL/mint/transport, no production enablement. Operator target and role positive proof owned by 15; until then fixture-only composition. Use reconcileClaimedAttempt fixed operator method for existing-claim reads and settlement; export createUsageCustody runtime factory per custody §6 only; 15 owns operator factory.
Test: none — T03.
Negative: No arbitrary ID, 404 refund, claim reassignment, new send or automatic lane resume.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Prove recovery predicates and receipt equality | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/test/recovery.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/commerce/usage-custody/src/recovery.ts`, `settlement.ts`, `permits.ts`; [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §6
Algorithm: Pure transition/identity fixtures: crash after open, reserve, settlement; wrong Run, early/deadline, revoked original grant with independently authorized actor, duplicate close/lost ACK, dispatched/uncertain no release, conflict claim/no ID/404 preserve. Both CAS orderings modeled for predicate proof only; actual SQL race in 16. Verify no private content in inspection.
Test: repo root: `pnpm exec turbo run build --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` (pure/source only).
Negative: Close cannot decrement admitted counts or reset stop; wrong generation lookup cannot settle.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
