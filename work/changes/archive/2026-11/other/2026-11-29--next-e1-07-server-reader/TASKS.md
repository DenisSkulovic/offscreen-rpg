# NEXT-E1-07 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Versioned SSR read transport | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 06; 01 wire contract frozen (actual API join by 20).

May write: apps/web/src/server/nest-reader.ts; apps/web/src/server/parse-nest-json.ts; apps/web/src/server/nest-errors.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: nest-reader.ts nestFetch/readNestJson; parse-nest-json.ts; ../INTERFACES.md D.

Algorithm: Use internal ctx cookie/purpose/tag, separate observational bootstrap, exact canonical read to v1, no-store, manual redirect, composed deadline including body; validate protocol on all statuses, matching owner on success, return buffered Response and preserve status/errors without leaking payload. Keep 404 concealment only with valid protocol.

Test: Source gate T03

Negative: Old API unmarked 404, redirect, wrong owner, slow body, abort+deadline fail unavailable/aborted without fallback

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Request identity and safe sign-in | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/server/viewer.ts; apps/web/src/server/admin-actor.ts; apps/web/app/sign-in/page.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: viewer.ts requireViewer; admin-actor.ts requireAdminActor; sign-in page safe redirect; ../INTERFACES.md D.

Algorithm: Request-memoize actual player/staff bootstrap and safe DTO, never expose cookie in props. Keep safe destination and Next control-flow; sign-in redirect outside broad catch. No replacement tag adopted after mismatch.

Test: Source gate T03

Negative: Unmarked success or missing tag cannot create owner, redirect exception not converted to unavailable

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test reader and identity taxonomy | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/server/nest-reader.test.ts; apps/web/src/server/parse-nest-json.test.ts; apps/web/src/server/web-v1-bootstrap.test.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md D.

Algorithm: Stub valid/invalid response markers/owner, 401/403/concealed 404/503, body timeout, caller abort, manual redirect and two independent request cookies. Use synthetic data; no external call.

Test: pnpm --filter @offscreen/web exec vitest run src/server/nest-reader.test.ts src/server/parse-nest-json.test.ts src/server/web-v1-bootstrap.test.ts

Negative: Legacy response cannot be interpreted as ordinary denial or authenticated data

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
