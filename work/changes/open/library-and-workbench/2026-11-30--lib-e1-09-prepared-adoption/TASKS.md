# LIB-E1-09 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: CORRECTED (independent re-review pending); no dispatch. Serial T01 → T02 → T03. Predecessors: LIB-E1-05, LIB-E1-07, LIB-E1-08. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Reserve and verify exact terminal preparation | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/publication.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§5–6; SCHEMA §§4,5.2 publication; CONSTRUCTION §4; packages/domain/library/src/internal/evidence.ts. Required corrected contract: SCHEMA §4.1; CONTRACT §5.1.

Algorithm: Require result-ready exact scope/base/scene/body/seal and grants; reserve prep/root/passage/member/version IDs and bounded original canonical input, validate target/cap; verify selected artifact and evidence bytes off-lock under result-bound authority. Prepare reserved scene UUID structured passage via actual D01 exact effect permits, persist verified receipt. No new IDs on recovery. Persist original PR canonical text/digest and direct scope/namespace digest, exact operation B and immutable reserved IDs before any origin. recoverPassage uses original prep ID/PR digest. Preparation commitment includes namespaceDigest; no new root/scope after uncertainty.

Test / source gate: Source gate.

Negative discriminator: Wrong body/result/scene/base, stale grants, missing/corrupt selected origin or uncertain permit refuses publication. Changed original digest/namespace/scene refuses before foreign origin; exact no replacement charge.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement SQL-only adoptPrepared and historical replay | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/publication.ts`, `packages/domain/library/src/server/index.ts`, `packages/domain/library/src/server/service.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§5–6; SCHEMA §§2,5.2 publication; packages/domain/library/src/persistence/schema.ts; CONSTRUCTION §4. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §1.1.

Algorithm: In caller tx lock exact eligibility and grants, compare verified prep/result/seal/base, recheck affected slots/caps, append root and sparse member rows, exact adoption receipt and stage adopted. Return view/passage/receipt; caller alone inserts scene and advances selector in same tx. Unknown ACK reads original authorized historical receipt, never adopt again. No D01/network or independent head. Implement readAdoption exact positive historical port and D02 receipt/preparation/root/member association in one fresh read-only snapshot, no adopt replay or current head. Assemble final server/service.ts::createLibraryService from landed context, makeReference/makePublication/makeMissionReader/makeHistoryReader/makeWorkbench; export only exact selected methods/types, close waits actual calls/owned handlers, no DB closure.

Test / source gate: Source gate; T03 proof checks.

Negative discriminator: Forced late caller failure rolls back every admitted row/stage/receipt; prepared origin private; stale/foreign/replayed result cannot publish twice. No unlanded/stub feature, forged historical association or second selector.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Bind adoption discriminators | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/adoption-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/publication.ts; SCHEMA §4; PROOF LIB-A5; CONSTRUCTION §4. Required corrected contract: PROOF §§3.1–3.2; CONSTRUCTION §1.1.

Algorithm: Add independent body/seal/preparation/adoption digest and sparse delta/empty selection checks. Native actual rollback, two sessions and lost ACK proof assigned LIB-E1-12; no mock transaction claimed sufficient. Verify exact PR and preparation namespace vectors; compile and import actual public factory; historical binding exact association and fail wrong result/prep/scene. Native caller rollback separate.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/library... --force && pnpm --filter @offscreen/library test.

Negative discriminator: Changing any terminal binding, selected revision or passage changes commitment; no second scene/root. No factory stub/private import; no duplicate root/scene/receipt.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
