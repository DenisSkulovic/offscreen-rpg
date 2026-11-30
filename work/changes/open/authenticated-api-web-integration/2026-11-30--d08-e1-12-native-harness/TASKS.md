# D08-E1-12 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: D08-E1-11. [Construction](../CONSTRUCTION.md); canonical proof programme and applicable canonical owners sections. No shared generated output or runtime collision permitted.

## T01 | Native scope and fixture receipt owner | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified 11 joint source receipt. May write: `tools/api-integration/scripts/d08-native-owner.mjs`, `tools/api-integration/scripts/d08-native-owner.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-worktree-registry.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/adapters/dev-sql-catalog-probe.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`; [NATIVE-PLANNING.md §P2a/P2b exec transport](../NATIVE-PLANNING.md).

Algorithm: Implement closed private plan/receipt schema, exact owner/namespace/role/connection admission, atomic receipt transitions, fixed bounded compiled artifact stdin transport and redacted static results; mocked IO tests, no native call.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-owner.test.mjs`.

Negative discriminator: Foreign/unknown/capacity refusal before privileged exec; no cookie in durable receipt.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Native test-only session and fault helper | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 ABI receipt. May write: `tools/api-integration/test/helpers/d08-native-fixture.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/test/helpers/api-only-auth.ts`, `apps/api/src/modules/auth/auth.ts`, `packages/identity-persistence/src/auth.ts`, `packages/db/src/database.ts`; [NATIVE-PLANNING.md §P2b/P2d fault](../NATIVE-PLANNING.md).

Algorithm: Implement closed op/command frame, actual testUtils separate nonserved instance, exact run-owned preflight/seed/verify/expiry/cleanup, fixed direct service contrast, one-client bounded fault transaction and exact borrower observation/termination. No production auth plugin, no arbitrary SQL/URL/PID.

Test / source gate: Compile only using `pnpm --filter @offscreen/api-integration build`; T04 owns joined mock frame/sequence proof. No native run.

Negative discriminator: Lost acknowledgement remains uncertain; no broad deletion/elevation/foreign backend signal.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Real browser and HTTP proof driver | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 compiled helper receipt. May write: `tools/api-integration/scripts/d08-native-browser.mjs`, `tools/api-integration/scripts/d08-native-browser.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/test/web-e1-qualification.integration.ts`, `tools/api-integration/test/helpers/browser-session.ts`, `apps/web/src/features/session/owner-page-boundary.tsx`, `tools/api-integration/scripts/d08-native-owner.mjs`; [NATIVE-PLANNING.md §P2c](../NATIVE-PLANNING.md).

Algorithm: Implement exact A4 route/cookie/tag/expiry contrasts and actual RSC observer, no hard-navigation substitution, native calls reachable only through authorized orchestrator. Test pure classifiers and fake response/observer distinction.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-browser.test.mjs`.

Negative discriminator: Unobserved RSC/retained-shell negative or replacement tag cannot PASS.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T04 | Owned native qualification orchestration | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T03 receipt. May write: `tools/api-integration/scripts/d08-native.mjs`, `tools/api-integration/scripts/d08-native.test.mjs`, `tools/api-integration/package.json`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/scripts/d08-native-owner.mjs`, `tools/api-integration/test/helpers/d08-native-fixture.ts`, `tools/api-integration/scripts/d08-native-browser.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/application/d08-ready.mjs`; [NATIVE-PLANNING.md §P2d](../NATIVE-PLANNING.md).

Algorithm: Wire existing owned CLI, source/permission/identity gates, seed/park/selected start, browser proof, controlled borrower and shutdown evidence, partial rollout cancellation, positive disabled restart and exact cleanup, immutable run receipt transitions. Actual proof only later separately authorized.

Test / source gate: `pnpm --filter @offscreen/api-integration build`; `node --test tools/api-integration/scripts/d08-native-owner.test.mjs tools/api-integration/scripts/d08-native-browser.test.mjs tools/api-integration/scripts/d08-native.test.mjs`. Source only.

Negative discriminator: No mutation on unknown ownership/capacity, no PASS on missing observed proof, no cleanup/release by guessed identity.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

