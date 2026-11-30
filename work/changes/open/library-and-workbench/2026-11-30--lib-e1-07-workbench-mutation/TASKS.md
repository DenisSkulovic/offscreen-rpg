# LIB-E1-07 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: CORRECTED (independent re-review pending); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Reserve exact authorized mutation and discard | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/workbench.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §4; CONTRACT §5 EligibleBinding; SCHEMA §5.2 mutation reserve; CONSTRUCTION §§2–3; packages/domain/library/src/server/identity-codec.ts. Required corrected contract: CONTRACT §5.1; SCHEMA §§2.2,4.1.

Algorithm: Lock running exact authority/grants/stage; require original issued invocation scope/stage/fence/digest before receipt or reservation, compare complete canonical request bytes. Exact prior receipt replay compares original expected fence; new reservation requires current fence. Validate target/base/path/role/limits and consultation bindings, reserve stable IDs and pending row. Discard exact active pointer SQL-only with receipt and one fence increment. Persist exact requestCanonical string and original scope/digest, verify issued InvocationBinding and OR namespace before reserve/discard. Exact old receipt comparison uses original fence and bytes, not later stage fence.

Test / source gate: Source gate.

Negative discriminator: First use with swapped body, stale fence, scratch target or changed same key denied before charge/receipt/origin. NUL body preserved, changed same key/fence/body refuses before charge/effect.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Verify consultation evidence and dispatch original effect | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/workbench.ts`, `packages/domain/library/src/internal/evidence.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §5 Consultation; CONTRACT §4; SCHEMA §§4,5.1–5.2; packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/effects.ts. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §§3.1,5.2.

Algorithm: Off-lock exact authorized D01 read of each bounded source slice and compare actual digest/projection/role; re-lock and match original binding and captured epochs, issue exact one-use permit, use stable D01 create/revise parent/content outside tx. Preserve original committed target across candidate revisions, no-op D01 ref allowed. Use original stored scope/digest and exact invocation binding for permit, actual verified source slice/consultation. No origin under tx; deterministic reserve/dispatch/settle ordinal for native barriers.

Test / source gate: Source gate.

Negative discriminator: Bare handle, fabricated range/digest, private possibility as fact support, changed namespace or unissued invocation refuse. No unissued or changed effect.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Settle private mutation, recovery and replay disclosure | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/workbench.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§3–5; SCHEMA §§5.1–5.2,6; CONSTRUCTION §3; packages/domain/library/src/server/access.ts. Required corrected contract: CONTRACT §5.1; SCHEMA §4.1.

Algorithm: On eligible exact settlement atomically insert artifact version, update active pointer, increment fence once, clear pending and settle original receipt. Recover exact original pending only under trusted holder termination/returned rule. Quarantine/abandon terminal custody as §3. Fresh final private pointer recheck for receipt; superseded/discarded safe opaque receipt disposition only. Implement exact applied vs discarded/superseded projection, fresh private active-version check on replay and settlement, current running/open grants. recoverMutation(scope,key) and abandonMutation(scope,key), holder exact returned/stopped proof, no public feature export.

Test / source gate: Source gate; T04 tests.

Negative discriminator: Unknown ACK no new identity, terminal cannot settle active pointer, stale callback/third attempt refuses, replay no increment. Superseded/discarded returns invocation+disposition only; no digest/fence/ref/body or terminal replay.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Prove mutation binding and custody rules | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/workbench-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/workbench.ts; packages/domain/library/src/internal/evidence.ts; CONTRACT §4; PROOF LIB-A4. Required corrected contract: PROOF §§3.1–3.2; CONTRACT §5.1.

Algorithm: Add independent vectors and pure negative discriminators, exact no-op/replay fence and receipt semantics. Actual concurrent reservation/settlement/recovery/native read-disclosure races assigned LIB-E1-12. Check strict variants and exact stale receipt field exclusion, no-op revision keeps D01 ref but advances stage once, substituted invocation and lost permit ACK zero dispatch. Actual row/SDK cases native.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: No fake native PASS; change body/expected fence/target, revoked epoch and evidence mismatch discriminated. Reject old version reuse, revoked/terminal and forged issued input.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
