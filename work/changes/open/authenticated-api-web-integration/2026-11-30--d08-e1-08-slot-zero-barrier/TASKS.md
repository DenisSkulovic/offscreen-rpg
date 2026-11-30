# D08-E1-08 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-07. [Construction](../CONSTRUCTION.md); canonical environment/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Pure quiescence classification | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/dev-environments/src/application/d08-zero-barrier.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`, `tools/dev-environments/src/application/dev-slot-startup.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Exact owned namespace/deployment/service UID and role selector/descendant chain inventory; positively verified all relevant Deployment/ReplicaSet desired+observed zero/observed generation, no Pod including terminating, no EndpointSlice endpoint including not-ready/terminating. Refuse unknown/foreign/ambiguous/active writer or pending unknown spawn. Missing expected object only positive absence and no residual. No mutation in classifier.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Desired zero + old endpoint or relevant ReplicaSet capable of creating Pod must fail.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Disable while zero adapter | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/dev-environments/src/application/d08-zero-barrier.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/dev-slot-startup.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Under existing owner lock and no active writer, CAS JSON Patch tests UID/resourceVersion/replicas zero then removes only reserved D08 env entries and launch annotation from exact owned API/web template, no unrelated fields; require observed written generation and repeat full quiescence. Read errors/UID drift fail; bounded existing park budget, no force/delete. Inject read/patch/wait adapters for tests.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Foreign or stale UID/RV, missing observation, old endpoint, failed patch/readback never allows release.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Barrier fault tests | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/dev-environments/test/d08-zero-barrier.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/test/dev-slot-startup.test.mjs`, `tools/dev-environments/test/dev-environment-session.test.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Stub complete list/status and exact patch CAS, assert mutation count/order, every negative including stale ReplicaSet/no Pod, missing/not-ready endpoint, partial role disable, old generation, unrelated env preserved. No kubectl live call.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: Only complete positive disabled re-observation authorizes next step.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

