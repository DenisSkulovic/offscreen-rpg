# D08-E1-04 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-03. [Construction](../CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Named fixture module | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/src/application/module.ts`, `apps/api/src/application/fixtures/controller.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/request-lane.ts`, `apps/api/src/application/http/route-policy.ts`, `apps/api/src/app.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Explicit three literal named @Get/@Post handlers with @Req/@Res, actual request-private context and matching route id, one awaited lane chain; no @Body, generic dispatcher, auth fallback or optional lab registration. Dynamic module providers use root-owned lane; disabled no module.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Missing or crossed context cannot invoke; no synthetic or legacy dependency imports.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Root activation and drain | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/src/app.ts`, `apps/api/src/main.ts`, `apps/api/src/bootstrap/api-providers.ts`, `apps/api/src/application/http/shutdown-adapter.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/app.ts`, `apps/api/src/main.ts`, `apps/api/src/bootstrap/api-providers.ts`, `apps/api/src/bootstrap/startup-custody.ts`, `apps/api/src/application/module.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Root validates binding, one lane, explicit imports; pre-legacy namespace gate; private context bypasses legacy generic alias/IP/parser only for exact admitted path; legacy parser options unchanged, native auth mounted unchanged. Enabled adapter beforeClose latch, module destroy fallback and beforeShutdown await actual drain; DB lifecycle awaits same promise; ensure startup fallback has no admitted chain or awaits same drain. Preserve ordinary disabled root and existing hooks.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: No enabled runtime before profile binding; app.close/signal/startup fallback cannot close DB before started lane work settles.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Compiled root proof | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/test/d08-composition.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/test/web-v1-composition.test.mjs`, `apps/api/src/app.ts`, `apps/api/src/application/module.ts`, `apps/api/src/application/http/request-lane.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Actual Nest HTTP controlled auth, raw request sockets, both accounts, developer denial, normal request close, conditionals, malformed/oversize, loss/late settlement, explicit close and signal/fallback. Verify disabled route inventory, legacy auth/alias/parser/staff/SSE and Foundation isolation.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: No route effect through alias/head/options, no unintended 304 or late invocation, actual DB close order.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

