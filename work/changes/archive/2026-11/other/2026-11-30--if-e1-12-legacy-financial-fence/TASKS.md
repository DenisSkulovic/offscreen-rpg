# IF-E1-12 | task queue

Base SHA: `91735187cc082f2e5a52965d0f813fa6bd6aff33`; latest recheck. Change state: READY (dependency-gated); not commissioned. Contract owner [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md); no selected task. T01 → T02 → T03 → T04 → T05 → T06 → T07. Serial only; lockfile and shared build outputs serialized. Cards proposed for independent readiness; none commissioned.

## T01 | Fence ordinary budget and repair entrypoints | PLANNER-READY

DEPTH=PATCH

Requires: 06/07/10 joined; shared lock/migration schema; bounded legacy verifier and fixture producer frozen in LEGACY-CONSTRUCTION §5; independent readiness and explicit commission before dispatch.
May write: packages/story-engine/src/storyteller/legacy-financial-fence.ts; packages/story-engine/src/storyteller/budget.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: budget.ts::lockAllowance, createStorytellerBudget.stop, settleStorytellerAttemptInTransaction; @offscreen/db::acquireTransactionAdvisoryLock; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md); [LEGACY-CONSTRUCTION §2.1](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md#21-frozen-export-and-direct-caller-census-ir-h03)
Algorithm: Implement §1 and budget row §2. First lock and exact singleton check; stop in managed transaction; keep read-only methods and existing legacy behavior. No provider IO. Implement scoped withLegacyFinancialFence and requireLegacyFinancialFence exactly; no mark-only API.
Test: none — T07 and 16.
Negative: Missing/unknown mode or old activation receipt refuses before funding lock; old stop does not reopen.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T02 | Fence Writer strict, compatibility and private transport | PLANNER-READY

DEPTH=PATCH

Requires: prior T01 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/story-engine/src/storyteller/writer-mission-custody.ts; packages/story-engine/src/storyteller/writer-round-private-custody.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: planWriterProviderStepInTransaction; reserveWriterMissionProviderAttempt; markWriterMissionDispatched; finalizeDurableWriterDeliveryInTransaction; writer-round-private-custody.ts planner caller; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md); [LEGACY-CONSTRUCTION §2.1](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md#21-frozen-export-and-direct-caller-census-ir-h03)
Algorithm: Use first-statement common fence before domain lock; strict and compatibility share it. Keep existing strict lock ordering and held result semantics. Preserve exact provider-free behavior on separate legacy authority. Remove exports on two private Writer helpers; preserve exact three planner callers and first lock.
Test: none — T07 and 16.
Negative: Exclusive lane cannot produce a transport plan or private ready result, even with synthetic marker.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T03 | Fence generation and campaign insertion boundaries | PLANNER-READY

DEPTH=PATCH

Requires: prior T02 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/story-engine/src/storyteller/launch-admission.ts; packages/story-engine/src/campaign/action-executions.ts; packages/story-engine/src/campaign/action-execution-controls.ts; packages/story-engine/src/campaign/narrative-intent-settlement.ts; packages/story-engine/src/storyteller/writer-continuation.ts; apps/worker/test/scripted-writer-scene.test.mjs; tools/api-integration/test/wr11-provider-continuation.integration.ts; tools/api-integration/test/wr10b-provider-free-temporal-writer.integration.ts; packages/story-engine/test/writer-continuation-scene.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: admitLaunchWriterMission; createCampaignActionExecutions.advance; createActionExecutionControls; narrative-intent-settlement.ts::settleNarrativeIntentExecution; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md); [LEGACY-CONSTRUCTION §2.1](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md#21-frozen-export-and-direct-caller-census-ir-h03)
Algorithm: Acquire common fence at outer transaction before story/launch lock; continuation inherits outer guard. No new financial lock after domain lock. Preserve exact legacy command receipt and generation semantics. Own continuation/narrative helpers and six existing direct test call sites; scoped first transaction gate and synchronous require before helper mutation.
Test: none — T07 and 16.
Negative: Exclusive refusal rolls back all campaign/admission mutations; no generation/op inserted.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T04 | Fence scripted and fixture grant mutations | PLANNER-READY

DEPTH=PATCH

Requires: prior T03 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/story-engine/src/storyteller/execution.ts; packages/story-engine/src/storyteller/test-synthetic-current-authority.ts; packages/story-engine/src/storyteller/test-revoke-current-owner-grant.ts; tools/api-integration/legacy-engine-tests/story02-task-claim.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: createDrizzleClaimStore.transaction; insertScriptedCustodyAttempt; saveCustodyResultOnAttempt; insertSyntheticCurrentAuthorityForTest; revokeCurrentOwnerGrantUnderFundingLock; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md); [LEGACY-CONSTRUCTION §2.1](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md#21-frozen-export-and-direct-caller-census-ir-h03)
Algorithm: Fence before domain locks in claim adapter; wrap fixture platform/grant creation in one managed transaction; constrain revoke exact account/run/grant. Preserve legacy profile behavior, no synthetic override. Retain scripted exports, require scoped guard before each mutation; update exact story02 direct test, including unbranded/wrong tx/expired scope/exclusive denial.
Test: none — T07 and 16.
Negative: Provider-custody zero amount cannot bypass; wrong grant scope no update.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T05 | Move Chamber financial writes to pinned managed tx | PLANNER-READY

DEPTH=PATCH

Requires: prior T04 source receipt; independent readiness and explicit commission before dispatch.
May write: tools/chamber/package.json; pnpm-lock.yaml; tools/chamber/src/legacy-financial-fence.ts; tools/chamber/src/story-funding.ts; tools/chamber/src/main.ts; tools/chamber/src/live-evaluation-run.ts; tools/chamber/src/memory-evaluation-run.ts; tools/chamber/test/obs00-c-wire-equality.live.test.ts; tools/chamber/test/obs00-l-story-trial.live.test.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: bootstrapLocalStoryFunding; main.ts call; provisionAndPreflightLiveEvaluation; enableSingleLiveAttempt; closeSingleLiveAttempt; provisionMemoryEvaluation; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md).
Algorithm: Apply §3 exactly, including direct pinned Drizzle manifest dependency under lock. Convert existing parameterized statements to tagged sql on managed tx; preserve all predicates and row counts, move every bootstrap consumer to Database input. No pooled BEGIN/COMMIT and no provider IO inside tx.
Test: none — source compile T07; 16 actual SQL.
Negative: Bootstrap never overwrites generic reserve; refused mode no INSERT/UPDATE; rollback on second write.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T06 | Fence lab grant raw transaction | PLANNER-READY

