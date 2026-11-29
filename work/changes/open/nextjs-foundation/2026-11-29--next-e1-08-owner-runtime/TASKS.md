# NEXT-E1-08 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03 → T04. No concurrent child builds or tests in one checkout.

## T01 | Owner capture and retirement primitive | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01 wire frozen; 07; actual API joined for qualification.

May write: apps/web/src/shared/api/web-owner.ts; apps/web/src/shared/api/story-snapshot-write.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md E; story-snapshot-write.ts allocate/clear/write; query-client.ts.

Algorithm: Implement immutable OwnerRef and capture/activation fence, state/listeners/abort/cleanup, per-client WeakMap epochs and explicit owner association, guarded snapshot write; preserve version reconciliation. No current mutable global owner or default fixture.

Test: Source gate T04

Negative: Retired/suspended capture cannot write old or new client, same viewer relogin different owner

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Protected fetch and lifecycle permit | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/shared/api/web-transport.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md E; ../SOURCE-MAP.md exact alias map; T01 owner.

Algorithm: Validate exact canonical path/method/purpose then translate to v1, capture before fetch, bound body and caller/owner abort, marker/tag checks, special staff transition/settlement tag rules, retire on mismatch/auth, suspend on network/protocol/503. Observational revalidation exact same tag. Transition-only permit prevents other private dispatch; no fallback or automatic replay.

Test: Source gate T04

Negative: Unmarked old API or 409 owner mismatch cannot enter domain conflict handler or retry under replacement

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Keyed provider and render admission | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/session/authenticated-query-provider.tsx; apps/web/src/features/admin/admin-query-provider.tsx; apps/web/src/features/session/owner-page-boundary.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md E; current providers; T01/T02.

Algorithm: Construct fence+QueryClient in keyed child by purpose/tag, React context and sync subscription. Page boundary compare before mount/hydration; retire/hard safe entry in layout effect, suspend on activation/history until exact revalidation. Broadcast hint both purposes for base change, close send/receive channels, cleanup queries/streams. Distinguish staff-only retirement; StrictMode rehearsal safe.

Test: Source gate T04

Negative: Fresh B page under A or cached A under B cannot mount/hydrate; unavailable does not falsely sign out

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T04 | Test browser owner and transport | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T03 source postcondition.

May write: apps/web/src/shared/api/web-owner.test.ts; apps/web/src/shared/api/web-transport.test.ts; apps/web/src/features/session/authenticated-query-provider.test.tsx; apps/web/src/shared/api/story-snapshot-write.test.ts; apps/web/src/test/web-owner-fixture.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01–T03 APIs; ../INTERFACES.md E.

Algorithm: Synthetic explicit test owners and mock fetch; test capture before transition, late completion, key change, activation/suspension, StrictMode, independent player/staff cache, owner response mismatch/old API, exact transition permit and per-client epoch. Create test-only exported fixture factory first: deterministic explicit v1.player./v1.staff. 64-hex tags from fixture inputs (different incarnation gets distinct tag); fresh OwnerRef and QueryClient with actual context binding; helper to construct protocol/owner marked synthetic Responses and fixture fetch checks. Export for 09–15. No production fallback or global fetch rewrite. Use provider/owner types produced in T01–03. All downstream tests must pass explicit matching owner and verify outgoing header.

Test: pnpm --filter @offscreen/web exec vitest run src/shared/api/web-owner.test.ts src/shared/api/web-transport.test.ts src/features/session/authenticated-query-provider.test.tsx src/shared/api/story-snapshot-write.test.ts

Negative: Old callbacks cannot mutate cache or resume a new owner; missing owner fails closed

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
