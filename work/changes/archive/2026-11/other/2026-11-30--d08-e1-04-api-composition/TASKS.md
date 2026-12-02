# D08-E1-04 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-03. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Named fixture module | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `apps/api/src/application/module.ts`, `apps/api/src/application/fixtures/controller.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/request-lane.ts`, `apps/api/src/application/http/route-policy.ts`, `apps/api/src/app.ts`; [API-CONSTRUCTION.md §A5](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Explicit three literal named @Get/@Post handlers with @Req/@Res, actual request-private context and matching route id, one awaited lane chain; no @Body, generic dispatcher, auth fallback or optional lab registration. Dynamic module providers use root-owned lane; disabled no module.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Missing or crossed context cannot invoke; no synthetic or legacy dependency imports.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Root activation and drain | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/src/app.ts`, `apps/api/src/main.ts`, `apps/api/src/bootstrap/api-providers.ts`, `apps/api/src/application/http/shutdown-adapter.ts`, `apps/api/src/bootstrap/startup-custody.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/app.ts`, `apps/api/src/main.ts`, `apps/api/src/bootstrap/api-providers.ts`, `apps/api/src/bootstrap/startup-custody.ts`, `apps/api/src/application/module.ts`; [API-CONSTRUCTION.md §A5](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Root validates binding, one lane, explicit imports; pre-legacy namespace gate; private context bypasses legacy generic alias/IP/parser only for exact admitted path; legacy parser options unchanged, native auth mounted unchanged. Enabled adapter beforeClose latch, module destroy fallback and beforeShutdown await actual drain; DB lifecycle awaits same promise; ensure startup fallback has no admitted chain or awaits same drain. Emit A5 static nonthrowing drain and actual DB-close diagnostics only enabled; preserve ordinary disabled root and existing hooks.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: No enabled runtime before profile binding; app.close/signal/startup fallback cannot close DB before started lane work settles.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Compiled root proof | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/test/d08-composition.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/test/web-v1-composition.test.mjs`, `apps/api/src/app.ts`, `apps/api/src/application/module.ts`, `apps/api/src/application/http/request-lane.ts`; [API-CONSTRUCTION.md §A5](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Actual Nest HTTP controlled auth, raw request sockets, both accounts, developer denial, normal request close, conditionals, malformed/oversize, loss/late settlement, explicit close and signal/fallback. Verify disabled route inventory, legacy auth/alias/parser/staff/SSE and Foundation isolation.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: No route effect through alias/head/options, no unintended 304 or late invocation, actual DB close order.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

