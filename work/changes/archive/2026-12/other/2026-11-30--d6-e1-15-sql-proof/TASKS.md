# D6-E1-15 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status residual H06 CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-14. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Build real migration/outbox/constraint discriminators | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-14; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/sql-schema-outbox.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A2/A3; SCHEMA §1 declarations incl fixture status pair; CONSTRUCTION §§1,8; predecessor database.mjs and composition.mjs.

Algorithm: Construct run(ctx) actual migration/catalog/outbox checks: canonical D06 relations only and fixture status pair checks, real bytea/v7 roundtrip, bound-zero/paired-null/crossed-scope negatives in rolled-back tx, competing claims and expired/reclaimed ACK/defer, admission rollback and legacy preserved.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Actual affected rows and constraints, owner status evidence null/pair shape, no fake D04 or unrelated migration.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Build real dispatch/bind/ACK race discriminators | H06 RESIDUAL CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/sql-dispatch.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §3.1 dispatch/evidence ABI; §§5.2–5.2.1 fault controller and SQL-only route; QUALIFICATION §2 A3; predecessor composition.mjs and server dispatch exports.

Algorithm: Construct run(ctx) real managed SQL proof for issued Negative vs arbitrary snapshot/copy/crossed notice/stale negative; zero-positive race, sticky verification, unknown reservation/bind commits via real postcommit suppression, active/inactive park, lease ACK and actual durable counters. Use ctx.sqlRoute and one chosen shaped Run per operation; same ctx.custody dispatch/book, gate via ctx.sqlActivity with exact pending then bound origin. SQL shaped evidence only, not native claim.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No unauthorized permit on arbitrary snapshot, crossed notice or stale negative; actual row/owner version/ACK and effect count.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build real effect/delivery/publication discriminators | H06 RESIDUAL CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/sql-custody.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-publication.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-suite.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 status/PriorRead/publication; CONSTRUCTION §§2.1,2.2,4.2,5.2–5.2.1; QUALIFICATION §2 A4/A5; predecessor composition/faults and owner hook.

Algorithm: Construct run(ctx) SQL status exact replay vs same-phase wrong evidence; settled-but-unpresented read negative, exact original receipt and phase-changing lost freeze/result ACK. Actual wrapped CustodyRefusal and safe classification. Real after-scene-insert rollback and postcommit ACK loss; exact history/provenance/disclosure and pub lane survives observation expiry, stale permit/exhaustion/unknown, crossed same choice key. Use ctx.sqlActivity for all nine actual methods on the same custody; exact historical ResultRef and all eight one-field crossings plus absent origin, current disclosure negative separate; assert no wrapper-only refusal and unchanged actual rows. Assemble ordered SQL suite.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Actual primary rows/counters and unchanged owner receipt; no new scene/effect, forged refusal and revoked receipt denial; no mocked rollback.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
