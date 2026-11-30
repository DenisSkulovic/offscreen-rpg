# D6-E1-05 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-01, D6-E1-02. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Wire private package dependencies and fixture declarations | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-01, D6-E1-02; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/package.json`; `pnpm-lock.yaml`; `apps/agent-worker/test/story-execution-fixture/schema.mjs`; `apps/agent-worker/test/story-execution-fixture/fixture-schema.sql` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: apps/agent-worker/package.json; SCHEMA §1 fixture-only table paragraph; CONTRACT §3 StatusEvidence; CONSTRUCTION §8.

Algorithm: Declare six fixture relations including paired status_evidence_bytes/sha, null iff admitted and retained after publication; exact fixture DDL, named PK/UQ/FKs/checks and byte limits. Add exact app deps from CONSTRUCTION §5, no registry linkage or ordinary app activation.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Same-phase different evidence cannot be represented as exact replay; status evidence pair shape enforced, canonical three D06 tables unchanged.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact opening and choice admission | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/admission.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/outbox/src/enqueue.ts::enqueue; SCHEMA §1 fixture-only admission; CONTRACT §2 Capture; CONSTRUCTION §8.

Algorithm: Validate exact captured admission and owner/campaign/base/view/epoch; lock original owner/campaign/operation, replay exact bytes before frontier, refuse changed or consumed choice/base. Initial operation version1 with paired null status evidence, stage fence0 and one notice same tx. No later refusal-class import before 07.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Rollback leaves no op/notice, wrong base same key refuses, status evidence starts null.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
