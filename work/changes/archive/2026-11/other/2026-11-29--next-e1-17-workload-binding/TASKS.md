# NEXT-E1-17 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: dev reliability/Worker/chart serialized join, web definitions only. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Web-only chart binding | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 06/16; current Worker and dev reliability owner custody.

May write: infra/workloads/chart/templates/_helpers.tpl; infra/workloads/chart/values.schema.json; infra/workloads/profiles/development.yaml; infra/workloads/profiles/release.yaml; infra/workloads/render.mjs; tools/dev-environments/src/rendering/dev-slot-app-graph.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: _helpers.tpl web definitions only; renderDevSlotAppGraph; ../INTERFACES.md C/G.

Algorithm: Web dev env explicit dev-slot and owned dev-N; release explicit release-edge and owned namespace. Derive exact origin in web, remove old web origin env only, keep existing other-role consumers. HTTP readiness path /healthz/ready port http, retain 2s timeout/5s period and thresholds 12 release/24 dev; preserve security/resources/command/Tilt sole writer and optional agentWorker binding.

Test: Source gate T03

Negative: Foreign slot/namespace cannot render valid web; optional Worker source and graph unchanged

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Readiness observations without lifecycle redesign | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: tools/dev-environments/src/application/dev-status.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: assessWebDevServerReadiness, host/pod /sign-in probes; dev-lifecycle.mjs existing access ownership; ../INTERFACES.md C.

Algorithm: Require /healthz/ready 200 in addition to existing public /sign-in, expected artifact and current pod/owned forward; no weaker identity check, no new restart/activation/park or worker lifecycle change. Reuse current fetch timeout and diagnostic classifier with distinct unavailable outcome.

Test: Source gate T03

Negative: Public sign-in only or TCP listening not ready; wrong pod/image remains refusal

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test render and current optional-role conservation | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: infra/workloads/tests/render.test.mjs; infra/workloads/tests/workload-chart.test.mjs; tools/dev-environments/test/dev-web-readiness.test.mjs; tools/dev-environments/test/dev-slot-app-graph.test.mjs; tools/dev-environments/test/dev-slot-startup.test.mjs; infra/verification/source/tilt/dev-tiltfile-web.test.mjs; infra/images/release/test/overlay-guard.test.mjs; infra/workloads/tests/fixtures/dev-1-baseline.json; infra/workloads/tests/fixtures/dev-2-baseline.json; infra/workloads/tests/fixtures/release-baseline.json. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02; actual post-Worker graph tests; ../INTERFACES.md C/G.

Algorithm: Update only web profile/probe fixtures, test default six roles and optional agent-worker on/off and exact ownership unchanged, mismatch profile/readiness refusal. Keep unrelated existing assertions. For each baseline only update existing game-web container env/profile and TCP→HTTP readiness fields, preserve all other bytes/semantic objects including the old route in release-baseline until 18. Compare fixture render with actual chart offline; no automatic regenerate all fixtures.

Test: node --test infra/workloads/tests/{render,workload-chart}.test.mjs tools/dev-environments/test/{dev-web-readiness,dev-slot-app-graph,dev-slot-startup}.test.mjs infra/verification/source/tilt/dev-tiltfile-web.test.mjs infra/images/release/test/overlay-guard.test.mjs (offline cases; no live commands)

Negative: No foreign slot, role, forward or image accepted; optional role preserved

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
