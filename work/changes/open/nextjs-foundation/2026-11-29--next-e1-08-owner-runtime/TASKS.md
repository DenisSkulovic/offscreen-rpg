# NEXT-E1-08 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. PLANNER-BLOCKED H01; selected task none. Corrected candidate pending focused independent re-review. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03 → T04. No concurrent child builds or tests in one checkout.

## T01 | Owner capture and retirement primitive | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01 wire frozen; 07; actual API joined for qualification.

May write: apps/web/src/shared/api/web-owner.ts; apps/web/src/shared/api/story-snapshot-write.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md E; story-snapshot-write.ts allocate/clear/write; query-client.ts.

Algorithm: Implement immutable OwnerRef/OwnerCapture and capture/activation fence, state/listeners/abort/cleanup, per-client WeakMap epochs and explicit client-fence association. Export the exact F1 SnapshotCompletion/allocator/writer signatures; counter is monotonic across same-tag activation, no completion allocation, preserve domain version reconciliation. No mutable global current owner or default fixture.

Test: Source gate T04

Negative: Retired/suspended capture cannot write old or new client, same viewer relogin different owner

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Protected fetch and lifecycle permit | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/shared/api/web-transport.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md E; ../SOURCE-MAP.md exact alias map; T01 owner.

Algorithm: Implement ordinary webFetch and exact E marker/tag/status/abort rules. Implement E1 observational revalidation separately from runOwnerLifecycle single transition-only permit; freeze capture/affected fences and original request, renew settles via authoritative same-tag checks and resumes new activation without navigation; explicit transitions only hard-navigate. Unknown cookie effects remain suspended, no replay/adoption. Expose provider coordinator hooks for T03; no component-owned renewal flight.

Test: Source gate T04

Negative: Unmarked old API or 409 owner mismatch cannot enter domain conflict handler or retry under replacement

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Keyed provider and render admission | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/session/authenticated-query-provider.tsx; apps/web/src/features/admin/admin-query-provider.tsx; apps/web/src/features/session/owner-page-boundary.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md E; current providers; T01/T02.

Algorithm: Construct fence+QueryClient in keyed child; implement E/E1 owner-page gate and document-local mounted-fence registry with one lifecycle flight. Provider owns renewal registration, 60s attempt cooldown, initial mount trigger, coalesced focus/visible/pageshow checks, independent staff revalidation and start/settled channel hints; no renewal from channel or recursive revalidation. StrictMode rehearsal does not retire or repeat a flight. Correct safe expiry redirect policy and neutral unavailable state; synchronously suspend before effect, only exact matching tag may resume new activation. T13 consumes registration and explicit transition API.

Test: Source gate T04

Negative: Fresh B page under A or cached A under B cannot mount/hydrate; unavailable does not falsely sign out

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T04 | Test browser owner and transport | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T03 source postcondition.

May write: apps/web/src/shared/api/web-owner.test.ts; apps/web/src/shared/api/web-transport.test.ts; apps/web/src/features/session/authenticated-query-provider.test.tsx; apps/web/src/shared/api/story-snapshot-write.test.ts; apps/web/src/test/web-owner-fixture.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01–T03 APIs; ../INTERFACES.md E.

Algorithm: Use explicit fixture factory and original tests as assigned: synthetic deterministic tags, bound fresh client/fence, marked response factory and outgoing tag assertions. Add controlled clock/deferred-promise tests for duplicate mount/StrictMode/focus single flight, renewal no reload, changed/denied tag, delayed native response, 503/timeout, explicit sign-out no replay, simultaneous player/staff suspension and independent revalidation. Assert same-client same-tag old activation and wrong-client captures cannot allocate/write, current capture preserves version/epoch reconciliation. Export fixture for 09–15; no default/global fetch rewrite.

Test: pnpm --filter @offscreen/web exec vitest run src/shared/api/web-owner.test.ts src/shared/api/web-transport.test.ts src/features/session/authenticated-query-provider.test.tsx src/shared/api/story-snapshot-write.test.ts

Negative: One renewal POST for overlapping triggers and temporary child remount; unchanged tag no navigation; old activation/unknown cookie cannot dispatch/write; staff and player only resume their actual matching ref.

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
