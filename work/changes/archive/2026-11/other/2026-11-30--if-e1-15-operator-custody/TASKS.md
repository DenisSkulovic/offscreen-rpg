# IF-E1-15 | task queue

Base SHA: `91735187cc082f2e5a52965d0f813fa6bd6aff33`; latest recheck. Change state: READY (dependency-gated); not commissioned. Contract owner [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); no selected task. T01 → T02 → T03 → T04. Serial only; lockfile and shared build outputs serialized. Cards proposed for independent readiness; none commissioned.

## T01 | Protected target parsing and session identity | PLANNER-READY

DEPTH=PATCH

Requires: 07/11/12/14 joined; protected target/role/approval contract §1.1; independent readiness and explicit commission before dispatch.
May write: tools/inference-custody/package.json; tools/inference-custody/tsconfig.json; tools/inference-custody/src/target.ts; pnpm-lock.yaml
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §1; tools/db-operations/src/target.ts::parseTarget; packages/db/src/database.ts::createDatabase; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md); [§1.2](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#12-transaction-entry-target-and-role-enforcement-ir-h01-if-e1-07t02-owns); custody contracts.ts/storage.ts
Algorithm: Implement strict bounded private file, explicit loopback/role/database, no ambient credentials/actor; managed db factory and role proof. No live connection in test. Apply §1.1 exactly. Consume exact 07 ProtectedTargetIdentity and operator role config; actual checking remains storage.ts, no independent bypass.
Test: none — T04.
Negative: Wrong role/db, symlink, permission, environment override, arbitrary target deny before mutation.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T02 | Implement protected grant binding and operator scope | PLANNER-READY

DEPTH=PATCH

Requires: prior T01 source receipt; independent readiness and explicit commission before dispatch.
May write: packages/commerce/usage-custody/src/operator.ts; packages/commerce/usage-custody/src/index.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §1; CUSTODY-SCHEMA §2; scope-policies.ts; recovery.ts; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md ); OPERATOR-QUALIFICATION-CONSTRUCTION §§1.1–1.2; authority.ts::verifyIssuedGrantApproval
Algorithm: Implement exact current grant binding under common lock and operator role, immutable expiry/approval, exact duplicate read. Separate operator and runtime ports. No grant creation/topup/enable. Verify exact §1.1 grant-issued approval. Use shared 07 approval helper on actual persisted issuer/grant, and fixed operator factory role. Export exact createUsageCustodyOperator factory signature from custody §6, no IO at construction.
Test: none — T04 and 16.
Negative: Unowned or expired grant, wrong payer/purpose/approval, conflicting duplicate refuse.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T03 | Compose private CLI and bounded claimed lookup | PLANNER-READY

DEPTH=PATCH

Requires: prior T02 source receipt; independent readiness and explicit commission before dispatch.
May write: tools/inference-custody/src/cli.ts; tools/inference-custody/src/native-evidence.ts; packages/ai/inference/src/operator-lookup.ts; packages/ai/inference/package.json
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §1; recovery.ts::reconcileClaimedAttempt; pinned Temporal Client; normalizeGenerationLookup; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md).
Algorithm: Strict command routing inspect/publish/bind/close/reconcile, native exact terminal proof or DB deadline; no arbitrary external ID. Private exact claimed GET through trusted operator port, bounded response, no retry; no paid lookup in construction. No enable command.
Test: none — T04.
Negative: Forged actor/Run/latest-run/receipt ID cannot mutate; missing positive lookup authority refuses.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.

## T04 | Prove protected CLI admission and isolation | PLANNER-READY

DEPTH=PATCH

Requires: prior T03 source receipt; independent readiness and explicit commission before dispatch.
May write: tools/inference-custody/test/operator.test.mjs; packages/commerce/usage-custody/test/operator.test.ts
Must not write: unassigned paths or other Changes, live environment/config, historical migrations.
Read: OPERATOR-QUALIFICATION-CONSTRUCTION §1; target.ts; operator.ts; native-evidence.ts; cli.ts; [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md ); OPERATOR-QUALIFICATION-CONSTRUCTION §§1.1–1.2
Algorithm: Inject fake clients and scoped session evidence. Wrong role/db/owner/expiry, duplicate/conflict, no provider key/GET on denied request, bounded static output, close resource on failure. No SQL proof from fake. Assert incorrect OID/role/method and excess effective rights fail shared storage gate; approval alteration denies; fixture mocks not real SQL.
Test: repo root: pnpm exec turbo run build --filter=@offscreen/inference-custody-cli... && pnpm --filter @offscreen/inference-custody-cli test && pnpm --filter @offscreen/usage-custody test.
Negative: Runtime cannot invoke operator method; operator cannot dispatch; no command changes lane mode.
Stop: unresolved authority, ABI, source or proof contradiction; no design decision or new live operation by executor.
Receipt: actual diff, postcondition, assigned check and real exit or NOT RUN, negative result, any contradiction.
