# MONO-D01-04 | Native tasks with clean compiled-test outputs

**State: Done at source scope, 2026-12-06.** Commissioned in Claude Code and finished in Cursor. Source `4b243fda2` refreshed onto main `9ebbd74a4`. Independent diff review PASS. CI, pruned install, image build, DB/Redis/Temporal integration and native qualification remain NOT RUN. Not final Design acceptance. MONO-D01-05–08 are not commissioned. One independent readiness review at `e4d959c46`: READY WITH CONDITIONS (no Critical/High); M1 (P5 grep false hits) and M2 (`build/` lint ignore) corrected in PROOF P5 and T01. Lows recorded for the executor: rebind the base at dispatch (scripts matched HEAD); optional s5 observing the accepted residual; package-level vs root `pkg#task` `cache:false` is equivalent; T07 confirms long-line callers. Planning base `main` `3a23a33037b8d5906a6ca857305ff316bca10c31`. [Group](../../../../open/monorepo-engineering/README.md).

## Authority

- Accepted B2 scope: [owner acceptance](../../../../../designs/open/monorepo-engineering/OWNER-ACCEPTANCE.md) at `d8adcf42123276027dcb9caea51a6c7044465af8`, [A/B review](../../../../../designs/open/monorepo-engineering/AB-REVIEW.md) M03/M04.
- Owner decision D2, 2026-12-06: pnpm + Turborepo + dependency-cruiser, no Nx; clean compilation and test-output hygiene required; caching gated on output correctness.
- Cure evidence: [discriminator §B](../../../../../designs/open/monorepo-engineering/WAVE-VII-DISCRIMINATOR-PROOF.md#b-output-correctness-same-cure-in-both) and [selected design §5 output and cache policy](../../../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md#5-output-and-cache-policy), which awaits defense and ratification; this packet implements it and stays within ratified B2's "unproven caching off" rule.

## Outcome

No workspace test script executes a deleted or renamed test, and task dependencies are native Turbo edges instead of duplicated compiles.

1. **Clean production builds.** Every `tsc` production build removes its own `dist/` and compiles `src` only. Export and `main` paths stay unchanged.
2. **Clean test compilation.** The seven compiled-test workspaces compile `src` and `test` into a cleaned, package-owned `build/` and run tests from there. This follows the existing `packages/foundation/cache` pattern.
3. **Native TypeScript tests.** `tools/api-integration` runs its `.ts` tests directly on Node 24, following the existing `packages/ai/models` pattern, and no longer has a build output.
4. **No duplicated compile.** Each duplicated leading `pnpm run build &&` or `tsc &&` is removed where the Turbo `test → build` edge supplies the same thing. Direct callers move to filtered Turbo.
5. **Accepted B2 graph.** Add `.node-version` as a global input. Web, Authn Web and Design System tests depend on `^build` only. Retire `test:fast` (root 76 → 75 scripts). CI gets one full `pnpm test` step. Affected selection rejects the removed task name and validates the dry-run shape.

The per-workspace technique and the reason for each choice are in [SOURCE-MAP](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#workspace-census-and-technique).

**Caching** (design §5):

- Caching stays on for `tsc` package builds, other `typecheck` tasks and unit `test` tasks. Every `tsc` package meets the eligibility conditions: a clean compile, no wildcard or directory export, and no code that scans `dist`.
- `cache: false` is set natively for `@offscreen/web#typecheck` (it writes undeclared `.next/types`) and for `@offscreen/web#build` (`.next` restoration is not proven). `cache: false` is not concurrency protection: `next build` deletes `.next` while `next typegen` and `tsc` use `.next/types`, so `@offscreen/web#typecheck` also `dependsOn` the own-package `build` (native ordering; SOURCE-MAP §Cache). `build` does not depend on `typecheck`, so the release image build is unchanged.
- After the cure, no test task writes `dist`.

See SOURCE-MAP §Cache. This Change adds no cleanup wrapper, custom cache or scheduler.

## Scope and exclusions

**Actual scope (corrected 2026-12-06).** This Change is not source-tests only and does not exclude `apps/`: it edits `apps/{api,worker,web}/package.json` task scripts and `apps/{api,worker}/README.md`; package `package.json`, `tsconfig.json` and new `tsconfig.test.json` files; `tools/api-integration` scripts and tsconfig; root `package.json`, `turbo.json`, `eslint.config.mjs` and `.github/workflows/code.yml`; `scripts/repo-tools` command-surface and affected-selection files and tests; and current instructions. Application runtime behavior is unchanged. Proof is compilation and test-inventory checks, stale-sentinel negatives, cache and graph checks, the assigned Web build/typecheck proof and the assigned concurrent Turbo build/test proof (PROOF P1–P6). Only the write paths named in [TASKS](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/TASKS.md) change. The following are out of scope:

- runtime source
- lockfile and dependencies
- dependency-cruiser and C/D
- Dockerfiles
- DB integration execution
- d08 legacy scripts ([gap](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#gaps))
- wiki self-test fixtures
- historical receipts

## Custody and dependencies

**Shared root files.** Root `package.json`, `turbo.json` and `.github/workflows/code.yml` are MONO-owned. Edit them serially with INFRA B1 root-command edits (`work/changes/open/infra-operational-ownership/`, being drafted). Whichever Change joins second rebases onto the other's result and does not overwrite it.

**Prerequisites.**

- A1 and B1: satisfied (archived).
- A2: required only for joint acceptance.

**Overlap with MONO-D01-08.** [Design §8](../../../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md#8-construction-sequence-planned-not-commissioned) also lists `globalDependencies` under D01-08, which later retires `affected-check`. Ratified B2 assigns the `.node-version` input to this Change, so it stays here. T06 is limited to keeping `affected-check` consistent after `test:fast` is removed, plus the ratified dry-run validation. Design defense reconciles §8.

**Incoming construction.** Wave V and Wave VI each add or change workspace test scripts ([drift](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#incoming-construction-drift)). If either lands before dispatch, the planner refreshes the affected SOURCE-MAP rows. Dispatch stops until then.

## Execution

One coordinator runs tasks serially, T01 → T07, with no child swarm.

- Proposed target: `implementation/monorepo-engineering`.
- Proposed branch: `change/mono-d01-04-tasks`, in a linked worktree.
- The existing branch guard, join lock, archive and worktree retirement apply.

The parent reads this file and TASKS. A worker reads one card plus the named SOURCE-MAP and PROOF sections.

No paid calls, live services, installs beyond the frozen workspace install, destructive operations outside owned generated `dist/` and `build/` directories, or unrelated edits.

## Proof and closure

[PROOF](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/PROOF.md) covers the following, from source tests only:

- baseline capture
- test-inventory equality
- export/build-output equality
- stale-sentinel negatives for each family
- graph dry-runs

CI, pruned image build, DB integration and native qualification are NOT RUN. They belong to the acceptance lead or owner.

**Closure.**

- T07 reconciles the current instructions. Within those instructions, the deferred-status sentence in `docs/technical/platform/verification-programmes.md` is the one this Change owns.
- The planner updates the [group README](../../../../open/monorepo-engineering/README.md) row.
