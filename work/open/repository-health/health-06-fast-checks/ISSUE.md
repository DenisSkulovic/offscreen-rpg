# HEALTH-06 | Fast checks: one task cache for agents, hooks and CI, and parallel CI

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 ("we need to heavily optimize this")

## Outcome

- A check that already passed for the same inputs is not run again. The result is shared by every worktree, the local hooks, the locked merge and CI.
- When a merge changes a task's inputs or its dependencies' outputs, that task runs again, and only that task.
- CI runs its independent checks in parallel. Its wall time is that of the slowest job, not the sum of all of them.
- A build never leaves output from a removed source behind, so a cached or incremental result equals a fresh run.

## Requirements

- **Kind of change:** requirements change. `engineering-environment.md` Bounds today says "No quantitative limit or objective is set for check duration, CI duration or local resource use". It gains an objective.
- **Requirements built to:**
  - [engineering environment](../../../../docs/system/engineering-environment.md): tasks run correctly; correct scope (CI never depends on affected selection); "A cached result equals a fresh run"; "Every output has one owning task"; concurrent construction (a shared content-addressed store is allowed); the best-effort affected selection and local cache.
- **Proposed objective (owner threshold):**
  - CI wall time of about 3 minutes for a change touching one or two units;
  - under 1.5 minutes for a documentation-only change;
  - a cold full run may be slower.
- **Remote cache** (Vercel Remote Cache, shared between the workstation and CI): not built; see the decisions under Progress.

## Scope

- **In scope:**
  - **One shared local cache.** Already native: Turbo 2.10 keeps one cache in the primary checkout for every linked worktree ("using shared worktree cache"). Nothing to build; it was ineffective only because tasks were uncached or unstable.
  - **Every deterministic task cached, with declared inputs:**
    - `lint` (now `cache: false`, 214 s in CI), `lint:root`, the Web build and typecheck;
    - the dependency rules as a cached root task (now run twice in CI, 72 s each);
    - Prettier through its `--cache`.
  - **Builds that start clean.** A build removes the output it owns before it compiles, so no stale `dist` file survives. `tsc --incremental` left `story-play/dist/src/execution` behind, which hid a broken consumer until CI ran.
  - **CI keeps the Turbo cache** between runs (`actions/cache`, keyed by commit with fallback to `main`).
  - **CI is split** into parallel jobs: format, the Turbo graph (lint, typecheck, test and build in one invocation), dependency rules, infrastructure, database, identity, browser. The duplicate dependency-rule step goes.
  - **Local hooks (absorbs HEALTH-05):**
    - pre-commit formats and lints the staged files;
    - pre-push runs `turbo run lint typecheck test --affected` on the shared cache, plus the structure gate it runs today.
- **Out of scope:**
  - A remote cache (decided against for now, under Progress).
  - Tasks with live effects (database, Temporal, Docker), which stay uncached by the invariant.
- **Removed or replaced:**
  - the `cache: false` entries that have no live effect;
  - the duplicate dependency-rule step;
  - `build:clean` (removed; `pnpm build --force` covers the cache-hit case).

## Specification impact

| Specification | Disposition | Evidence or decision                                                                           |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No product behavior                                                                            |
| System        | Changed     | `engineering-environment.md` Bounds gains the CI objective; best-effort names the shared cache |
| Component     | Unchanged   | Unit builds keep their outputs and entries                                                     |
| Related pages | Changed     | the testing guide (pnpm check, hooks), the fresh-clone guide (rebuilding)                      |

## Verification plan

- Before and after timings of real CI runs: cold, a one-unit change, and documentation only.
- **Cache correctness:** for each newly cached task, a changed input causes a miss, and the hit reproduces the fresh result (`--force` and compare). Tests for missing inputs: a root config change misses every lint.
- **Stale output:** removing a source file and rebuilding leaves no output for it.
- The structure gate passes, and the control change is reviewed.

## Footprint

Squash `bb6e8a67c` against `8e80ec154`: 41 files, +520 −120.

