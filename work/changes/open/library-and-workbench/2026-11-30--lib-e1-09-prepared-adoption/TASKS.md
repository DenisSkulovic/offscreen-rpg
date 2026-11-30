# LIB-E1-09 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03. Predecessors: LIB-E1-05, LIB-E1-07, LIB-E1-08. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Reserve and verify exact terminal preparation | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/publication.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§5–6; SCHEMA §§4,5.2 publication; CONSTRUCTION §4; packages/domain/library/src/internal/evidence.ts.

Algorithm: Require result-ready exact scope/base/scene/body/seal and grants; reserve prep/root/passage/member/version IDs and bounded original canonical input, validate target/cap; verify selected artifact and evidence bytes off-lock under result-bound authority. Prepare reserved scene UUID structured passage via actual D01 exact effect permits, persist verified receipt. No new IDs on recovery.

Test / source gate: Source gate.

Negative discriminator: Wrong body/result/scene/base, stale grants, missing/corrupt selected origin or uncertain permit refuses publication.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement SQL-only adoptPrepared and historical replay | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/publication.ts`, `packages/domain/library/src/server/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§5–6; SCHEMA §§2,5.2 publication; packages/domain/library/src/persistence/schema.ts; CONSTRUCTION §4.

Algorithm: In caller tx lock exact eligibility and grants, compare verified prep/result/seal/base, recheck affected slots/caps, append root and sparse member rows, exact adoption receipt and stage adopted. Return view/passage/receipt; caller alone inserts scene and advances selector in same tx. Unknown ACK reads original authorized historical receipt, never adopt again. No D01/network or independent head.

Test / source gate: Source gate; T03 proof checks.

Negative discriminator: Forced late caller failure rolls back every admitted row/stage/receipt; prepared origin private; stale/foreign/replayed result cannot publish twice.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Bind adoption discriminators | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/adoption-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/publication.ts; SCHEMA §4; PROOF LIB-A5; CONSTRUCTION §4.

Algorithm: Add independent body/seal/preparation/adoption digest and sparse delta/empty selection checks. Native actual rollback, two sessions and lost ACK proof assigned LIB-E1-12; no mock transaction claimed sufficient.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: Changing any terminal binding, selected revision or passage changes commitment; no second scene/root.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
