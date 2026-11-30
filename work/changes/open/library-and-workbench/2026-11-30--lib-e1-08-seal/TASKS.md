# LIB-E1-08 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02. Predecessors: LIB-E1-07. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Validate and verify selected body/versions before sealing | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/workbench.ts`, `packages/domain/library/src/internal/evidence.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §5 ValidatedBodyBinding/Consultation; SCHEMA §§4,5.2 seal; PROOF LIB-A4; packages/domain/library/src/server/workbench.ts.

Algorithm: Read trusted immutable body and running exact stage/fence/selection/evidence; validate selected candidates only, exact target/base and unique targets, no pending, <=8 changes and <=32 consulted refs. Verify exact D01 artifacts and evidence off-lock; empty selection explicit.

Test / source gate: Source gate.

Negative discriminator: No scratch, duplicate target, stale active version, changed body or unverified consulted range.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Commit seal and close stage under rechecked authority | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/workbench.ts`, `packages/domain/library/src/server/index.ts`, `packages/domain/library/test/seal-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §5.2 seal; CONTRACT §5; SCHEMA §4; CONSTRUCTION §4; PROOF LIB-A4/A5.

Algorithm: Re-lock exact body/authority/grants/stage and compare fence/pointers/evidence, insert immutable seal and set sealed atomically. Exact running replay returns original seal, result-ready must use result path; no edits after seal. Add offline golden/transition checks.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: Revocation/discard/supersession during off-lock I/O refuses; body/seal/result cannot form cyclic or substituted binding.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