DEPTH=PATCH

Requires: prior T05 source receipt; independent readiness and explicit commission before dispatch.
May write: scripts/repo-tools/testlab-grant-store.mjs; scripts/repo-tools/testlab-grant-store.test.mjs; scripts/repo-tools/testlab-funding.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: ensureTestlabGrant::deps.withTransaction; testlabGrantAdvisoryLockKeys; mock SQL responders; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md).
Algorithm: Apply §3 raw pg gate first, before per-suite lock; retain existing return semantics and scoped grant writes. Extend mocks for pristine allowed/absent/exclusive.
Test: repo root: node --test scripts/repo-tools/testlab-grant-store.test.mjs scripts/repo-tools/testlab-funding.test.mjs.
Negative: No writes on exclusive/past activation/missing singleton; no alternative lock namespace.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T07 | Prove source fences and cutover refusal | PLANNER-READY

DEPTH=PATCH

Requires: prior T06 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/commerce/usage-custody/src/legacy-cutover.ts; packages/commerce/usage-custody/test/legacy-cutover.test.ts; packages/story-engine/test/legacy-financial-fence.test.mjs
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: LEGACY-CONSTRUCTION §4; CUSTODY-CONSTRUCTION §2; actual legacy funding.ts and writer-mission-custody.ts; [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md); [LEGACY-CONSTRUCTION §2.1](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md#21-frozen-export-and-direct-caller-census-ir-h03); LEGACY-CONSTRUCTION §6
Algorithm: Build deterministic bounded cutover validation and exact digest recheck with trusted positive evidence port. Implement only the frozen source verifier and fixture-only positive producer contract; real provenance acquisition remains an activation-owner gate, never implement arbitrary assertion. Add source tests for gate ordering and read-only plan/refusal. Assert private exports absent, exact scoped helper refusal, gate before domain locks and Chamber rollback assigned SQL. Run direct story02 test in addition to existing checks. Freeze exact private digestLegacyRow/createLegacyFactVerifier/planLegacyCutover(tx,verifier) and plan/hash fields, read-only no activation.
Test: repo root: pnpm exec turbo run build --filter=@offscreen/story-engine... --filter=@offscreen/usage-custody... --filter=@offscreen/chamber...; node --test packages/story-engine/test/legacy-financial-fence.test.mjs; pnpm --filter @offscreen/usage-custody test.; node --test tools/api-integration/legacy-engine-tests/story02-task-claim.test.mjs (pure direct mock; no DB integration)
Negative: Marker-only/zero-cost/provider-custody/unknown issuer/duplicate claim/missing dispatch time refuse; actual legacy liabilities not released.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.
