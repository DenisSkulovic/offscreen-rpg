# LIB-E1-06 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-05. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Implement exact historical selection and pagination | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/internal/selection.ts`, `packages/domain/library/src/server/navigation.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §3; SCHEMA §2; CONTRACT §3; packages/domain/library/src/persistence/schema.ts.

Algorithm: Implement scoped root/attachment/member joins, newest version <= ordinal BEFORE visibility/title filters, detect born slot missing version, use C-order and literal strpos, bound response by limit+1 and serialized byte cap. Cursor validates exact scope/query/last returned visible path; flat prefix not hidden folders. No D01 read for discovery.

Test / source gate: Source gate; T04 offline path/range/cursor.

Negative discriminator: No hidden totals/path, old visible fallback, foreign scope or unknown-as-empty.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement scoped read and compare with final snapshot | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/navigation.ts`, `packages/domain/library/src/server/access.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§3,5; SCHEMA §3; packages/domain/library/src/internal/namespace.ts; packages/foundation/document-versioning/src/document-versioning.ts::read,compare.

Algorithm: First read-only repeatable-read validates exact binding, selection and namespace; off-lock D01 exact read/compare; then fresh one snapshot rechecks all current grants, memberships and both operands before output. Scalar range and passage projection; compare exact equality and bounded preview. Historical player only admitted source passage. No arbitrary root selector or provider permission.

Test / source gate: Source gate; T04 offline projections.

Negative discriminator: Revoked or stale operand yields no bytes/equality/receipt, even with cached successful I/O.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement exact private inspection and selection predicate | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/navigation.ts`, `packages/domain/library/src/server/access.ts`, `packages/domain/library/src/server/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §3 private operand; CONTRACT §4; SCHEMA §§2–3; packages/domain/library/src/internal/selection.ts.

Algorithm: inspectStage reads preinitialized authorized running/open exact stage only; readArtifact and compare check active exact artifact/version, original immutable target/scope and both snapshots; unrelated mutation may leave unchanged pointer eligible. No lazy initialization or fallback. Expose safe helper for mutation receipt disclosure, no general SQL bypass.

Test / source gate: Source gate.

Negative discriminator: Discard, supersession, seal or terminal before final snapshot refuses; old receipt cannot revive pointer.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Prove deterministic navigation projections | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/navigation.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/selection.ts; SCHEMA §3; PROOF LIB-A2.

Algorithm: Offline Unicode prefix/order, scalar slices, byte cap, literal search, exact cursor and compare projection tests; actual SQL selected version and two-session authorization races remain native.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: Astral order, hidden selected member, corrupted born slot and second stale operand discriminators assigned.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
