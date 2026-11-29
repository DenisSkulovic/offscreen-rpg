# NEXT-E1-19 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. PLANNER-BLOCKED H03; selected task none. Corrected candidate pending focused independent re-review. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Capture and compare complete generation | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 05/16/17/18.

May write: infra/environments/release/rollout.mjs; infra/environments/release/edge-transition.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: rollout.mjs existing loader/image and deployment checks; ../INTERFACES.md G; 18 predicate.

Algorithm: Partition exact selected Service/Deployment documents by API versus web; capture full G1 UID/resourceVersion, template, replicas, Service selector/ports/immutable allocations, artifact/endpoint identities under shared lock before effect; reject drift, foreign/HPA, unsafe/mixed warm state. Preserve selected family/loader semantics. Define runPreparedEdgeTransition(input,deps) and native adapter fixed to release context, used by normal installer and 20 operator. No image-only comparison.

Test: Source gate T03

Negative: Same image with changed profile/probe requires web transition; image-only restore not accepted

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Wire ordered transition and restore | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: infra/environments/release/install.sh; infra/environments/release/edge-transition.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: install.sh joint edge apply; rollout.mjs prepare/verify; ../INTERFACES.md G.

Algorithm: Wire install.sh prepared docs through G1 engine under 18 lock. Stage selected API Service/Deployment and route only; warm web Service/Deployment/replicas read-only until native barrier. Cold explicitly absent both may create only owned Service to resolve route; no Deployment before barrier. API-only requires certified compatible candidate when new web serves; web-only requires compatible existing API. After recheck mark attempted effect before Service patch then full template+replicas patch; UID/resourceVersion JSON Patch tests, preserve immutable allocation. Restore captured full Service/template/replicas on any attempted/unknown web effect, re-read exact old or intended projections; stop on unverifiable/foreign drift. Cold park exact created Deployment to zero only; verify absence of endpoints. Same engine exposes injected post-switch verification for 20, no production fault flag. Keep unrelated family/migrations unchanged.

Test: bash -n infra/environments/release/install.sh

Negative: Warm barrier failure leaves old Service/template/replicas unchanged; partial/uncertain web effect must restore exact captured generation or stop; no incompatible API-only replacement.

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test transition ordering and recovery | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: infra/environments/release/edge-transition.test.mjs; infra/environments/release/test/rollout.test.mjs; infra/images/release/test/overlay-guard.test.mjs; infra/environments/release/test/install-operation.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md G.

Algorithm: Injected trace tests for warm selected Service diff + failed route (zero warm web writes), same digest different template, replica override + failed candidate verification (restore exact old replicas/template/Service), Service-only partial/unknown apply, UID/resourceVersion drift/unreadable refusal, cold owned Service create/park and no fabricated rollback; API-only incompatible candidate refused before effect. Adapt named install/rollout/overlay tests to exact native adapter entry and ordering; retain original family/image/monitoring assertions. No live commands.

Test: node --test infra/environments/release/edge-transition.test.mjs infra/environments/release/test/rollout.test.mjs infra/environments/release/test/install-operation.test.mjs infra/images/release/test/overlay-guard.test.mjs

Negative: Trace cannot authorize pre-barrier warm Service patch or scale; failed post-switch must restore old replicas as well as template/Service; stale UID/version or unknown projection cannot report success.

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
