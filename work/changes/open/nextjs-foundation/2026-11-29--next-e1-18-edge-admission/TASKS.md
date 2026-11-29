# NEXT-E1-18 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact census reconciliation. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Route union and shared lock | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 05/16; P2 route writer census closed.

May write: infra/environments/release/game-edge-route.yaml; infra/environments/release/edge-route-lock.sh; infra/verification/smoke/gateway/setup.sh. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: game-edge-route.yaml; smoke setup/rules; ../INTERFACES.md G.

Algorithm: Add terminal-auth and v1 backendRef native ResponseHeaderModifier exact marker rules, keep all old routes. Shared nonblocking owned host flock at selected path, regular owner file/no unlink, serialize smoke writer and release installer (19). Distinguish explicit absent from unreadable, reject overlapping attached route; no foreign deletion. Document cleanup under same lock. P2 must identify all additional owned writers before dispatch.

Test: bash -n infra/environments/release/edge-route-lock.sh infra/verification/smoke/gateway/setup.sh

Negative: Concurrent lock fails closed, unknown route or failed read never treated absent

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Exact route and endpoint observation gate | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: infra/environments/release/edge-transition.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md G; rollout.mjs verification; game-edge-route.yaml.

Algorithm: Implement injected read-only observation and predicate: exact route UID/generation and intended parent/listener/controller/conditions/current programmed, backend Service selector+port and ready EndpointSlice UIDs joined to admitted API pods/images, compare direct API/old web vs edge consent and v1 401+marker/protocol, unknown/near prefix no marker. Recheck just before switch. No write or fallback status-only proof.

Test: Source gate T03

Negative: Same status from fallback, spoof, missing marker, wrong endpoint, stale Accepted all refuse

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test edge barrier counterexamples | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: infra/environments/release/edge-transition.test.mjs; infra/verification/smoke/gateway/setup.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; ../INTERFACES.md G.

Algorithm: Inject exact valid route/API endpoints and expected responses, vary each discriminating fact independently; test lock and explicit absence vs error. No kubectl executed.

Test: node --test infra/environments/release/edge-transition.test.mjs infra/verification/smoke/gateway/setup.test.mjs

Negative: Status-only fallback must never authorize web switch

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
