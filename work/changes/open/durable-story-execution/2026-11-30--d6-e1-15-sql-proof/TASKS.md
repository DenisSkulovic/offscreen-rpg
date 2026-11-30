# D6-E1-15 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-14. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Build real migration/outbox/constraint discriminators | PROPOSED

DEPTH=PATCH

Requires: D6-E1-14; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/sql-schema-outbox.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A2/A3 constraint row; SCHEMA §1 constraints and §3 step1; packages/db/test/database.integration.ts (precedent); tools/db-migrations/scripts/check-schema.mjs.

Algorithm: Use actual applied registry and fixture DDL, check pg_attribute/collation/index/FK/check/catalog and bytea/native v7 round-trip; attempt invalid bound-zero/reservation/paired-null/crossed-scope inserts inside rolled back managed tx; real competing claimants and stale expiry/reclaim ACK/defer, legacy unaffected and admission rollback. Observe actual affected row counts and unchanged prior data.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No fixture in registry, invalid rows fail constraints, stale ACK zero; old enqueue/relay behavior retained.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Build real dispatch/bind/ACK race discriminators | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/sql-dispatch.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A3; RECOVERY §2; SCHEMA §3 steps2–4; CONSTRUCTION §5 fault controller.

Algorithm: Use real primary transactions and controlled independent borrowers; zero-count/zero-snapshot positive racing reservation, stale negative, accepted/unknown commit loss, exact candidate compare, inactive park, missing/corrupt no ACK, deadlines/terminal fence, lease stale. Inspect durable state/version/count/owner and effects, actual receipt counts, no recovered local send permit. Simulate only native observations at SQL tier; A6 actual native separately.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No bind from zero; no second authorized Run; expired/unavailable park and exact current ACK; stale terminal/running cannot clear fence.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build real effect/delivery/publication discriminators | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/sql-custody.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-publication.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-suite.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A4/A5; SCHEMA §3 steps5–6; CONTRACT §3 publication ordering; CONSTRUCTION §5 fault controller.

Algorithm: Use actual owner rows/transactions and test-only shaped native origins, overlap same logical invocation, suppress postcommit receipt, crossed observation, revoke before present, pending/non-success no result. Rollback inside actual publication after scene insert, suppress caller ACK after actual commit; later head same receipt/version, exact valid wrong native origin/namespace/type/activity and revoke/epoch reach provenance branch, receipt-only absent/stale recovery permit no mutation. Verify scene/head/outbox counts and unchanged original receipt. Crossed base with same continue.v1 key. SQL suite runs explicit ordered scenarios, fresh isolated IDs in admitted DB, no teardown delete.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No duplicate effect/publication, wrong context not historical success, no partial head/scene or synthesized receipt; test exact shape reaches intended gate.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
