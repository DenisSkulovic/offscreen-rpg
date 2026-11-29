# NEXT-E1-16 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Release builder and runtime packaging | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 06; 05 fixture owner joined.

May write: infra/images/release/Dockerfile.web; infra/images/release/lib-build.sh; infra/images/release/build-web.sh. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: Dockerfile.web existing prune/build/copy; lib-build.sh; ../INTERFACES.md G.

Algorithm: Remove old baked origin build arg/env and logs; direct Next release-edge build no API binding, retain deps frozen/offline, nonroot Node server.js and static/public. Do not cache release in local turbo task. Runtime profile selected by deployment, no namespace baked. Remove release-service-origin from lib-build.sh copy list; set OFFSCREEN_WEB_PROFILE=release-edge for direct Next build only and no API namespace at build. Runtime chart supplies profile and namespace, no baked runner origin.

Test: bash -n infra/images/release/lib-build.sh infra/images/release/build-web.sh

Negative: No OFFSCREEN_LAB_NEST_ORIGIN or API_PROXY_ORIGIN baked into web image

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Artifact verifier and affected-image map | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: infra/images/release/verify-production-rewrite.mjs; infra/images/release/verify-production-rewrite.test.mjs; infra/images/release/select-affected-images.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: old verifier readApiRewriteDestination; select-affected-images.mjs; ../INTERFACES.md G.

Algorithm: Replace positive old origin assertion with required-server-files profile=release-edge and no external /api rewrites in any phase; reject local artifact/missing malformed manifest. Update exact select-affected-images key by removing the retired module path, keep verifier mapping. Replace existing verifier exports/tests as one boundary; no old positive release rewrite assertion. Retain local-manifest test via fixed literal loopback scoped family destinations, not old catch-all. Verify required-server-files.config.env.OFFSCREEN_WEB_ARTIFACT_PROFILE exact release-edge and all rewrite phases; no external release rewrite, no malformed/unknown manifest accepted.

Test: node --test infra/images/release/verify-production-rewrite.test.mjs

Negative: Local rewrite or baked origin cannot be mistaken for portable release

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Local integration artifact and recipe tests | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: tools/api-integration/test/helpers/app-integration.ts; infra/images/release/test/dockerfile-guard.test.mjs; infra/images/release/test/pod-bind-smoke.test.mjs; infra/images/release/test/warm-path.test.mjs; tools/chamber/src/main.ts; infra/images/release/release-service-origin.mjs (remove). Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: app-integration.ts fixed API 3001/web3100; Dockerfile.web; ../INTERFACES.md G.

Algorithm: Use local-compat exact runtime, remove stale API origin env, retain actual synthetic auth secret from 05, existing ports/custody. Update named source-only recipe fixtures to profile/marker and static/public proof, no Docker or DB. Migrate Chamber main.ts spawn env at existing 1170 to OFFSCREEN_WEB_PROFILE:local-compat while preserving minimized environment and local ports. Remove old test import LAB_NEST_SERVICE_ORIGIN in dockerfile-guard and assert no baked target, remove retired module after verifier/recipe/test/import/copy/affected-image paths changed. Preserve existing fixed integration port. Do not invoke the Chamber launcher.

Test: node --test infra/images/release/test/dockerfile-guard.test.mjs infra/images/release/test/pod-bind-smoke.test.mjs infra/images/release/test/warm-path.test.mjs (source-only cases; any live case NOT RUN)

Negative: Release artifact rejected by local profile; local cached output not promoted as release

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
