# ST-E1-03 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. Proposed; M01 pre-freeze census reconciled; independent readiness pending, no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: ST-E1-01, ST-E1-02. [Group](../README.md) · [Construction](../CONSTRUCTION.md) · [Proof](../PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Validate exact source projections and conservation registry | Proposed (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined.

May write: `packages/storyteller/src/narrative-v1/projections.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §3 (projection paragraph); [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §3; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/commitments.ts`.

Algorithm: Implement initial/late exact projection validation against S/V/G, role/authority/purpose, projection ID, scalar count, range and text hash; unique consultation IDs and consistent exact H/range metadata even when skipped. Registry private maps only; allow fresh actual read IDs of consistent bytes. Preserve validation phase codes. No storage, authorization or retrieval.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 03 T03 and 04 tests own negative mismatched scope, skipped conflicting metadata, malformed Unicode/range and duplicate ID.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Compose purpose, policy, content, capabilities and pack | Proposed (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined.

May write: `packages/storyteller/src/narrative-v1/prepare.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §3; [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §§2–3; `packages/storyteller/src/narrative-v1/content.ts`; `packages/storyteller/src/narrative-v1/projections.ts`; `packages/storyteller/src/narrative-v1/capture.ts`.

Algorithm: Implement strict PrepareInput, profile/policy independent; exact settings and world/start subset, effective minimum consistency, no fallback. Build exact fixed visible pack and private prepare tuple; descriptor shape/digest/name uniqueness and fixed selected order. Validate all projections; required-first stable order; mandatory overflow refuses, optional whole-row greedy skip, immutable alias registry. Return public PreparedNarrative detached and private prepared context for interpretation. No tool dispatcher or actual provider.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 03 T03/06 prove exact goldens and mandatory overflow, missing/malformed policy, unknown descriptors, no permission widening.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author preparation fixture and tests | Proposed (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined.

May write: `packages/storyteller/test/narrative-v1-fixtures.ts`, `packages/storyteller/test/narrative-v1-prepare.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §§1.1,3; [../PROOF.md](../PROOF.md) A1–A4/A8; `packages/storyteller/src/narrative-v1/prepare.ts`; [frozen specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/storyteller-mission/component-specimen.mjs) lines 40–106,161–179,203–216.

Algorithm: Create shared test-only detached fixture constructors for opening, continuation, capture refs, explicit policy/descriptor/projection data using exact frozen values (wrap records; do not import specimen). Assert independent golden canonical tuples and digests, exact 3402/3567/31916-byte packs, required/optional cap and Unicode. Test custom world, multiple identical ceilings vs unsupported differing, prepared start and retained start, settings/root/pin mismatch, all 13 descriptors, duplicates, zero selection, unknown valid omitted, hostile prose cannot expand policy or capabilities. Include all initial registry contradictions and 8/9 count.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 actual compiled tests. No fake D02/Core or generic fixture runner.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
