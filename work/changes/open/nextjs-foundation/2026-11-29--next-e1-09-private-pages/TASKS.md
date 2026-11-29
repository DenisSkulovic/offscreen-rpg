# NEXT-E1-09 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact census reconciliation. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Player shell and story pages | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 07/08; P2 page census closed.

May write: apps/web/app/(authenticated)/layout.tsx; apps/web/app/(authenticated)/stories/page.tsx; apps/web/app/(authenticated)/stories/new/page.tsx; apps/web/app/(authenticated)/stories/[id]/page.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: layout.tsx; stories/page.tsx Stories; stories/new/page.tsx; ../INTERFACES.md D/E.

Algorithm: Pass only purpose/tag and safe DTO to keyed shell. Each page resolves its own request owner and wraps private content including hydration in boundary. Fetch lists outside prefetch, seed exact infinite query shape `{pages:[result],pageParams:[null]}`; preserve create/draft routes and keys.

Test: Source gate T03

Negative: Retained layout with fresh different owner cannot hydrate; owner mismatch not swallowed by prefetch

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Remaining player and staff pages | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/app/(authenticated)/stories/[id]/preview/page.tsx; apps/web/app/(authenticated)/play/[id]/page.tsx; apps/web/app/(authenticated)/chamber/page.tsx; apps/web/app/(authenticated)/terminal/connect/page.tsx; apps/web/app/(control)/control/(staff)/layout.tsx; apps/web/app/(control)/control/(staff)/page.tsx; apps/web/app/(control)/control/(staff)/players/page.tsx; apps/web/app/(control)/control/enter/page.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../SOURCE-MAP.md exact page rows; ../INTERFACES.md D/E; seed-authorized-query.ts.

Algorithm: Use each page actual bootstrap/ctx, gate entire private subtree before HydrationBoundary. Preserve authorized initial HTML, notFound/redirect, queryKeys and seedAuthorizedQuery. Control enter player owner and separate observational staff bootstrap; no staff page render until admitted. Staff header and shell private contents gated. Redirect-only stories/launch unchanged.

Test: Source gate T03

Negative: Staff tag cannot hydrate player cache, cached A page under B refuses, optional missing projection only true 404

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test subtree and SSR seed boundaries | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/session/owner-page-boundary.test.tsx; apps/web/src/server/seed-authorized-query.test.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md D/E.

Algorithm: Use mount-effect canary and hydrated private projection under equal/mismatched and suspended owner, initial server seed authorized only. No private prop from error branch.

Test: pnpm --filter @offscreen/web exec vitest run src/server/seed-authorized-query.test.ts src/features/session/owner-page-boundary.test.tsx

Negative: Wrong owner child effect never runs and no query data applied

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
