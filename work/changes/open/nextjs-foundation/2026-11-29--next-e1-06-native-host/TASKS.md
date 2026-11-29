# NEXT-E1-06 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Pure profile and binding | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, Ratification; independent of API construction.

May write: apps/web/src/server/web-profile.ts; apps/web/src/server/api-origin.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md C; api-origin.ts; next.config.ts.

Algorithm: Implement explicit phase and artifact/runtime enum match; local fixed 3001, slot positive decimal and derived namespace, release DNS namespace with no build-time requirement; no header/hostname/regex fallback. Typed invalid without secret/target echo.

Test: Source gate T03

Negative: Release missing namespace/runtime mismatch refuses; build without namespace succeeds; foreign dev namespace or arbitrary target rejected

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Native config and admission | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/next.config.ts; apps/web/middleware.ts (remove); apps/web/proxy.ts; apps/web/package.json. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: next.config.ts; middleware.ts; ../INTERFACES.md C.

Algorithm: Set enum marker only, release zero external rewrite; local/dev explicit closed legacy families + v1 rewrites. Replace middleware with native proxy, preserve pathname matcher/overwrite, add API admission matcher and fail closed profile/path; release direct /api never proxy. Set explicit local profile in package dev/build/start/typecheck typegen invocations. No extra server or package.

Test: Source gate T03

Negative: Unknown/near-prefix API, spoof path, profile mismatch cannot reach upstream; existing private path header retained

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Local health and tests | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/app/healthz/live/route.ts; apps/web/app/healthz/ready/route.ts; apps/web/src/server/api-origin.test.ts; apps/web/src/server/web-profile.test.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02 outputs; ../INTERFACES.md C.

Algorithm: Local dynamic no-store safe JSON liveness and readiness; readiness 503 only binding invalid, no API probe. Cover all profile positive/negative cases, no arbitrary origin or release fallback.

Test: pnpm --filter @offscreen/web exec vitest run src/server/api-origin.test.ts src/server/web-profile.test.ts

Negative: Upstream unavailable does not fail process liveness; malformed profile cannot be ready

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
