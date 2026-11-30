# LIB-E1-07 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Reserve exact authorized mutation and discard | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/workbench.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §4; CONTRACT §5 EligibleBinding; SCHEMA §5.2 mutation reserve; CONSTRUCTION §§2–3; packages/domain/library/src/server/identity-codec.ts.

Algorithm: Lock running exact authority/grants/stage; require original issued invocation scope/stage/fence/digest before receipt or reservation, compare complete canonical request bytes. Exact prior receipt replay compares original expected fence; new reservation requires current fence. Validate target/base/path/role/limits and consultation bindings, reserve stable IDs and pending row. Discard exact active pointer SQL-only with receipt and one fence increment.

Test / source gate: Source gate.

Negative discriminator: First use with swapped body, stale fence, scratch target or changed same key denied before charge/receipt/origin.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Verify consultation evidence and dispatch original effect | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/workbench.ts`, `packages/domain/library/src/internal/evidence.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §5 Consultation; CONTRACT §4; SCHEMA §§4,5.1–5.2; packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/effects.ts.

Algorithm: Off-lock exact authorized D01 read of each bounded source slice and compare actual digest/projection/role; re-lock and match original binding and captured epochs, issue exact one-use permit, use stable D01 create/revise parent/content outside tx. Preserve original committed target across candidate revisions, no-op D01 ref allowed.

Test / source gate: Source gate.

Negative discriminator: Bare handle, fabricated range/digest, private possibility as fact support, changed namespace or unissued invocation refuse.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Settle private mutation, recovery and replay disclosure | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/workbench.ts`, `packages/domain/library/src/server/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§3–5; SCHEMA §§5.1–5.2,6; CONSTRUCTION §3; packages/domain/library/src/server/access.ts.

Algorithm: On eligible exact settlement atomically insert artifact version, update active pointer, increment fence once, clear pending and settle original receipt. Recover exact original pending only under trusted holder termination/returned rule. Quarantine/abandon terminal custody as §3. Fresh final private pointer recheck for receipt; superseded/discarded safe opaque receipt disposition only.

Test / source gate: Source gate; T04 tests.

Negative discriminator: Unknown ACK no new identity, terminal cannot settle active pointer, stale callback/third attempt refuses, replay no increment.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Prove mutation binding and custody rules | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/workbench-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/workbench.ts; packages/domain/library/src/internal/evidence.ts; CONTRACT §4; PROOF LIB-A4.

Algorithm: Add independent vectors and pure negative discriminators, exact no-op/replay fence and receipt semantics. Actual concurrent reservation/settlement/recovery/native read-disclosure races assigned LIB-E1-12.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: No fake native PASS; change body/expected fence/target, revoked epoch and evidence mismatch discriminated.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
