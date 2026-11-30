# LIB-E1-10 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: CORRECTED (independent re-review pending); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Create isolated fixture schema and private compiled test route | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/test/fixtures/schema.ts`, `packages/domain/library/test/tsconfig.json`, `packages/domain/library/package.json`, `pnpm-lock.yaml`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONSTRUCTION §§1,5; packages/domain/library/src/persistence/schema.ts; packages/db/test/database.integration.ts. Required corrected contract: PROOF §1.1; CONSTRUCTION §1.1; SCHEMA §2.2.

Algorithm: Create only fixture-local declarations and setup DDL for PROOF §1 and §1.1 tables, bounds, unique cross-command keys and scoped FKs; private test tsconfig outputs test-dist using exact CONSTRUCTION §1.1, test script compiles fixture with actual compiled public package exports. Explicit setup only on exact owned disposable native target, no registry/runtime exports or production dependency. Serialize manifest edits. Create fixture_allocation singleton, exact global prospective caps and per-row checks; canonical text intent/body/result, no fixture authority in production registry. Exact test tsconfig/outDir/manifest scripts and test-only pg deps; private compiled imports.

Test / source gate: Compile only; do not connect to DB.

Negative discriminator: No fixture tables in registry, no fallback target or allow-all authority. No unbounded fixture allocation or production fixture edge.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact intent/admission/owner/release fixture port | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/authority.ts`, `packages/domain/library/test/fixtures/admission.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONTRACT §5 AuthorityPort; packages/domain/library/src/server/publication.ts; CONSTRUCTION §§2–3. Required corrected contract: PROOF §1.1; CONTRACT §5.1; SCHEMA §4.1.

Algorithm: Implement positive row-backed owner/publisher/issuer permissions, cross-command durable intent identity, exact stable IDs, locked active campaign/operation binding, external count/cap admission including losing/failed keys. Fixture opening and continuation insert operation, reserveCapacity and running activation in same tx; no dispatch before confirmed commit. Owner disable/revocation lock writers exact. Every allocating caller tx takes singleton FOR UPDATE before all owner/intent/operation/etc locks; reserve original group and key atomically, exact OR copied to operation on admission. Retain admitted losing keys, denial before allocation retains none, no refund. Owner permission positive, no later gate acquisition by port. Implement exact historical and read/control/eligibility return types.

Test / source gate: Compile only; actual SQL LIB-E1-12.

Negative discriminator: No missing-row allow, substituted intent, admission replay reset or duplicate external reservation. Different owners cannot both allocate last slot/bytes; duplicate/no increment.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement exact invocation, consultation and body/result custody | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/authority.ts`, `packages/domain/library/test/fixtures/mission.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONTRACT §§4–5; SCHEMA §4; packages/domain/library/src/server/identity-codec.ts; CONSTRUCTION §3. Required corrected contract: PROOF §§1.1,3.1; CONTRACT §5.1.

Algorithm: Fixture issuer obtains exact committed stage snapshot, mints stable invocation and computes trusted mutationCommitment; persist immutable scope/stage/fence/digest before mutate. Store actual D02 read consultation, not forged handle. Strict exact fixture body and result tagged tuples, counts/caps, result-ready transition, recovery proof of stopped holder. All port bindings compare exact scope/phase/IDs, no arbitrary supplied digest. Under global gate then operation FOR UPDATE allocate invocation/consultation/body/result within original future group and per-operation limits, no new global charge. Bind exact actual read output (descriptor.handle, slice, digest, scope and grants), no zero-length consultation. Persist body/result canonical text and exact fixture golden vectors.

Test / source gate: Compile and offline commitment/cap tests only.

Negative discriminator: Swapped first call body/fence, false consultation, changed result and live takeover fail. Forged invocation, missing consult, changed body/result, last local slot race and NUL loss refuse.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Implement atomic fixture selector publication and compose ports | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/authority.ts`, `packages/domain/library/test/fixtures/publication.ts`, `packages/domain/library/test/fixtures/composition.ts`, `packages/domain/library/test/fixtures/fault-controller.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONTRACT §6; packages/domain/library/src/server/publication.ts; packages/domain/library/src/server/index.ts; CONSTRUCTION §5. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §§1.1,5.2; PROOF §1.1.

Algorithm: Compose exact retained namespace config with mandatory row-backed AuthorityPort and actual D01. Caller tx invokes adoptPrepared then inserts exact scene, advances fixture selector and marks operation published; fault hook throws after adoption before selector. Read historical only exact admitted player passage. Test-only exports internal to fixture. Compose real public factory from compiled imports; fixture wrapDatabase/finite barrier controller and non-routing observer exact test seam, no production injection of store. Gate-first caller publication, actual adoption then scene row with exact result/prepared/handle/ref, selector/phase atomic, rollback fault inside tx. Historical port checks exact scene receipt.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/library... --force && pnpm --filter @offscreen/library run build:fixtures.

Negative discriminator: No fixture import from src or registry; no external I/O inside transaction; no independent head. No fixture private src import, fake SQL/authorization, or raw data observer.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
