# D08-E1-12 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02. Predecessors: D08-E1-11. [Construction](../CONSTRUCTION.md); canonical proof programme and applicable canonical owners sections. No shared generated output or runtime collision permitted.

## T01 | Controlled real session fixture tooling | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/api-integration/test/helpers/d08-native-fixture.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/test/helpers/api-only-auth.ts`, `tools/api-integration/test/helpers/app-integration.ts`, `tools/api-integration/test/helpers/browser-session.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Separate nonserved one-shot test tooling uses native testUtils against exact selected owned slot auth config, create only two disposable accounts and A1/A2/B1 sessions, temporary pool max1 with proved headroom. No arbitrary existing user login, no credentials in args/logs, direct controlled cookie transfer, exact owned cleanup after disable/park. Native execution separately commissioned.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Foreign/unowned target, absent headroom or permission refuses before DB effect.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Actual selected slot proof route | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/api-integration/test/d08-qualification.integration.ts`, `tools/api-integration/package.json`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/test/web-e1-qualification.integration.ts`, `tools/api-integration/test/helpers/d08-native-fixture.ts`, `tools/api-integration/test/helpers/browser-session.ts`, `tools/dev-environments/src/application/dev-lifecycle.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Maintained explicit D08-only harness for A4/A5: verify actual owner lease/UID/compiled and config receipt, both positive reads and compute, all wrong-session/owner/role/credentials/origin/route cases, native expiry/no renewal, real browser/SSR and observed C2, direct service and no operator path, DB fault/restore and actual settlement, controlled partial rollout/park/disabled restart with positive replica/Pod/endpoint evidence. Separate native permission and bounded owner operation; no production/provider.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Refuse unknown C2/settlement/old generation, not PASS; no fixture/provider leakage.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

