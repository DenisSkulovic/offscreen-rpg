# ST-E1-06 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. READY (dependency-gated) per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; not commissioned; M01 reconciled; H01–H03 closed; no dispatch. Selected task: none. Serial T01 → T02. Predecessors: ST-E1-01, ST-E1-02, ST-E1-03, ST-E1-04, ST-E1-05. [Group](../../../../../designs/archive/storyteller-mission/implementation-record/README.md) · [Construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) · [Proof](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Expose one additive package entrypoint | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and 01–05 exact joined source/test receipts verified. Change entry only: no ./narrative-v1 manifest export or new index yet; previous source-only receipts intact.

May write: `packages/storyteller/src/narrative-v1/index.ts`, `packages/storyteller/package.json`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §6; `packages/storyteller/package.json`; `packages/storyteller/tsconfig.json`; `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/interpret.ts`.

Algorithm: Add explicit manifest subpath with existing types/default convention only; index named runtime exports exactly three functions, type-only declared local DTOs; no wildcard/root or helpers. Existing manifest fields/lock importer byte meaning unchanged, no dependency changes. No consumer activation. Verify actual joined predecessors; return if unexpected collision.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T02/acceptance lead run A1–A9 after assembly.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Author export/closure test and perform assigned acceptance handoff | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt complete in this same Change worktree (not a Change join); 01–05 exact joined source/test receipts intact; accepted readiness and explicit commission remain. Exactly one new ./narrative-v1 manifest subpath and matching index with three named runtime exports now present, all 17 legacy exports and every other manifest field/dependency/lock obligation unchanged. No self-join required.

May write: `packages/storyteller/test/narrative-v1-export.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §6; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §§3 (06 T02),4; `packages/storyteller/package.json`; `packages/storyteller/src/narrative-v1/index.ts`; `packages/storyteller/test/storyteller.test.ts`.

Algorithm: Author export test using createRequire(__filename) to resolve/load exact self-subpath, compare enumerable runtime keys and strict function identity with direct relative content/prepare/interpret imports, execute three supplemental routing negatives. Verify all pinned legacy export definitions and resolution without invoking providers; unchanged manifest fields/deps/lock. Traverse new compiled literal import/require closure per §6, only local files and exact node:crypto/node:util/zod leaves, reject nonliteral/unresolved/other edges. Acceptance lead executes all six new and legacy tests once on exact assembled 06 head before join.

Test / source gate: Author test source only. Parent/acceptance lead (not child) runs three exact commands in [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §4 at exact committed assembled 06 Change head, all exits 0 and six new plus legacy suites execute; identity check binds public-boundary tests to exported functions. No self-join, native or funded proof.

Negative / downstream discriminator: Actual A1–A9 compiled gate before 06 acceptance; no main join or owner acceptance inferred. Stop on any failure, unexpected import, absent dependency or changed consumer mapping.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
