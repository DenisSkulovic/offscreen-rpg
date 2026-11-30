# LIB-E1-10 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Create isolated fixture schema and private compiled test route | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/test/fixtures/schema.ts`, `packages/domain/library/test/tsconfig.json`, `packages/domain/library/package.json`, `pnpm-lock.yaml`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONSTRUCTION §§1,5; packages/domain/library/src/persistence/schema.ts; packages/db/test/database.integration.ts.

Algorithm: Create only fixture-local declarations and setup DDL for PROOF §1 tables, bounds, unique cross-command keys and scoped FKs; private test tsconfig outputs test-dist, test script compiles fixture with actual compiled public package exports. Explicit setup only on exact owned disposable native target, no registry/runtime exports or production dependency. Serialize manifest edits.

Test / source gate: Compile only; do not connect to DB.

Negative discriminator: No fixture tables in registry, no fallback target or allow-all authority.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact intent/admission/owner/release fixture port | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/authority.ts`, `packages/domain/library/test/fixtures/admission.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONTRACT §5 AuthorityPort; packages/domain/library/src/server/publication.ts; CONSTRUCTION §§2–3.

Algorithm: Implement positive row-backed owner/publisher/issuer permissions, cross-command durable intent identity, exact stable IDs, locked active campaign/operation binding, external count/cap admission including losing/failed keys. Fixture opening and continuation insert operation, reserveCapacity and running activation in same tx; no dispatch before confirmed commit. Owner disable/revocation lock writers exact.

Test / source gate: Compile only; actual SQL LIB-E1-12.

Negative discriminator: No missing-row allow, substituted intent, admission replay reset or duplicate external reservation.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement exact invocation, consultation and body/result custody | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/authority.ts`, `packages/domain/library/test/fixtures/mission.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONTRACT §§4–5; SCHEMA §4; packages/domain/library/src/server/identity-codec.ts; CONSTRUCTION §3.

Algorithm: Fixture issuer obtains exact committed stage snapshot, mints stable invocation and computes trusted mutationCommitment; persist immutable scope/stage/fence/digest before mutate. Store actual D02 read consultation, not forged handle. Strict exact fixture body and result tagged tuples, counts/caps, result-ready transition, recovery proof of stopped holder. All port bindings compare exact scope/phase/IDs, no arbitrary supplied digest.

Test / source gate: Compile and offline commitment/cap tests only.

Negative discriminator: Swapped first call body/fence, false consultation, changed result and live takeover fail.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Implement atomic fixture selector publication and compose ports | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/authority.ts`, `packages/domain/library/test/fixtures/publication.ts`, `packages/domain/library/test/fixtures/composition.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §1; CONTRACT §6; packages/domain/library/src/server/publication.ts; packages/domain/library/src/server/index.ts; CONSTRUCTION §5.

Algorithm: Compose exact retained namespace config with mandatory row-backed AuthorityPort and actual D01. Caller tx invokes adoptPrepared then inserts exact scene, advances fixture selector and marks operation published; fault hook throws after adoption before selector. Read historical only exact admitted player passage. Test-only exports internal to fixture.

Test / source gate: Compile private fixture output; LIB-E1-11 joint offline tests.

Negative discriminator: No fixture import from src or registry; no external I/O inside transaction; no independent head.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
