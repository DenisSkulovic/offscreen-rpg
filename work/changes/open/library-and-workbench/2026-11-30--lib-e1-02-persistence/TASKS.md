# LIB-E1-02 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-01. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Declare scopes, collections, history and mounts | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/persistence/schema.ts`, `packages/domain/library/src/persistence/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §2,2.1; SCHEMA §3; CONSTRUCTION §2; tools/db-migrations/src/registry/story.ts.

Algorithm: Create exact scope/collection/root/member slot/member version/release/attachment set/attachment/grant tables. Scoped FKs and root-parent checks; C collation, ordinal and immutable selection. Export declarations only; no runtime owner link.

Test / source gate: Source gate; T04 validates generated schema.

Negative discriminator: No current head, source copy, fictitious external FK, delete cascade or missing composite target.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Declare private and preparation/budget relations | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/persistence/schema.ts`, `packages/domain/library/src/persistence/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §§2,4,5,6; CONSTRUCTION §§2–3; CONTRACT §§4–5.

Algorithm: Declare stage, mutation, artifact version, active artifact, seal, preparation, adoption, opening preparation, reference preparation, fixture budget, budget charge. Exact immutable IDs, pending partial unique and scoped active joins, attempt limits and row caps. Use bounded JSONB only for exact typed tuples. Preserve original reservation and namespace FK.

Test / source gate: Source gate; T04 validates generated schema.

Negative discriminator: No fixture owner/campaign tables, no pointer-only authorization, no refund/deletion mechanism.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Add explicit migration registry partition | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `tools/db-migrations/src/registry/library.ts`, `tools/db-migrations/src/registry/index.ts`, `tools/db-migrations/package.json`, `tools/db-migrations/test/schema-registry-identity.test.ts`, `pnpm-lock.yaml`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: tools/db-migrations/src/registry/index.ts; tools/db-migrations/src/registry/story.ts; tools/db-migrations/test/schema-registry-identity.test.ts::assertRegistry,partitions; tools/db-migrations/package.json; CONSTRUCTION §2.

Algorithm: Add workspace library dependency and exact 20 declaration exports from ./persistence. Include library partition in identity inventory and in negative tests whose manually listed partition arrays must now retain library when testing auth omissions. Assert source table object identity by exact named export; baseline digest and legacy declarations unchanged. Serialize manifest/lockfile.

Test / source gate: Source gate; T04 builds and verifies.

Negative discriminator: Root/partition shadow/omission, duplicate SQL name and table mismatch fail.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Generate and verify one additive migration | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/db/migrations/ (new SQL and matching new terminal snapshot; _journal.json suffix only)`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: tools/db-migrations/README.md; tools/db-migrations/package.json; packages/domain/library/src/persistence/schema.ts; tools/db-migrations/test/schema-registry-identity.test.ts; CONSTRUCTION §2.

Algorithm: Under serialized migration writer lock, verify current journal, build declarations, generate new suffix with existing Kit. Review emitted SQL (all 20 tables, exact constraints/FK order, C collation); do not change prior SQL/snapshots or journal prefix. If collation/constraint cannot be represented, stop with exact emitted DDL and return to planner.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/db-migrations...; pnpm --filter @offscreen/db-migrations check:history; pnpm --filter @offscreen/db-migrations generate; pnpm --filter @offscreen/db-migrations check:schema; pnpm --filter @offscreen/db-migrations test; review:change -- --base <verified integration predecessor> after candidate commit.

Negative discriminator: Existing tables/history unchanged; no fixture tables, DROP or production DB access.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
