# D6-E1-14 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status residual H06 CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-04, D6-E1-06, D6-E1-11, D6-E1-13. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Implement exact protected manifest and exclusive proof lease | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-04, D6-E1-06, D6-E1-11, D6-E1-13; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/target.mjs`; `apps/agent-worker/test/story-execution-fixture/journal.mjs`; `apps/agent-worker/test/story-execution-target.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§6,6.1 manifest/forward algorithm; infra/platform/common/commands.mjs::assertPlatformTarget; infra/platform/common/profile.mjs::readPlatformProfile; infra/platform/observability/forward.mjs fixed argv; infra/platform/temporal/namespaces.mjs::createQualificationNamespace.

Algorithm: Validate strict manifest/authorization and protected files, exact Linux proc PID/UID/start ticks/exe/argv/network namespace/socket inode/loopback listener, same explicit kubeconfig for target/service/namespace checks. Atomic stable DB identity claim and journal before mutations; SQL-only no native. Refuse ambiguous existing forward; do not start/kill it. Journal fresh namespace only after read-only preflight and authorized identity lease.

Test / source gate: pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-target.test.mjs

Negative discriminator: Wrong PID reuse/argv/context/service/listener/kubeconfig or missing explicit grants/native auth refuses before mutation; no port reachability shortcut.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement guarded PostgreSQL migration/setup and effective grants | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/database.mjs`; `apps/agent-worker/test/story-execution-db-target.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §6.2 explicit grants/setup; packages/db/src/migrate.ts::applyMigrations; packages/db/src/config.ts; packages/db/test/database.integration.ts.

Algorithm: Preflight actual DB identity/role/lease and fresh DB, only fixed disposable authorization permits migration, fixture DDL and exact fixed grants; verify effective permissions incl PUBLIC and ownership/membership, UTF8, instance identities and no other borrowers. No role creation/repair; refuse partial setup. Max4 managed pool/queue8.

Test / source gate: pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-db-target.test.mjs

Negative discriminator: Wrong identity/role/inherited privileges or missing authority no migration/grant/effect; no ordinary tenant.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Compose fixed fixture, actual host and tracked shutdown | H06 RESIDUAL CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/composition.mjs`; `apps/agent-worker/test/story-execution-fixture/faults.mjs`; `apps/agent-worker/src/workloads/narrative/host.ts`; `apps/agent-worker/test/story-execution-qualification.mjs`; `apps/agent-worker/test/story-execution-host.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§5.2–5.2.2 fault/controller and SQL-only origin ABI,5.3 Run custody,7.2 host handoff; predecessor owner-publication.mjs hook; packages/platform/temporal-runtime/src/host.ts::startWorker,stopWorker,close; predecessor build-bundle.ts verifier.

Algorithm: Implement test-only composition, actual DB wrapper with scenario-local ordinal, earlier synchronous rollback hook and actual Activity/start barriers, fixed normal host and separate proof-only generation using verified artifacts. Journal all starts and actual remote terminal cleanup with exact inventory and deadline, track real local borrowers. Runner fixed suite entry, no automatic native execution. Implement the fixed SQL route, sqlActivity invocation-local origin and eight one-field crossings in §5.2.1 on the same custody; remove beforeStart, implement exact one-shot observeBound substitution §5.2.2 only in test wrapper. No origin switch in host.ts or earlier runtime.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/agent-worker... --force && pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-target.test.mjs test/story-execution-db-target.test.mjs test/story-execution-host.test.mjs

Negative discriminator: Actual rollback vs postcommit suppression distinct; wrong coordinate cannot arm/consume; wrong artifact/overlap refuses; unknown remote Run leaves unresolved lease even if local stopped. Offline origin concurrency/missing scope/one-field and exact injected observe match/forwarding negatives per §§5.2.1–5.2.2.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
