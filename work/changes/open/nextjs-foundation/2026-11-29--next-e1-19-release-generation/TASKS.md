# NEXT-E1-19 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Capture and compare complete generation | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 05/16/17/18.

May write: infra/environments/release/rollout.mjs; infra/environments/release/edge-transition.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: rollout.mjs existing loader/image and deployment checks; ../INTERFACES.md G; 18 predicate.

Algorithm: Compare exact coherent web template (artifact/profile/readiness/command/env/resources/security/annotations) rather than digest alone, capture actual prior UID/template/owned Service plus endpoints/image mapping, sanitized local receipt, verify restore artifact available. Reject foreign/unknown or unsafe literal secrets. Preserve other family digest and loader semantics.

Test: Source gate T03

Negative: Same image with changed profile/probe requires web transition; image-only restore not accepted

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Wire ordered transition and restore | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: infra/environments/release/install.sh; infra/environments/release/edge-transition.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: install.sh joint edge apply; rollout.mjs prepare/verify; ../INTERFACES.md G.

Algorithm: Acquire shared lock before observing, capture before effect, split namespace/services/selected API and web template. Web-only requires compatible existing API, no implicit rollout; cold explicit absence. Apply route separately, verify 18 native predicate and current exact state before web apply. Verify new coherent generation and public/private serving; on failed post-switch restore captured exact template and changed owned Service preserving UID/immutable fields, retain compatible API and route union. Cold failure park only attempted owned web. Unknown restore stops, no success; never alter unrelated families.

Test: bash -n infra/environments/release/install.sh

Negative: Route failure leaves old web unchanged; post-switch wrong template must restore full prior generation or stop

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test transition ordering and recovery | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: infra/environments/release/edge-transition.test.mjs; infra/environments/release/test/rollout.test.mjs; infra/images/release/test/overlay-guard.test.mjs; infra/environments/release/test/install-operation.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md G.

Algorithm: Injected call trace warm/cold, web-only/API incompatibility, stale route, failure at apply/rollout/restore, exact prior spec and Service restoration, preserve selected families and digest receipt checks. No live mutation. Adapt install-operation fake command order/receipt to separate API/route/web apply and retain old template on route refusal; all fake kube/Docker commands only.

Test: node --test infra/environments/release/edge-transition.test.mjs infra/environments/release/test/rollout.test.mjs infra/environments/release/test/install-operation.test.mjs infra/images/release/test/overlay-guard.test.mjs

Negative: No web mutation before barrier; incomplete restoration cannot report success

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
