# IF-E1-09 | task queue

Base SHA: `e4d5f24bf6ad45602f053cf72a20d4af676d3efc`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: No shared file collision except dependency-owned reservation helpers; 08 and 09 exact private ABI must agree.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Implement private permit lifecycle | PLANNER-READY

DEPTH=PATCH

Requires: 08 joined (branded reservation and immutable phase/attempt identity)
May write: `packages/commerce/usage-custody/src/permits.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §4; `packages/commerce/usage-custody/src/contracts.ts`; `packages/commerce/usage-custody/src/attempts.ts`
Algorithm: Use the reservation brand provided by 08 attempts.ts; implement the separate dispatch-permit WeakMap; take reservation handle exactly once before transaction, mint only after confirmed successful transaction return, consume checks exact wire/attempt/hash and deletes before returning synchronous Result<DispatchReceipt> (custody §4). Postcommit no-send consumes the permit for unknown settlement, never reconstructs it. No mint from JSON, no root exposure of mint method or transport. Use same store instance, no process-global cross-authority registry.
Test: none — T03.
Negative: Copied object, wrong body, second consume, restarted instance or failed commit cannot authorize.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Implement dispatch transition and current-window recheck | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/dispatch.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §4; `packages/commerce/usage-custody/src/authority.ts`, `history.ts`, `permits.ts`; `packages/commerce/usage-custody/src/accounting.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §1.2
Algorithm: Take branded reserve, lock lane/funding/run/op/attempt/windows/current authorities in fixed order. Verify state/revisions/native/wire/phase/route, DB deadline and minimum remaining budget, current full plan and window headroom excluding own exposure once. Commit dispatch time/receipt, request A and round count; allocation timestamp original DB dispatch; only confirmed commit mints permit. Ambiguous commit returns unknown and never mints; no network. Use authorizeDispatch method gate, validate immutable sourceDigest/issued grant/fixture activation again.
Test: none — T03 and 16.
Negative: Revocation/plan drift/expired deadline/competing close/ambiguous COMMIT zero permit.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Prove permit and dispatch discrimination | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/test/dispatch.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/commerce/usage-custody/src/permits.ts`, `dispatch.ts`; [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §4
Algorithm: Test brand ownership, stale/wrong exact wire/attempt, consume twice, competing local calls, fake committed vs rollback vs commit-unknown, expiry before CAS and own exposure recheck pure cases. No actual transport, no SQL proof claim. Assert one permit only and request count no double debit.
Test: repo root: `pnpm exec turbo run build --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` (pure/source only).
Negative: A read observing dispatched after unknown COMMIT does not authorize POST.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