| Kind                                                                                        | Files | Lines    |
| ------------------------------------------------------------------------------------------- | ----- | -------- |
| Configuration (workflows, setup action, Turbo, hooks, 21 manifests, ESLint, ignores)        | 30    | +219 −95 |
| Source (`packages/foundation/config/bin/tsc-build.mjs`)                                     | 1     | +70      |
| Tests (`@offscreen/config` CFG-5 to CFG-9)                                                  | 2     | +151 −3  |
| Documentation (engineering environment, guides, Config requirements and README, this issue) | 7     | +75 −21  |
| Generated (`pnpm-lock.yaml`: TypeScript peer of Config)                                     | 1     | +5 −1    |

Contracts changed: every TypeScript unit's `build` script; the `@offscreen/config` public surface (CFG-5, now with `./tsc-build`); the required checks on `main` (now also `format` and `dependency-rules`). Removed: `build:clean`, the per-package test input overrides of Storyteller, the Worker and Admin, and the duplicate dependency cruise. Riskiest piece: the in-place build command, which every unit's build and the dev watch loop depend on; CFG-6 to CFG-9 specify it.

## Progress

Done. Landed on `main` as `bb6e8a67c`; `format` and `dependency-rules` added to the required checks.

- **One task cache.** Turbo's shared worktree cache serves every worktree, the hooks and the merge; a merged commit re-runs only tasks whose inputs changed. CI restores and saves its own Turbo cache, also after a failed run. Local and CI caches are not shared: that needs a remote cache, an owner decision.
- **Cached tasks:** package `lint`, `lint:root`, the Web build and typecheck; every test task hashes `content/**` and the Admin grants SQL it may read.
- **Clean builds:** all 21 TypeScript builds run `@offscreen/config`'s `tsc-build.mjs` (CFG-6 to CFG-9): each build stages in its own folder and updates `dist` in place, so no stale output enters the cache and `node --watch` keeps restarting.
- **Prettier** and **dependency-cruiser** use their own caches locally; CI keeps Prettier's.
- **CI jobs in parallel:** `code` (`pnpm check`: build, typecheck, lint, lint:root, test in one graph, 4 at once), `format`, `dependency-rules`, `infrastructure`, `database`, `identity`, `design-system-browser`; the Storybook build moved to the last.
- **Hooks:** `prepare` installs them outside CI. pre-commit checks the staged files' format and lint (under 3 s); pre-push adds the affected units' build, typecheck, lint and test.
- **Race fixed:** the schema check's scratch history is ignored by git and ESLint.

**Measured.**

| Run                                        | `code` job  | Slowest job            | Run time (parallel jobs) |
| ------------------------------------------ | ----------- | ---------------------- | ------------------------ |
| Before (HEALTH-01, serial steps)           | about 8 min | `code`                 | about 8 min              |
| Cold (no cache to restore)                 | 455–538 s   | `code`                 | about 8–9 min            |
| Warm (branch cache, root manifest changed) | 118 s       | `infrastructure` 163 s | under 3 min              |
| pre-push, nothing changed                  | —           | —                      | 9 s (122/122 cached)     |

Cold runs happen once per branch until `main`'s runs have saved a cache. `infrastructure` (not a Turbo task) is now the slowest job and the next speed-up.

**Reviews:** 01 REVISE (watch loop, hook suppressions, undeclared test inputs, unowned route types, unrequired jobs), all fixed; confirmation ACCEPT WITH FIXES (shared staging folder), fixed; two staging confirmations; three control confirmations, the last at `b9918b9e5`. CFG-5 to CFG-9 were written after the build command, when the pre-push run failed CFG-5; their tests pass but were not seen failing first.

**Decisions** (owner delegated them, 2026-12-19): the CI objective in [Bounds](../../../../docs/system/engineering-environment.md) stands as written; both targets are met (docs-only 55 s after HEALTH-07). No remote cache for now: the slowest job is `infrastructure` (about 165 s, not a Turbo task), so sharing the local cache would save only the `code` job's first cold run of a change, at the cost of an external service and a secret. Revisit when `code` becomes the slowest job.
