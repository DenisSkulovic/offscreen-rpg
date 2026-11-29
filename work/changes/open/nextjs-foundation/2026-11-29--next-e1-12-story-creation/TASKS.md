# NEXT-E1-12 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact test/caller census. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Draft and opening mutations | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 08/10; P2 census closed.

May write: apps/web/src/features/stories/drafts/use-draft-save.ts; apps/web/src/features/stories/opening/use-opening-generate.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: saveDraftFrozen; generateOpeningFrozen; ../INTERFACES.md F; ../SOURCE-MAP.md routes.

Algorithm: Capture initiating owner before async work, preserve frozen drafts/opening IDs and DTO, pass capture to webFetch and fence all query writes/status/pointer reset after await. Keep error semantics, no command auto retry.

Test: Source gate T03

Negative: Changed cookie/tag cannot save draft or generate under new owner; stale success not accepted

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Start and launch lifecycle | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/features/stories/opening/use-start-story.ts; apps/web/src/features/stories/launch/use-story-launch.ts; apps/web/src/shared/api/start-intent-store.ts; apps/web/src/shared/api/story-launch-intent-store.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: submitStart and recovery effect; useStoryLaunch digest/PUT/GET; intent stores; ../INTERFACES.md F.

Algorithm: Capture before hash, reserve existing frozen UUID/body, guard every continuation and recovery polling, exact stored identity compare-remove, retain TTL/viewer keys/no tag storage. New same-viewer owner only receipt-first explicit recovery, never automatic resend. Navigate only current owner.

Test: Source gate T03

Negative: Delayed hash after account switch no dispatch; old response cannot clear replacement pointer or navigate

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test creation and stored pointer safety | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/stories/launch/use-story-launch.test.tsx; apps/web/src/features/stories/opening/opening-preview.test.tsx; apps/web/src/shared/api/start-intent-store.test.ts; apps/web/src/shared/api/story-launch-intent-store.test.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md F.

Algorithm: Explicit owner fixture, delay digest/GET/PUT, test old callback fence and compare-remove, preserve operation request and receipt recovery, no duplicate launch.

Test: pnpm --filter @offscreen/web exec vitest run src/features/stories/launch/use-story-launch.test.tsx src/features/stories/opening/opening-preview.test.tsx src/shared/api/start-intent-store.test.ts src/shared/api/story-launch-intent-store.test.ts after join

Negative: Unknown result remains recoverable, never committed success or automatic second operation

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
