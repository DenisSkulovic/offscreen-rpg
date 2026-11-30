# D6-E1-14 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-04, D6-E1-06, D6-E1-11, D6-E1-13. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Implement exact protected manifest and exclusive proof lease | PROPOSED

DEPTH=PATCH

Requires: D6-E1-04, D6-E1-06, D6-E1-11, D6-E1-13; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/target.mjs`; `apps/agent-worker/test/story-execution-fixture/journal.mjs`; `apps/agent-worker/test/story-execution-target.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: infra/platform/common/commands.mjs::assertPlatformTarget; infra/verification/smoke/temporal/qualify.mjs::validateCustodyPath,openCustodyJournal,main; infra/platform/temporal/namespaces.mjs::createQualificationNamespace,assertQualificationNamespaceAdmission; QUALIFICATION §1 target setup; CONSTRUCTION §§5–6 manifest/lease.

Algorithm: Validate explicit clean SHA/run/suite/authorization; owner-only private manifest and secret files, actual loopback dev target/forward and expected DB system identity/roles. Claim a stable machine-local database identity record atomically (exclusive mkdir/create, never reclaim or reuse); verify owner/PID/start ticks, actual identity and no other suite borrowers. Retain unresolved claim across process death. Bounded durable safe journal creation/intent/result and final unresolved state. Native suite creates fresh exact namespace once, retains admission object; SQL suite no namespace creation. No secret output.

Test / source gate: pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-target.test.mjs

Negative discriminator: Wrong target, preexisting or ambiguous namespace, invalid/foreign lease, dirty/wrong SHA, unsafe path, missing permission refuse before effect. Unit tests use fake read-only target adapters, not native.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement guarded PostgreSQL migration/setup and effective grants | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/database.mjs`; `apps/agent-worker/test/story-execution-db-target.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/db/src/migrate.ts::applyMigrations; packages/db/src/config.ts::readDatabaseConfig; packages/db/test/database.integration.ts (loopback guard); QUALIFICATION §1 role and DB identity; CONSTRUCTION §6 database setup.

Algorithm: Read actual loopback DB/role/instance/catalog identities using separate protected migration/runtime config, ensure dedicated fresh empty DB, distinct OIDs and exact PostgreSQL pin. Apply actual migration folder only with explicit disposable admission; install fixture DDL separately; recheck exact effective runtime DML and no unrelated authority/DDL/owner, membership/PUBLIC. No role creation/escalation. Runtime role grants may be provisioned by authorized owner/migration role as fixed allowlist only in admitted disposable DB (see manifest/setup contract), verify before effects. Max4 managed pool/queue8.

Test / source gate: pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-db-target.test.mjs

Negative discriminator: Wrong role/system/database/instance/privilege, occupied DB, role grants broader or missing, partial setup fails; no reset, drop, automatic provision. Unit tests refuse without native writes.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Compose fixed fixture, actual host and tracked shutdown | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/composition.mjs`; `apps/agent-worker/test/story-execution-fixture/faults.mjs`; `apps/agent-worker/src/workloads/narrative/host.ts`; `apps/agent-worker/test/story-execution-qualification.mjs`; `apps/agent-worker/test/story-execution-host.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/platform/temporal-runtime/src/host.ts::openTemporalHost,startWorker,stopWorker,close; packages/platform/temporal-runtime/src/client.ts::createClientConnection; CONSTRUCTION §5 host/fault paragraph; QUALIFICATION §1 suite ceilings and teardown; apps/agent-worker/src/runtime/daemon.ts::createDaemon (contrast).

Algorithm: Local explicit runner composes actual authority, custody, native transport and worker profile after validated target/role/bundle. Use one native host generation and separate owned client, strict reverify on replacement. Install only test-only one-shot barriers (before/after real tx commit and accepted RPC/Activity response), actual counts; no production hooks. Track all async borrowers, drain latch, bounded cleanup observation, no close while unsettled. SQL suite composition omits native. Runner selects bounded suites; scenario modules supplied 15/16; no automatic native invocation in ordinary test glob.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/agent-worker... --force && pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-target.test.mjs test/story-execution-db-target.test.mjs test/story-execution-host.test.mjs

Negative discriminator: Missing/invalid admission/authority/bundle refuses; unsettled RPC/worker prevents claimed quiescence/replacement and lease release; no borrowed process kill. Injected offline tests not native proof.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
