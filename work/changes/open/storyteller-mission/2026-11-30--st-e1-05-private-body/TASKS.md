# ST-E1-05 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. Proposed; M01 pre-freeze census reconciled; independent readiness pending, no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: ST-E1-03, ST-E1-04. [Group](../README.md) · [Construction](../CONSTRUCTION.md) · [Proof](../PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Validate exact active artifact selection and provenance | Proposed (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined.

May write: `packages/storyteller/src/narrative-v1/selection.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §5 (selection paragraph); [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §4; `packages/domain/library/CONTRACT.md §2`; `packages/domain/library/SCHEMA.md §§3–4`; `packages/storyteller/src/narrative-v1/observations.ts`.

Algorithm: Implement strict active row/alias history and stage/fence constraints; valid open/no-pending even empty, exact A version and candidate capability, role/target path/provenance rules, no scratch/reference/reserved targets, stale/superseded aliases or duplicates. Preserve all non-scene evidence exact, scene tag exact reserved ID. Sort A by ASCII artifact UUID. No actual D02 current authority or mutation.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 prove stale, missing provenance, zero fence, duplicate, scratch, foreign stage and crossed artifact deliveries.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Assemble pure terminal interpretation and body codec | Proposed (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined.

May write: `packages/storyteller/src/narrative-v1/interpret.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §§1.2,5 (interpret paragraph); `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/terminal.ts`; `packages/storyteller/src/narrative-v1/observations.ts`; `packages/storyteller/src/narrative-v1/selection.ts`.

Algorithm: Rerun preparation from exact original input, compare canonical commitment bytes and digest, verify delivery before candidate/observations, map E and A with correct phase refusal order. Construct fresh exact body tuple incl. deliveryId and sceneTuple, cap at 64 KiB, return detached ValidatedNarrativeBody and commitment. No seal/result ID, grant issuance, effects, fallback or logging.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 actual complete body vectors and no-success on refusal.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author complete opening/continuation and artifact proof | Proposed (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined.

May write: `packages/storyteller/test/narrative-v1-interpret.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §5; [../PROOF.md](../PROOF.md) A5–A8; `packages/storyteller/src/narrative-v1/interpret.ts`; `packages/storyteller/test/narrative-v1-fixtures.ts`.

Algorithm: Use actual prepare/interpret, independent exact body tuples and expected digests for opening and continuation. Correct matched and both crossed same-prep distinct artifact history with same stage/fence; stale/scratch, pending/terminal stage, missing provenance/scene mismatch, exact lower and one-over limits, unselected alias/descriptor and duplicate target. Empty selection still validates stage. Replay same pair equal canonical, other valid delivery changes digest; mutate returned values and reprepare/interpret. Wrong original commitment refuses. Tests use actual code, no simulated runtime.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 runs. No target-provider call.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
