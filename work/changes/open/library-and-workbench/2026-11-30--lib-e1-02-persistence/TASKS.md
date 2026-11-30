# LIB-E1-02 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: CORRECTED (independent re-review pending); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-01. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Declare scopes, collections, history and mounts | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/persistence/schema.ts`, `packages/domain/library/src/persistence/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §2,2.1; SCHEMA §3; CONSTRUCTION §2; tools/db-migrations/src/registry/story.ts. Required corrected contract: SCHEMA §2.2; CONSTRUCTION §2.

Algorithm: Create exact scope/collection/root/member slot/member version/release/attachment set/attachment/grant tables. Scoped FKs and root-parent checks; C collation, ordinal and immutable selection. Export declarations only; no runtime owner link. Use exact customType text COLLATE "C" and scoped UNIQUE/FK inventory; generation bigint mode bigint with checked safe conversion. Explicit all-or-none nullable predecessor, exact path column and index constraints.

Test / source gate: Source gate; T04 validates generated schema.

Negative discriminator: No current head, source copy, fictitious external FK, delete cascade or missing composite target. Pinned custom type and exact scoped constraint identity, no locale-dependent fallback.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Declare private and preparation/budget relations | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/persistence/schema.ts`, `packages/domain/library/src/persistence/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §§2,4,5,6; CONSTRUCTION §§2–3; CONTRACT §§4–5. Required corrected contract: SCHEMA §§2.2,4.1.

Algorithm: Declare stage, mutation, artifact version, active artifact, seal, preparation, adoption, opening preparation, reference preparation, fixture budget, budget charge. Exact immutable IDs, pending partial unique and scoped active joins, attempt limits and row caps. Use bounded NUL-free JSONB metadata/receipts and lossless canonical text originals per SCHEMA §2.2. Preserve original reservation and namespace FK. Declare canonical input text columns (request_canonical/binding_canonical) and exact namespace scope/digest composite FKs, operation/stage, seal/prep/adoption and pending uniqueness. Reference quarantine included in unresolved lane partial unique. Original inputs remain lossless text; no decoded arbitrary body JSONB.

Test / source gate: Source gate; T04 validates generated schema.

Negative discriminator: No fixture owner/campaign tables, no pointer-only authorization, no refund/deletion mechanism. NUL body stored exactly, incorrect scope/digest or nullable pair refuses.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Add explicit migration registry partition | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `tools/db-migrations/src/registry/library.ts`, `tools/db-migrations/src/registry/index.ts`, `tools/db-migrations/package.json`, `tools/db-migrations/test/schema-registry-identity.test.ts`, `pnpm-lock.yaml`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: tools/db-migrations/src/registry/index.ts; tools/db-migrations/src/registry/story.ts; tools/db-migrations/test/schema-registry-identity.test.ts::assertRegistry,partitions; tools/db-migrations/package.json; CONSTRUCTION §2. Required corrected contract: SCHEMA §2.2; tools/db-migrations/src/canonical-snapshot.ts::canonicalSnapshotDigest.

Algorithm: Add workspace library dependency and exact 20 declaration exports from ./persistence. Include library partition in identity inventory and in negative tests whose manually listed partition arrays must now retain library when testing auth omissions. Assert source table object identity by exact named export; baseline digest and legacy declarations unchanged. Serialize manifest/lockfile. Verify named library table object identities and terminal snapshot type text COLLATE "C" for all three path columns; assert exact 20 declarations, no fixture import; retain existing baseline and omission test semantics.

Test / source gate: Source gate; T04 builds and verifies.

Negative discriminator: Root/partition shadow/omission, duplicate SQL name and table mismatch fail. Snapshot changed type/omitted partition fails.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Generate and verify one additive migration | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/db/migrations/ (new SQL and matching new terminal snapshot; _journal.json suffix only)`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: tools/db-migrations/README.md; tools/db-migrations/package.json; packages/domain/library/src/persistence/schema.ts; tools/db-migrations/test/schema-registry-identity.test.ts; CONSTRUCTION §2. Required corrected contract: SCHEMA §2.2; CONSTRUCTION §1.1.

Algorithm: Under serialized migration writer lock, verify current journal, build declarations, generate new suffix with existing Kit. Review emitted SQL (all 20 tables, exact constraints/FK order, C collation); do not change prior SQL/snapshots or journal prefix. Verify the selected exact customType mechanism and constraints; stop with exact contradictory evidence, no executor-selected fallback. Generate one additive migration with selected pinned customType, all 20 exact scoped constraints. Compare DDL path collation and snapshot string, actual no-op generation/fresh snapshot digest, history prefix and creation/FK target order. If actual pinned generation contradicts this already-selected mechanism stop; no alternate mechanism choice.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/db-migrations... --force && pnpm --filter @offscreen/db-migrations check:history && pnpm --filter @offscreen/db-migrations generate && pnpm --filter @offscreen/db-migrations check:schema && pnpm --filter @offscreen/db-migrations test; after commit pnpm --filter @offscreen/db-migrations review:change -- --base <verified integration predecessor SHA>.

Negative discriminator: Existing tables/history unchanged; no fixture tables, DROP or production DB access. No untracked collation DDL/snapshot divergence or rewritten history.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
