# ST-E1-03 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. READY (dependency-gated) per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; not commissioned; M01 reconciled; H01–H03 closed; no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: ST-E1-01, ST-E1-02. [Group](../../../../../designs/archive/storyteller-mission/implementation-record/README.md) · [Construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) · [Proof](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Validate exact source projections and conservation registry | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined.

May write: `packages/storyteller/src/narrative-v1/projections.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.1 projection row,3 projection paragraph; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §3; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/commitments.ts`.

Algorithm: Implement exact typed projection validation and registry signatures in §3. Only detached Projection values, compare S/V/G and role/range/scalar length/SHA. Preserve phase-specific invalid-capture/evidence-mismatch and limit-exceeded, globally unique IDs and consistent exact source/range metadata even when skipped. No storage or authorization.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 03 T03 and 04 tests own negative mismatched scope, skipped conflicting metadata, malformed Unicode/range and duplicate ID.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Compose purpose, policy, content, capabilities and pack | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined.

May write: `packages/storyteller/src/narrative-v1/prepare.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 P0–P4,3; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §§2–3; `packages/storyteller/src/narrative-v1/content.ts`; `packages/storyteller/src/narrative-v1/projections.ts`; `packages/storyteller/src/narrative-v1/capture.ts`.

Algorithm: Implement prepareValidated/prepareNarrative using P0–P4 exact shells, field capture budget and detached parsers. Base/P/direction/purpose/projections/release before missing material and descriptors; no aggregate PrepareInput safeParse. Validate P minimum and exact pins, all projections even skipped; descriptor strict intersection then required-first whole-row packing. Exact guide/visible/private caps and fixed preparation tuple; return detached public result, private registry. Propagate exact phase faults.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 03 T03/06 prove exact goldens and mandatory overflow, missing/malformed policy, unknown descriptors, no permission widening.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author preparation fixture and tests | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined.

May write: `packages/storyteller/test/narrative-v1-fixtures.ts`, `packages/storyteller/test/narrative-v1-prepare.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.1,1.2.2 P0–P4,3; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §3 (03 T03), A1–A4/A8; `packages/storyteller/src/narrative-v1/prepare.ts`; [frozen specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/storyteller-mission/component-specimen.mjs) lines 40–106,156–179,203–216,228–230.

Algorithm: Retain shared detached fixture constructors and all existing A1–A4 goldens, custom/mounted/start/descriptor/registry/pack cases. Exercise actual relative prepareNarrative wrapper with raw hostile, over-cap, missing vs malformed material, typed policy/descriptor and mixed-fault negatives exactly group PROOF §3 (03 T03). Test zero caller effects and exact codes, unchanged successful vectors; no specimen imports. No new test framework.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 actual compiled tests. No fake D02/Core or generic fixture runner.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
