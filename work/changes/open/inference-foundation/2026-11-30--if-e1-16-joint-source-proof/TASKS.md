# IF-E1-16 | task queue

Base SHA: `91735187cc082f2e5a52965d0f813fa6bd6aff33`; latest recheck. Proposed draft. Contract owner [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md); no selected task. T01 → T02 → T03 → T04. Serial only; lockfile and shared build outputs serialized. Cards remain **PLANNER-BLOCKED** until exact remaining contracts and cross-packet proof finalized.

## T01 | Prove exact joined source closure | PLANNER-BLOCKED

DEPTH=PATCH

Requires: 01–15 joined; exact disposable runner and seed contract planner-held; complete planner freeze before any dispatch.
May write: packages/ai/inference/test/contract-closure.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–3; CORE-CONSTRUCTION; WIRE-CONSTRUCTION; CUSTODY-CONSTRUCTION; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md).
Algorithm: Add actual import/ABI and exact fixture schema comparison; prove original MissionV1 unaffected, provider-free tests only. Run assigned compiled closure checks and migration source checks.
Test: Commands in §2, exact package scripts; native NOT RUN.
Negative: No incompatible schema/tool/pin or Workflow import of Node package.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T02 | Construct disposable SQL custody cases | PLANNER-BLOCKED

DEPTH=PATCH

Requires: prior T01 source receipt; complete planner freeze before any dispatch.
May write: packages/commerce/usage-custody/test/custody.integration.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–3; packages/db/test/database.integration.ts; actual schema and custody factory; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md).
Algorithm: Implement actual SQL cases only after exact fixture seed/runner admission frozen; use managed transactions, actual constraints, controlled COMMIT ACK fault and exact row assertions. No raw env-only live entry.
Test: Source compile only; actual SQL separately authorized.
Negative: Every §3 SQL discriminator including no second permit or debit, no unsafe release or quota reset.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T03 | Construct native typed fixture and custody oracle | PLANNER-BLOCKED

DEPTH=PATCH

Requires: prior T02 source receipt; complete planner freeze before any dispatch.
May write: packages/ai/inference/test/native/typed-inference.workflow.ts; packages/ai/inference/test/native/qualification.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–3; packages/ai/agent-core/test/mission.workflow.ts; infra/platform/temporal/namespaces.mjs; packages/platform/temporal-runtime/test/qualification.mjs; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md).
Algorithm: Use actual native host and in-process admission, exact Run before release signal, fake fetch guarded model, actual SQL ledger, retained history, cancel/restart, cleanup owned only. Await precise runner contract; no new raw env activation.
Test: Source compile only; native NOT RUN.
Negative: Wrong/unbound Run no transport; replay and cancellation never duplicate charge, no success before settlement.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T04 | Verify joint fixture custody and deliver proof manifest | PLANNER-BLOCKED

DEPTH=PATCH

Requires: prior T03 source receipt; complete planner freeze before any dispatch.
May write: work/changes/open/inference-foundation/2026-11-30--if-e1-16-joint-source-proof/PROOF.md
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §§2–3; actual joined proof scripts; original Agent Worker/DER/API receipts; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md).
Algorithm: Record actual commands, observed source receipts, exact independent fixture admissions and all expected row/history observations; no status inflation. Actual SQL/native and funded runs remain separate authority. No work on other Designs.
Test: Source checks only; all native/funded qualification NOT RUN.
Negative: No PASS from missing receipt, ambiguous cleanup or source-only build.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.
