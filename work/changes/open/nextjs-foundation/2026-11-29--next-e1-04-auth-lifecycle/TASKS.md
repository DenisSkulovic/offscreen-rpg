# NEXT-E1-04 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P1 native pin and P2 composition census. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02. No concurrent child builds or tests in one checkout.

## T01 | Build pinned lifecycle adapter | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01/02; P1 closed.

May write: apps/api/src/modules/auth/web-v1-session-controller.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md B (P1 closed version); identity.ts resolvePlayerProof; auth.ts createAuth.

Algorithm: POST refresh/sign-out only guarded context; snapshot headers, compare actual nonrefresh session before effect, invoke settled native response API using original headers, verify refresh identity and authoritative sign-out, forward individual native cookies, safe DTO or 204 old tag, sanitized status. Refuse direct unversioned canonical route.

Test: Source gate T02

Negative: Mismatch no native call; native non-success cannot become 2xx or leak session/token/cookie data

Stop: P1 not closed, exact pin response shape differs, or native semantics cannot meet reviewed contract

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Test lifecycle settlement | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/api/test/web-v1-lifecycle.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01 file; ../INTERFACES.md B.

Algorithm: Inject native status/body/headers for refresh/sign-out. Assert immutable credential input, multiple Set-Cookie unchanged, success only for admitted session, no legacy direct path.

Test: pnpm --filter @offscreen/api build && node --test apps/api/test/web-v1-lifecycle.test.mjs

Negative: Native 401/403/error/503 and malformed result unavailable/denied; stale tag zero mutation

Stop: P1 unresolved or fixture cannot model actual pinned response

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
