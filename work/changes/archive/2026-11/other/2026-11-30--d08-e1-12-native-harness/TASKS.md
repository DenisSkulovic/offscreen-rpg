# D08-E1-12 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Independent pass 02 READY within dependency gates; not commissioned. Serial T01 → T02 → T03 → T04. Predecessors: D08-E1-11. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical proof programme and applicable canonical owners sections. No shared generated output or runtime collision permitted.

## T01 | Native scope and fixture receipt owner | READY (dependency-gated; not commissioned)

DEPTH=PATCH

Requires: verified 11 joint source receipt. May write: `tools/api-integration/scripts/d08-native-owner.mjs`, `tools/api-integration/scripts/d08-native-owner.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/src/application/d08-ready.mjs`, `tools/dev-environments/src/application/dev-status.mjs`, `tools/dev-environments/src/adapters/dev-sql-catalog-probe.mjs`; other exact imports mapped in SOURCE-MAP; [NATIVE-PLANNING.md §P2a/P2b exec transport](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/NATIVE-PLANNING.md).

Algorithm: Implement P2a private exact target for ordinary/selected, closed plan/receipt/intent transitions, readCapacity before and after opened with exact helper backend correlation, P2b bounded frame transport and fresh same-target fences; injected IO tests, no native call.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-owner.test.mjs`.

Negative discriminator: Foreign/stale/replaced/restarted Pod or runtime, incorrect generation/endpoint/owner, insufficient/unknown headroom before exec or after opened: no proceed/effect; duplicate/out-of-order gate, lost ack retains intent; no cookie/token in durable receipt.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Native test-only session and fault helper | READY (dependency-gated; not commissioned)

DEPTH=PATCH

Requires: same Change T01 ABI receipt. May write: `tools/api-integration/test/helpers/d08-native-fixture.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/test/helpers/api-only-auth.ts`, `apps/api/src/modules/auth/auth.ts`, `packages/identity-persistence/src/auth.ts`, `packages/db/src/database.ts`; [NATIVE-PLANNING.md §P2b/P2d fault](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/NATIVE-PLANNING.md).

Algorithm: Implement P2b closed frame and one checked-out client (client-backed Drizzle for nonserved testUtils); no DB effect/auth init before proceed. Exact native token-to-session-ID verification, fixed A1 expiry/B1 revocation, guarded fixed dependency census and cleanup, direct Service contrast, bounded fault transaction and exact borrower observation/termination. No production auth plugin, extra connection, arbitrary SQL/URL/PID or recovery mutation.

Test / source gate: Compile only using `pnpm --filter @offscreen/api-integration build`; T04 owns joined mock frame/sequence proof. No native run.

Negative discriminator: Abort/EOF/malformed or absent proceed cannot mutate; no reconnect/second checkout; exact token/owner/cardinality mismatch, unexpected session/FK, expiry/revocation missing-row mismatch, lost ack retained; no broad deletion/elevation/foreign backend signal.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Real browser and HTTP proof driver | READY (dependency-gated; not commissioned)

DEPTH=PATCH

Requires: same Change T02 compiled helper receipt. May write: `tools/api-integration/scripts/d08-native-browser.mjs`, `tools/api-integration/scripts/d08-native-browser.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/test/web-e1-qualification.integration.ts`, `tools/api-integration/test/helpers/browser-session.ts`, `apps/web/src/features/session/owner-page-boundary.tsx`, `tools/api-integration/scripts/d08-native-owner.mjs`; [NATIVE-PLANNING.md §P2c](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/NATIVE-PLANNING.md).

Algorithm: Implement P2c exact A4 route/cookie/tag and actual retained-shell RSC observer; both C2 replacements and remaining valid proofs before orchestrator-admitted A1 expiry/B1 revocation; actual 401 for each and fresh A2 positive; no hard-navigation substitution or direct DB mutation. Test pure classifiers and fake response/observer distinction.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-browser.test.mjs`.

Negative discriminator: Unobserved RSC/retained-shell negative or replacement tag cannot PASS; expired/revoked 401 must use actual captured session and recorded effect, never consume A2 or fabricate another session.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T04 | Owned native qualification orchestration | READY (dependency-gated; not commissioned)

DEPTH=PATCH

Requires: same Change T03 receipt. May write: `tools/api-integration/scripts/d08-native.mjs`, `tools/api-integration/scripts/d08-native.test.mjs`, `tools/api-integration/package.json`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/api-integration/scripts/d08-native-owner.mjs`, `tools/api-integration/test/helpers/d08-native-fixture.ts`, `tools/api-integration/scripts/d08-native-browser.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/application/d08-ready.mjs`; [NATIVE-PLANNING.md §P2d](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/NATIVE-PLANNING.md).

Algorithm: Wire P2d ordered CLI and exact-target/admission gates, durable pre-proceed intent, seed/park/selected start, both C2 before A1 expiry/B1 revocation, retained A2 for borrower/shutdown and ordinary restart, partial rollout/park, exact cleanup and complete absence. Retain uncertainty and stop, no auto recovery; deliberate stop exception only with positive original borrower/drain/park evidence. Joined offline client/transport/order tests; actual proof only later separately authorized.

Test / source gate: `pnpm --filter @offscreen/api-integration build`; `node --test tools/api-integration/scripts/d08-native-owner.test.mjs tools/api-integration/scripts/d08-native-browser.test.mjs tools/api-integration/scripts/d08-native.test.mjs`. Source only.

Negative discriminator: No mutation on unknown ownership/after-open capacity, no second connection, no PASS on missing observed proof, no automatic retry/recovery/cleanup after partial or lost mutation ack, exact expired/revoked/valid row guards and complete-only read-only repeat; no cleanup/release by guessed identity.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

