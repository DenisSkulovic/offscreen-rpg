# IF-E1-14 | task queue

Base SHA: `91735187cc082f2e5a52965d0f813fa6bd6aff33`; latest recheck. Change state: READY (dependency-gated); not commissioned. Contract owner [GUARD-CONSTRUCTION.md](../../../../open/inference-foundation/GUARD-CONSTRUCTION.md); no selected task. T01 → T02 → T03 → T04. Serial only; lockfile and shared build outputs serialized. Cards proposed for independent readiness; none commissioned.

## T01 | Freeze Node import and guarded custody ABI | PLANNER-READY

DEPTH=PATCH

Requires: 04/05/09/10/11/13 joined; ABI synchronization and lockfile serialized; independent readiness and explicit commission before dispatch.
May write: packages/ai/inference/package.json; packages/ai/inference/src/guard-contract.ts; pnpm-lock.yaml
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: GUARD-CONSTRUCTION §1; CUSTODY-CONSTRUCTION §§1,3–6; packages/ai/inference/src/index.ts; existing pinned Agent Core package.json; [GUARD-CONSTRUCTION.md](../../../../open/inference-foundation/GUARD-CONSTRUCTION.md); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Add exact direct deps; type port from actual joined custody factory, map StoredResult and sanitized evidence as §1. Compile CJS/ESM import. No raw transport export. Carry sourceDigest in ResolvedInvocation; use exact frozen receipt predicates.
Test: none — T04 compile.
Negative: Wrong receipt/result type or missing required facts cannot be coerced into success.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T02 | Extract trusted native binding and monotonic deadline | PLANNER-READY

DEPTH=PATCH

Requires: prior T01 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/ai/inference/src/activity-binding.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: GUARD-CONSTRUCTION §2; apps/agent-worker/src/admission.ts::verifyNamespace; installed @temporalio/activity Context.info (owner pin archive); [GUARD-CONSTRUCTION.md](../../../../open/inference-foundation/GUARD-CONSTRUCTION.md).
Algorithm: Implement exact context checks, conservative time budget and combined cancel signal cleanup. UUID only from trusted verified config, not raw options. Return static refusal on skew/unbound.
Test: none — T04.
Negative: Wrong native identity, timeout, local Activity, missing namespace evidence, deadline or excessive skew => no effect.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T03 | Implement guarded provider and plugin composition | PLANNER-READY

DEPTH=PATCH

Requires: prior T02 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/ai/inference/src/guarded-model.ts; packages/ai/inference/src/plugin.ts; packages/ai/inference/src/index.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: GUARD-CONSTRUCTION §§1–3; wire.ts; providers/openrouter/transport.ts and normalize.ts; synthetic.ts::createSyntheticPlugin; [GUARD-CONSTRUCTION.md](../../../../open/inference-foundation/GUARD-CONSTRUCTION.md); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02); GUARD-CONSTRUCTION §3.1
Algorithm: Implement full ordered one-use guard, nonqueued gate, exact wire/receipt, postcommit unknown settlement, reconstruct V4 only from delivered stored result. Pin model and refuse unsupported provider methods/download; private fake transport composition only. No new app deployment. Enforce registry digest/system message before reserve and revalidate stored result before SDK delivery, including replay. Add private named createFixtureGuardedPlugin with exact FixtureGuardConfig and no IO at construction; root does not export fixture.
Test: none — T04.
Negative: No POST without confirmed permit or after cancel/ambiguous commit; no content before settlement; unknown remains held.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T04 | Prove guard and actual plugin discriminators | PLANNER-READY

DEPTH=PATCH

Requires: prior T03 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/ai/inference/test/guarded-model.test.mjs; packages/ai/inference/test/plugin.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: GUARD-CONSTRUCTION §4; guarded-model.ts; activity-binding.ts; plugin.ts; [GUARD-CONSTRUCTION.md](../../../../open/inference-foundation/GUARD-CONSTRUCTION.md); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Use actual pinned plugin interface and structural fake custody/clock/fetch; exact ordered observations, fake transport count, strict mapping, replay, deadline, cancellation, unknown, raw canary and refusal negatives. Do not claim native/SQL proof. Changed digest/instructions and invalid ID/args/terminal shape never reach subsequent model/tool effect. Verify actual private named factory constructor with inert adapters and missing dependency refusal.
Test: repo root: pnpm exec turbo run build --filter=@offscreen/inference... && pnpm --filter @offscreen/inference test.
Negative: All unsupported/binding/permission failure cases no POST; all non-delivered no content.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.
