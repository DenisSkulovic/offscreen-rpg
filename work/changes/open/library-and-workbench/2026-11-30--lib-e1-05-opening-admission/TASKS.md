# LIB-E1-05 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-04. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Reserve exact opening intent, namespace and capacity | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/publication.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§5–6; SCHEMA §5.2 opening; SCHEMA §6; packages/domain/library/src/internal/capacity.ts; CONSTRUCTION §3.

Algorithm: Require positive pre-attachment issuer permission and exact reserved IDs/request before effects; lock original intent and release epochs, verify scope config; persist scope + original preparation + opening and operation charges together. No attachment grant row before parent exists, no playable scene or stage.

Test / source gate: Source gate.

Negative discriminator: Denied issuer, foreign scope, changed key, duplicate reservation or lost ACK cannot create replacement intent/charge.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Recover genesis and verify opening in caller transaction | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/publication.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §5.1–5.2 opening; CONTRACT §6; packages/domain/library/src/internal/effects.ts; packages/domain/library/src/internal/namespace.ts; SCHEMA §4.

Algorithm: Sequential actual D01 genesis effects, bounded verified refs, compute opening commitment including namespace digest. verifyOpening rechecks durable binding and original issuer/release epochs and receipt, inserts collection/root/slots/versions/set/attachments/grants using original scope inside caller tx. Unknown admission reconciles original receipt; no standalone campaign admission.

Test / source gate: Source gate.

Negative discriminator: Partial restart preserves refs; no effect in verifyOpening; wrong namespace/issuer/epoch fails before public SQL.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Initialize stage in reserveCapacity exactly once | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/publication.ts`, `packages/domain/library/src/server/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§4–5; SCHEMA §§2,5.2,6; packages/domain/library/src/internal/capacity.ts; CONSTRUCTION §2.

Algorithm: On caller admission exact admitting binding reserve continuation charge or verify opening original charge; insert unique stage UUID fence0 open, exact view/scope/grants, no pending/artifacts; same in-tx repeat verifies original stage, no reset. Committed admission replay handled by authority; missing admitted stage is corrupt, never lazily create.

Test / source gate: Source gate; T04 pure/compiled check.

Negative discriminator: No mutation/seal/read creates stage; no stage before confirmed admission; duplicate admission no second charge.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Test opening/admission contract boundary | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/opening-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/publication.ts; CONTRACT §6; SCHEMA §6; PROOF LIB-A3/A4.

Algorithm: Add independent commitment and stage-transition tests. Native exact simultaneous opening/key collisions, changed body, issuer revoked, lost ACK and stage replay remain LIB-E1-12.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: Zero stage on failed admission; exact fixture stage survives replay.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
