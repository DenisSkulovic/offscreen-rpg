# NEXT-E1-04 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02. No concurrent child builds or tests in one checkout.

## T01 | Build pinned lifecycle adapter | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01/02.

May write: apps/api/src/modules/auth/web-v1-session-controller.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md B; identity.ts resolvePlayerProof; auth.ts createAuth.

Algorithm: POST refresh/sign-out only guarded context; snapshot headers, compare actual nonrefresh session before effect, invoke settled native response API using original headers, verify refresh identity and authoritative sign-out, forward individual native cookies, safe DTO or 204 old tag, sanitized status. Refuse direct unversioned canonical route. Use exact P1 recipe in B: native Response, explicit nonredirect sign-out body, post-sign-out fresh observational read of original cookie must return 200 null before emitting 204; refresh requires native 200 and same actual session/user. Preserve separate Set-Cookie values only on verified settlement.

Test: Source gate T02

Negative: Mismatch no native call; native non-success cannot become 2xx or leak session/token/cookie data

Stop: Exact pin response shape differs, or native semantics cannot meet reviewed contract

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

**Planner resolution 2026-11-29:** 04 consumes the admitted player proof and preserves the frozen lifecycle contract (INTERFACES B).

## T02 | Test lifecycle settlement | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/api/test/web-v1-lifecycle.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01 file; ../INTERFACES.md B.

Algorithm: Inject native status/body/headers for refresh/sign-out. Assert immutable credential input, multiple Set-Cookie unchanged, success only for admitted session, no legacy direct path. Test native success=true but original session remains, malformed post-read, 200 null refresh, 429, multiple cookies with Expires commas and provider URL/redirect refusal. Confirm no second effect or replacement cookie clear.

Test: pnpm --filter @offscreen/api build && node --test apps/api/test/web-v1-lifecycle.test.mjs

Negative: Native 401/403/error/503 and malformed result unavailable/denied; stale tag zero mutation

Stop: Fixture cannot model actual pinned response

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
