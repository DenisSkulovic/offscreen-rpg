# IF-E1-16 | task queue

Base SHA: `91735187cc082f2e5a52965d0f813fa6bd6aff33`; latest recheck. Change state: READY (dependency-gated); not commissioned. Contract owner [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); no selected task. T01 → T02 → T03 → T04. Serial only; lockfile and shared build outputs serialized. Cards proposed for independent readiness; none commissioned.

## T01 | Prove exact joined source closure | PLANNER-READY

DEPTH=PATCH

Requires: 01–15 joined; disposable runner and seed contract §4; independent readiness and explicit commission before dispatch.
May write: packages/ai/inference/test/contract-closure.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–4; CORE-CONSTRUCTION; WIRE-CONSTRUCTION; CUSTODY-CONSTRUCTION; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); [OPERATOR-QUALIFICATION-CONSTRUCTION §5](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#5-corrective-proof-construction-ir-h04h05)
Algorithm: Add actual import/ABI and exact fixture schema comparison; prove original MissionV1 unaffected, provider-free tests only. Run assigned compiled closure checks and migration source checks. Compare exact independent canonical complete registry bytes and digest across Core/inference and custody E1_SOURCE_DIGEST, not schemas alone.
Test: Commands in §2, exact package scripts; native NOT RUN.; §2 independent three-module registry comparison in contract-closure.test.mjs after compiled owner build
Negative: No incompatible schema/tool/pin or Workflow import of Node package.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T02 | Construct disposable SQL custody cases | PLANNER-READY

DEPTH=PATCH

Requires: prior T01 source receipt; independent readiness and explicit commission before dispatch.
May write: tools/verification/suites/packages/inference/fixture-db.mjs; tools/verification/suites/packages/inference/sql-cases.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–4; packages/db/test/database.integration.ts; actual schema and custody factory; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); [OPERATOR-QUALIFICATION-CONSTRUCTION §5](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#5-corrective-proof-construction-ir-h04h05)
Algorithm: Implement actual SQL cases using exact §4 fixture seed/runner admission; use managed transactions, actual constraints, controlled COMMIT ACK fault and exact row assertions. No raw env-only live entry. Implement §5.1 atomic actual historical plan revalidation + exact claim import + fixture-only activation CAS, stale/conflict/fault rollback. Freeze exact §5.2 private DB/legacy paths and constructors; real SQL later.
Test: node --check tools/verification/suites/packages/inference/fixture-db.mjs && node --check tools/verification/suites/packages/inference/sql-cases.mjs; actual SQL separately authorized.
Negative: Every §3 SQL discriminator including no second permit or debit, no unsafe release or quota reset. Stale digest/conflict/injected fail after claims before CAS leaves disabled and no partial claim/activation; actual imported receipt collision holds.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T03 | Construct native typed fixture and custody oracle | PLANNER-READY

DEPTH=PATCH

Requires: prior T02 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/ai/inference/test/native/typed-inference.workflow.ts; tools/verification/suites/packages/inference/native-cases.mjs; packages/ai/inference/package.json; tools/verification/package.json; pnpm-lock.yaml
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–4; packages/ai/agent-core/test/mission.workflow.ts; infra/platform/temporal/namespaces.mjs; packages/platform/temporal-runtime/test/qualification.mjs; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); [OPERATOR-QUALIFICATION-CONSTRUCTION §5](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#5-corrective-proof-construction-ir-h04h05)
Algorithm: Use actual native host and in-process admission, exact Run before release signal, fake fetch guarded model, actual SQL ledger, retained history, cancel/restart, cleanup owned only. Use §4 runner contract; no new raw env activation. Implement exact §5.2 native imports, factory and callable case descriptors; preserve separate offline bundle; native NOT RUN.
Test: node --check tools/verification/suites/packages/inference/native-cases.mjs; pnpm exec turbo run build --filter=@offscreen/inference...; bundle fixture offline using existing Worker SDK bundleWorkflowCode with workflowsPath exact fixture; native NOT RUN.
Negative: Wrong/unbound Run no transport; replay and cancellation never duplicate charge, no success before settlement.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T04 | Verify joint fixture custody and deliver proof manifest | PLANNER-READY

DEPTH=PATCH

Requires: prior T03 source receipt; independent readiness and explicit commission before dispatch.
May write: tools/verification/suites/packages/inference/qualify.mjs; tools/verification/suites/packages/inference/qualify.test.mjs; work/changes/open/inference-foundation/2026-11-30--if-e1-16-joint-source-proof/PROOF.md
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–4; actual joined proof scripts; original Agent Worker/DER/API receipts; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); [OPERATOR-QUALIFICATION-CONSTRUCTION §5](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#5-corrective-proof-construction-ir-h04h05)
Algorithm: Implement §4 runner admission, bounded sequential dispatch and owner journal/cleanup; test rejected args, target and ambiguity using fake adapters. Record actual commands, observed source receipts and expected row/history observations; no status inflation. Actual SQL/native and funded runs remain separate authority. No work on other Designs. After all fixture source exists run §5.2 actual import/composition test and full build closure with inert adapters, assert zero resource/credential/transport effects. Verify exact private exports and callable APIs; syntax-only cannot pass.
Test: node --test tools/verification/suites/packages/inference/qualify.test.mjs; node --check each new .mjs fixture/runner; actual SQL/native/funded qualification NOT RUN.; final exact §5.2 build + offline import/composition command (after all fixture files/deps exist); `pnpm exec turbo run build --filter=@offscreen/db... --filter=@offscreen/temporal-runtime... --filter=@offscreen/agent-core... --filter=@offscreen/inference... --filter=@offscreen/inference-custody-cli... && node --test tools/verification/suites/packages/inference/qualify.test.mjs` from repo root
Negative: No PASS from missing receipt, ambiguous cleanup or source-only build. Missing private named export, wrong signature, import-side effect or inert construction access stops source join.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.
