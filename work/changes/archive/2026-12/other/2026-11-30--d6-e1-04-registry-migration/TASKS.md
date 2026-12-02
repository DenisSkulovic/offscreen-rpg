# D6-E1-04 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status READY (dependency-gated) per pass 01; commission separate. Predecessors: D6-E1-03. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Register the exact three declarations | READY (dependency-gated)

DEPTH=PATCH

Requires: D6-E1-03; actual verified integration reference and assigned commission.

May write: `tools/db-migrations/src/registry/story-execution.ts`; `tools/db-migrations/src/registry/index.ts`; `tools/db-migrations/package.json`; `pnpm-lock.yaml` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: tools/db-migrations/src/registry/index.ts; tools/db-migrations/src/registry/outbox.ts; tools/db-migrations/package.json; SCHEMA §4; CONSTRUCTION §1 registry paragraph.

Algorithm: Add declaration-only named exports and workspace dependency. Refresh current serialized integration journal and importer without replacing adjacent package changes. No fixture or external FK.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Registry adds exactly three D06 relations, no prior schema changes.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Generate and verify additive migration | READY (dependency-gated)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/db/migrations/<new generated SQL and terminal snapshot>`; `packages/db/migrations/meta/_journal.json` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: tools/db-migrations/drizzle.config.ts; tools/db-migrations/scripts/check-history.mjs; tools/db-migrations/scripts/check-schema.mjs; tools/db-migrations/scripts/review-change.mjs; SCHEMA §1 + §4.

Algorithm: After build, use actual current ledger generate once; accept only new three tables, named checks/FKs/indexes, no historical rewrite. Inspect actual generated C collation/bytea/native identity/nullable CHECK and snapshot. No-op check-schema. Review commit against verified integration predecessor; if unexpected DDL, stop not hand-fix historical output.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/db-migrations... --force; pnpm --filter @offscreen/db-migrations check:history; pnpm --filter @offscreen/db-migrations generate; pnpm --filter @offscreen/db-migrations check:schema; pnpm --filter @offscreen/db-migrations test; after commit pnpm --filter @offscreen/db-migrations review:change -- --base <verified predecessor SHA>.

Negative discriminator: No drop/alter existing table or fixture relation, previous history byte-identical; exact bound-zero CHECK/FK and C types generated.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
