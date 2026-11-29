# NEXT-E1-11 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact test/caller census. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03 → T04. No concurrent child builds or tests in one checkout.

## T01 | Resolution and recovery identity | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 08/10; P2 census closed.

May write: apps/web/src/features/play/use-resolution-command.ts; apps/web/src/features/play/resolution-recovery.tsx; apps/web/src/shared/api/resolution-intent-store.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: use-resolution-command.ts captureLockRef/digest/mutation/receipt; resolution-recovery.tsx act; ../INTERFACES.md F.

Algorithm: Capture before digest or other await, freeze in-memory capture with operation, check after each await before storage/cache/feedback/receipt continuation. Guard retries/receipt GET using same owner; compare-and-remove exact frozen operation/hash from sessionStorage only while active; keep TTL and schema. Domain conflict remains distinct.

Test: Source gate T04

Negative: A hashes while cookie changes to B, stale tag at server prevents effect; old callback cannot clear B pointer or report success

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Control and historical fork | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/features/play/use-control-command.ts; apps/web/src/features/play/use-fork-historical-scene.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: use-control-command.ts frozen envelope and 409 recovery; use-fork-historical-scene.ts deterministic fork id and route; ../INTERFACES.md F.

Algorithm: Freeze capture with existing operation envelope; use it on submit, GET recovery, and navigation; fence async fork id computation and callbacks; preserve deterministic fork ID, existing explicit retry, no new operation on mismatch.

Test: Source gate T04

Negative: Old fork completion cannot navigate replacement; owner 409 no domain refetch

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Preset and campaign command | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/play/use-preset-save.ts; apps/web/src/features/play/api/use-campaign-command.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: use-preset-save.ts frozen UUID; use-campaign-command.ts send/onSuccess; ../SOURCE-MAP.md literal campaign route row; ../INTERFACES.md F.

Algorithm: Restrict path templates to selected existing literals, keep frozen request, guard onSuccess/onError/finally and invalidation, no owner replacement lookup; preserve existing local feedback and domain revision conflict GET under same owner.

Test: Source gate T04

Negative: Unknown dynamic route or stale owner refuses; no new auto-replay

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T04 | Test Play asynchronous races | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T03 source postcondition.

May write: apps/web/src/features/play/resolution-double-submit.test.tsx; apps/web/src/features/play/resolution-recovery.test.tsx; apps/web/src/features/play/fork-historical-scene.test.tsx; apps/web/src/features/play/campaign-settings.test.tsx; apps/web/src/shared/api/resolution-intent-store.test.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01–T03; ../INTERFACES.md F.

Algorithm: Use explicit fake owner/guarded mocked API, delayed digest/read/response and same-viewer new incarnation, assert frozen operation unchanged, stale callbacks no effects, compare-remove and ordinary domain conflict recovery preserved.

Test: pnpm --filter @offscreen/web exec vitest run src/features/play/resolution-double-submit.test.tsx src/features/play/resolution-recovery.test.tsx src/features/play/fork-historical-scene.test.tsx src/features/play/campaign-settings.test.tsx src/shared/api/resolution-intent-store.test.ts after join

Negative: One operation only; stale hash/receipt cannot cross owner

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
