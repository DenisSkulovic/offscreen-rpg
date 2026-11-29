# NEXT-E1-14 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact test/caller census. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Guard optional transport leaves | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 05/08/10; P2 census closed.

May write: apps/web/src/features/developer-tools/chamber/transport.ts; apps/web/src/features/developer-tools/chamber/lab-transport.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: transport.ts readChamberInspector/qaRequest; lab-transport.ts labRequest; ../SOURCE-MAP.md optional rows; ../INTERFACES.md F.

Algorithm: Pass explicit owner to every existing GET/PUT and story helper; retain 10s bound, exact method/query/schema and disabled-extension behavior. Do not add unconsumed routes or fallback.

Test: Source gate T03

Negative: Unversioned or missing extension cannot become guarded success

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Fence Chamber interactions | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/features/developer-tools/chamber/use-chamber-play.ts; apps/web/src/features/developer-tools/chamber/use-lab-workbench.ts; apps/web/src/features/developer-tools/chamber/view.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: use-chamber-play control/start/respond; use-lab-workbench open/command/replay; ../INTERFACES.md F.

Algorithm: Capture before any await for existing commands/read, fence late local state/query/replay feedback, preserve frozen identities and actual explicit controls. No new capability/provider call.

Test: Source gate T03

Negative: Owner switch during mutation cannot update replacement Lab or issue next operation

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test optional scope and stale completions | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/developer-tools/chamber/lab-workbench.test.tsx; apps/web/src/features/developer-tools/chamber/web-owner-compatibility.test.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md F.

Algorithm: Explicit synthetic owner and marked fixtures, optional 404, stale command response, preserved method and no fallback.

Test: pnpm --filter @offscreen/web exec vitest run src/features/developer-tools/chamber/lab-workbench.test.tsx src/features/developer-tools/chamber/web-owner-compatibility.test.tsx after join

Negative: Disabled extension remains disabled; no post-retirement state change

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
