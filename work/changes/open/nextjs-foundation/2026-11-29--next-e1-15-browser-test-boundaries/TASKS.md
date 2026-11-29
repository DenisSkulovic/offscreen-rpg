# NEXT-E1-15 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact test/caller census. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Explicit synthetic fixture owners | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 08–14; P2 exact test census closed.

May write: apps/web/src/test/web-owner-fixture.tsx; apps/web/src/test/query-harness.tsx; apps/web/src/stories/decorators/query-isolation.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: query-harness.tsx; query-isolation.tsx; ../INTERFACES.md E.

Algorithm: Provide explicit synthetic tags and independent owner/fence/query client per mounted test/story, no fallback in production hook, preserve isolated client and deterministic fixtures.

Test: Source gate T03

Negative: Test context missing owner refuses, story instances cannot share query cache

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Guarded mock surface | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/stories/msw/handlers.ts; apps/web/.storybook/msw-setup.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: handlers.ts; msw-setup.ts; ../SOURCE-MAP.md exact aliases.

Algorithm: Change existing protected mock paths to v1, check expected synthetic tag, emit protocol and matching owner markers on success, marker on refusal. Keep public/native OAuth legacy as needed; unmatched network request fails instead of forwarding. Remaining individual tests assigned only after P2 inventory closure.

Test: Source gate T03

Negative: Unmarked response or wrong tag rejected; unhandled protected call no network fallback

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Guard dependency and caller closure | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: eslint.config.mjs; eslint.web-negatives.config.mjs; scripts/repo-tools/web-lint-negatives.mjs; apps/web/src/test/web-boundary.test.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: existing web import restrictions; ../SOURCE-MAP.md web consumer rows; ../INTERFACES.md E/F.

Algorithm: Add source AST/import guard for forbidden server-only/client reachability and direct protected unversioned browser fetch/EventSource, allow only explicit guarded helper, OAuth/native public and explicit test fixtures; retain allowed game leaves, no blanket package ban. P2 confirms exact guard existing path and remaining fixtures before final card.

Test: pnpm --filter @offscreen/web exec vitest run; pnpm --filter @offscreen/web typecheck; node scripts/repo-tools/web-lint-negatives.mjs (only after exact existing runner verified)

Negative: Forbidden backend import and protected raw path fail with positive-control fixture; legal public/browser-safe import passes

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
