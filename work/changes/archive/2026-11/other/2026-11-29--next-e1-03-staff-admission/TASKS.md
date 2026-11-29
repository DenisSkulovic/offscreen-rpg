# NEXT-E1-03 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Admission before staff touch | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01/02 source joined (actual player proof).

May write: packages/admin/src/session.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: session.ts enter/resolve/exit; ../INTERFACES.md A staff paragraph.

Algorithm: Return actual internal actor from enter alongside token/self; extend resolve with synchronous admit callback after all existing checks before idle update; retain touch:false, caps, audit, original row identity, no schema change.

Test: Source gate then T03

Negative: Thrown admission callback performs no idle write, and no staff privilege is added

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Bind controllers to admitted actor | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/api/src/modules/admin/admin-actor-service.ts; apps/api/src/modules/admin/controllers/admin-session.ts; apps/api/src/modules/admin/admin-http-errors.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: admin-actor-service.ts requireAuthProof/requireStaffActor/requireCapability; admin-session.ts enter/me/exit/staffAccess; ../INTERFACES.md A.

Algorithm: For v1 memoize actual proof and resolved actor request-locally, compare tag pre-touch; bootstrap/exit no touch; staff-enter compare player proof before sessions.enter and use returned actor for tag. Exit uses exact admitted token/proof, no catch-and-clear; emit clear only on success. Preserve typed HttpException v1, legacy map/error/entry/exit unchanged. For local fixed-identity player-purpose staff enter enforce the same native player ID equality restriction via the shared player-proof admission before any enter effect; use that native session proof, including createdAt, for the step-up rather than resolving a different session. Ordinary staff path stays native.

Test: Source gate then T03

Negative: Stale staff epoch/session cannot touch, clear cookie, revoke replacement, or reach capability/domain callback; concealed denial stays concealed

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

**Planner resolution 2026-11-29:** Staff tag derivation uses the same `WEB_V1_AUTHORITY` injection. Player-purpose staff entry uses the shared admitted native player proof. Ordinary staff admission compares the actual staff incarnation, not a player-purpose tag.

## T03 | Test staff owner and actual actor reuse | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/api/test/web-v1-staff-admission.test.mjs; packages/admin/test/web-v1-admission.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02 files; ../INTERFACES.md A.

Algorithm: Use synthetic in-memory fake session/repository dependencies; test touch callback ordering, new enter actual actor, unchanged legacy DTO, actual cached actor across capability check, mismatch on re-entry, epoch, base auth. Do not weaken package DB adapter for fixture.

Test: pnpm --filter @offscreen/admin build && pnpm --filter @offscreen/api build && node --test apps/api/test/web-v1-staff-admission.test.mjs packages/admin/test/web-v1-admission.test.mjs

Negative: No update/exit/cookie clear on wrong tag or unauthorized staff; no raw actor session IDs in response

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
