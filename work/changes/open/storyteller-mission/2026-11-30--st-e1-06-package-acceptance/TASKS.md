# ST-E1-06 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. Proposed; M01 pre-freeze census reconciled; independent readiness pending, no dispatch. Selected task: none. Serial T01 → T02. Predecessors: ST-E1-01, ST-E1-02, ST-E1-03, ST-E1-04, ST-E1-05. [Group](../README.md) · [Construction](../CONSTRUCTION.md) · [Proof](../PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Expose one additive package entrypoint | Proposed (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01–05: all exact new modules and test sources joined; no public export yet; previous source-only receipts intact.

May write: `packages/storyteller/src/narrative-v1/index.ts`, `packages/storyteller/package.json`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §6; `packages/storyteller/package.json`; `packages/storyteller/tsconfig.json`; `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/interpret.ts`.

Algorithm: Add explicit manifest subpath with existing types/default convention only; index named runtime exports exactly three functions, type-only declared local DTOs; no wildcard/root or helpers. Existing manifest fields/lock importer byte meaning unchanged, no dependency changes. No consumer activation. Verify actual joined predecessors; return if unexpected collision.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T02/acceptance lead run A1–A9 after assembly.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Author export/closure test and perform assigned acceptance handoff | Proposed (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01–05: all exact new modules and test sources joined; no public export yet; previous source-only receipts intact.

May write: `packages/storyteller/test/narrative-v1-export.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §6; [../PROOF.md](../PROOF.md) §4; `packages/storyteller/package.json`; `packages/storyteller/src/narrative-v1/index.ts`; `packages/storyteller/test/storyteller.test.ts`.

Algorithm: Use actual compiled package self-resolution from test via require.resolve/createRequire and import new subpath; assert exactly named runtime exports, all existing manifest export definitions equal pinned baseline (list from actual package manifest), same dependencies and no root/wildcard. Traverse compiled new entry import/require closure (TS emitted literal requires or static imports, fail any dynamic require/import or unresolved relative edge); allow only local narrative-v1 files plus node:crypto/node:util, node builtins required by these or Zod external root (treat pinned third-party as leaf); no legacy/game/DB/Core/Temporal/provider/fs/network. Verify direct old subpaths resolve without executing live transport. Use actual package and no fake consumer. Parent/acceptance lead executes assigned group PROOF §4 once after source assembly, records test counts and exits, no worker broad suite.

Test / source gate: Author assigned test source. Parent/acceptance lead (not child) runs the three exact commands in [group PROOF §4](../PROOF.md#4-construction-allocation-and-commands) against assembled target, per explicit later commission. Each exit 0 and all new/legacy suites execute. No native/funded proof.

Negative / downstream discriminator: Actual A1–A9 compiled gate before 06 acceptance; no main join or owner acceptance inferred. Stop on any failure, unexpected import, absent dependency or changed consumer mapping.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
