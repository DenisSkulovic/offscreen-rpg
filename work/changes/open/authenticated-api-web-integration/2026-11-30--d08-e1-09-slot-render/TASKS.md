# D08-E1-09 | task queue (refined draft)

Base `f80dfad7a51e9e980a70285a67562436346c843e`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-07. [Construction](../CONSTRUCTION.md); canonical environment/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Render closed bindings | Proposed; PLANNER-BLOCKED (see group hold)

DEPTH=PATCH

PLANNER HOLD: Renderer owner/session readback, cold path and same-launch receipt mapping require final planner closure. Do not dispatch.

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `tools/dev-environments/src/rendering/d08-fixture-render.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `infra/workloads/render.mjs`, `infra/workloads/chart/templates/_helpers.tpl`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`, `tools/dev-environments/src/domain/d08-fixture.mjs`; [SLOT-CONSTRUCTION.md §S3](../SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Pure post-render transform of the canonical development graph, not a Helm schema change. Development only exact validated binding; API-only account IDs, web-only version/slot, both same launch annotation; no new role/service/secret. renderTiltDeploymentDocuments verifies current owner/session/lease/derived file/hash and launch scope at reload; clear ambient reserved vars, fail closed. Release rejects D08 binding. Ordinary disabled render none.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Wrong launch/foreign/hash/ambient-only/normal/release cannot enable; API and web config match same launch.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Cold disabled templates | Proposed; PLANNER-BLOCKED (see group hold)

DEPTH=PATCH

PLANNER HOLD: Renderer owner/session readback, cold path and same-launch receipt mapping require final planner closure. Do not dispatch.

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `tools/dev-environments/src/rendering/dev-slot-project.mjs`, `tools/dev-environments/src/application/dev-slot-startup.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/rendering/dev-slot-project.mjs`, `tools/dev-environments/src/application/dev-slot-startup.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`; [SLOT-CONSTRUCTION.md §S3](../SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: For opted-in launch create missing API/web at zero with disabled template; retain owned existing at zero; never scale retained enabled template. Existing selectColdStartDocuments excludes retained deployment. Ordinary other roles unchanged. No enabled mutation in cold path.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Bulk create cannot include enabled D08; disabled ordinary graph identical absent selection.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Renderer proof | Proposed; PLANNER-BLOCKED (see group hold)

DEPTH=PATCH

PLANNER HOLD: Renderer owner/session readback, cold path and same-launch receipt mapping require final planner closure. Do not dispatch.

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `tools/dev-environments/test/d08-render.test.mjs`, `infra/workloads/tests/d08-fixture.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`, `infra/workloads/tests/helpers/dev-bindings.mjs`, `infra/workloads/tests/render.test.mjs`; [SLOT-CONSTRUCTION.md §S3](../SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Use existing Helm render fixture; exact manifests for disabled, valid selected, wrong launch and release rejection, no extra resources, no account IDs in web, cold zero and other roles preserved.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: Compare baseline default graph; no leaked account IDs or enabled stale config.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

