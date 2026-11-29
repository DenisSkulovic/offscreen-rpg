# NEXT-E1-05 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Wire context and alias before ordinary API policy | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01–04.

May write: apps/api/src/app.ts; apps/api/src/bootstrap/api-controllers.ts; apps/api/src/bootstrap/api-providers.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: app.ts createApp Express middleware/prefix/body limit; 01 context; 04 controller; ../INTERFACES.md A/B.

Algorithm: Add explicit webOwnerHmacSecret option; register lifecycle controller, middleware parse exact original URL/raw headers before /api policy, emit marker for every guarded branch including later refusals, attach context only on admitted route, normalize req.url, leave original credentials/Origin and native auth handler unchanged. Missing secret or unselected custom identity refuses v1; unversioned controller route refuses. Register no private or new non-web capability. Wire actual IdentityService class and optional LEGACY_IDENTITY token, explicit webV1LocalFixedIdentity flag only accepted with configured fixed resolver and exact canonical loopback origin and actual loopback socket. No legacy resolver is v1 proof; guard before all native lifecycle/domain effects.

Test: Source gate T03

Negative: Guarded invalid Origin and oversize body refused before handler; custom fixture identity cannot bypass guard; unknown v1 no wildcard

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

**Planner resolution 2026-11-29:** 05 supplies the immutable authority through `buildApiProviders` from explicit `CreateAppOptions`; register the actual `IdentityService` class and `LEGACY_IDENTITY` separately. Accept `localFixedIdentity` only with the explicit flag, configured legacy resolver, actual signing authority and exact canonical Chamber loopback origin; middleware verifies the actual socket loopback before attaching an admitted context; custom identity without explicit admitted mode cannot enter v1; configuration never originates from request headers. Focused tests in the already assigned 02/03/05 suites: missing authority, custom identity without permission, valid fixed identity with matching native user, mismatch, unchanged legacy constructor behavior.

## T02 | Connect actual config and fixture signing custody | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/api/src/main.ts; tools/api-integration/test/helpers/app-integration.ts; tools/chamber/src/main.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: main.ts existing authConfig.secret and createApp; app-integration.ts createApp/createLabApp and fixture auth; ../INTERFACES.md A.

Algorithm: Pass same actual server-owned auth secret through explicit option, no log or Next env. In real-auth integration fixture pass its synthetic known auth secret; no shared fallback when custom identity. Keep optional lab forwarding and existing unversioned callers. In app-integration.ts pass exactly the existing synthetic authOptions secret via webOwnerHmacSecret. In chamberHostOptions retain identity:chamberIdentity and pass webOwnerHmacSecret:authConfig.secret, webV1LocalFixedIdentity:true; actual native login is already provisioned before listen. Do not change provider/run modes, test plugin mounting or browser cookies. The local child env is owned by 16. API-only boot03/story03 and api-only-auth helpers remain legacy; no v1 registration required for them.

Test: Source gate T03

Negative: Missing signing authority does not accidentally grant v1; no fixture secret reaches real runtime

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test middleware ordering | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/api/test/web-v1-composition.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02 outputs; ../INTERFACES.md A; app.ts existing Origin gate.

Algorithm: Use injected middleware/context fixture for marker, canonical alias and raw Origin preservation, identity disabled refusal and unchanged legacy auth path. No database or native server process here. Add synthetic local-fixed-native mode refusal cases: wrong origin/socket, custom resolver without flag, no actual session, different fixed ID, correct real session. Preserve existing legacy-only lab and identity POC tests; real Chamber browser qualification belongs to 20.

Test: pnpm --filter @offscreen/api build && node --test apps/api/test/web-v1-{protocol,player-admission,staff-admission,lifecycle,composition}.test.mjs

Negative: Missing/malformed owner, unknown method/path, Origin refusal and unsupported old API never report guarded success

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
