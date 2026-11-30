# D6-E1-03 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status READY (dependency-gated) per pass 01; commission separate. Predecessors: D6-E1-01. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Column codecs and execution table | READY (dependency-gated)

DEPTH=PATCH

Requires: D6-E1-01; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/persistence/columns.ts`; `packages/domain/story-execution/src/persistence/execution.ts`; `packages/domain/story-execution/src/persistence/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §1 notation + execution columns/checks; CONSTRUCTION §1 persistence paragraph; packages/outbox/src/schema.ts::outbox.

Algorithm: Implement bytea/C-collated text, UUID domains, pair/finite checks, DB timestamp precision, exact execution columns, unique route/scope triple and due index. Bound requires count>0/ID/time and sticky matching positive candidate; zero positive requires parked. Use explicit IS NULL/NOT NULL predicates.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Bound-zero or missing reservation, native nil, local v7, SQL UNKNOWN nullable loopholes invalid. No destructive GC.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Scoped invocation and delivery tables | READY (dependency-gated)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/persistence/invocation.ts`; `packages/domain/story-execution/src/persistence/delivery.ts`; `packages/domain/story-execution/src/persistence/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §1 invocation/delivery column and constraint paragraphs; CONSTRUCTION §1 persistence paragraph; packages/domain/story-execution/src/persistence/execution.ts::storyExecution.

Algorithm: Implement exact scoped composite FK, immutable logical uniqueness, ordinal/capability pair and monotonic paired fields. Named declaration exports only; no fixture/D04 FKs or publication ledger.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/story-execution... && pnpm --filter @offscreen/story-execution typecheck; real DDL proof 04/15.

Negative discriminator: Crossed mission/Run, duplicate ordinal/Activity/owner receipt, non-completed result or incomplete chain refused.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
