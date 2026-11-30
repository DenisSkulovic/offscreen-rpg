# D6-E1-05 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-01, D6-E1-02. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Wire private package dependencies and fixture declarations | PROPOSED

DEPTH=PATCH

Requires: D6-E1-01, D6-E1-02; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/package.json`; `pnpm-lock.yaml`; `apps/agent-worker/test/story-execution-fixture/schema.mjs`; `apps/agent-worker/test/story-execution-fixture/fixture-schema.sql` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: apps/agent-worker/package.json; packages/db/src/transaction/types.ts; SCHEMA §1 fixture-only table paragraph; CONSTRUCTION §§2,5 fixture dependencies/DDL and §8.

Algorithm: Add exact direct DB/outbox/story-execution/Drizzle and pg dev dependencies; do not modify main/config/synthetic build. Declare six fixture tables with exact named PK/UQ/FKs/shape checks, SQL install file for disposable target, no registry linkage. No raw runtime DB client outside managed API.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No fixture owner tables in canonical migration; no test-only authority reachable by default Worker.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact opening and choice admission | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/admission.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/outbox/src/enqueue.ts::enqueue; SCHEMA §1 fixture-only admission; CONTRACT §2 Capture; CONSTRUCTION §2 fixture paragraph and §8.

Algorithm: Within one existing managed tx validate canonical capture; lock owner then existing or newly created campaign; exact replay prior operation capture first; new opening only head0/null base, continuation exact current scene/offer/view/epoch and active slot free. Reserve stage ID/fence0 and one notice=op ID/topic. Reject crossed or consumed base before enqueue. No external I/O.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Same key same bytes replays; changed capture, stale/crossed scene with same continue.v1, revoked grant and rollback produce no new operation/notice.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
