# LIB-E1-06 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-05. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Implement exact historical selection and pagination | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/internal/selection.ts`, `packages/domain/library/src/server/navigation.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §3; SCHEMA §2; CONTRACT §3; packages/domain/library/src/persistence/schema.ts. Required corrected contract: CONTRACT §5.1; SCHEMA §2.2.

Algorithm: Implement scoped root/attachment/member joins, newest version <= ordinal BEFORE visibility/title filters, detect born slot missing version, use C-order and literal strpos, bound response by limit+1 and serialized byte cap. Cursor validates exact scope/query/last returned visible path; flat prefix not hidden folders. No D01 read for discovery. Use exact Descriptor/Shelf/Page/Cursor shapes and C text columns, normalized absent prefix and exact query/limit/scope/view/grants. Do not treat caller cursor fields as authority.

Test / source gate: Source gate; T04 offline path/range/cursor.

Negative discriminator: No hidden totals/path, old visible fallback, foreign scope or unknown-as-empty. No default collation or hidden path/count.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement scoped read and compare with final snapshot | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/navigation.ts`, `packages/domain/library/src/server/access.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§3,5; SCHEMA §3; packages/domain/library/src/internal/namespace.ts; packages/foundation/document-versioning/src/document-versioning.ts::read,compare. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §§3.1,5.2.

Algorithm: First read-only repeatable-read validates exact binding, selection and namespace; off-lock D01 exact read/compare; then fresh one snapshot rechecks all current grants, memberships and both operands before output. Scalar range and passage projection; compare exact equality and bounded preview. Historical player only admitted source passage. No arbitrary root selector or provider permission. Return exact ReadResult/Slice and CompareResult; history only bound scene passage with historical ReadBinding and adoption association, no unrelated mount grant; actual D01 and final snapshot. Two library.read transactions in exact sequence; no origin under SQL.

Test / source gate: Source gate; T04 offline projections.

Negative discriminator: Revoked or stale operand yields no bytes/equality/receipt, even with cached successful I/O. Both operands must revalidate before any equality/bytes; zero-length no consultation.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement exact private inspection and selection predicate | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/navigation.ts`, `packages/domain/library/src/server/access.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §3 private operand; CONTRACT §4; SCHEMA §§2–3; packages/domain/library/src/internal/selection.ts. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §1.1.

Algorithm: inspectStage reads preinitialized authorized running/open exact stage only; readArtifact and compare check active exact artifact/version, original immutable target/scope and both snapshots; unrelated mutation may leave unchanged pointer eligible. No lazy initialization or fallback. Expose safe helper for mutation receipt disclosure, no general SQL bypass. Expose internal makeMissionReader/makeHistoryReader, no feature export from server index until final factory. Exact active private summary/ref and range only under open-stage predicate.

Test / source gate: Source gate.

Negative discriminator: Discard, supersession, seal or terminal before final snapshot refuses; old receipt cannot revive pointer. No private inactive ref/body or permission from echoed cursor.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Prove deterministic navigation projections | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/navigation.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/selection.ts; SCHEMA §3; PROOF LIB-A2. Required corrected contract: PROOF §3.2; CONTRACT §5.1.

Algorithm: Offline Unicode prefix/order, scalar slices, byte cap, literal search, exact cursor and compare projection tests; actual SQL selected version and two-session authorization races remain native. Add exact DTO and history selection discriminators; compare slice nextOffset and no consultation; native fresh snapshot race via CONSTRUCTION §5.2.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: Astral order, hidden selected member, corrupted born slot and second stale operand discriminators assigned. No stale private equality or forged historical scene.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
