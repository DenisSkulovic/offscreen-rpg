# HEALTH-06 | Fast checks: one task cache for agents, hooks and CI, and parallel CI

**Type:** Improvement
**State:** Selected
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
- **Open decision:** a remote cache shared between the workstation and CI (Vercel Remote Cache, free, needs an account and a token as a GitHub secret). Not built until the owner decides and the task inputs are proven complete.

## Scope

- **In scope:**
  - **One shared local cache.** Turbo `cacheDir` sits under the git common directory, so all worktrees, the integration checkout and the hooks share it.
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
  - The remote cache (open decision).
  - Tasks with live effects (database, Temporal, Docker), which stay uncached by the invariant.
- **Removed or replaced:**
  - the `cache: false` entries that have no live effect;
  - the duplicate dependency-rule step;
  - `build:clean`, if every build starts clean.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                           |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No product behavior                                                                            |
| System        | Changed     | `engineering-environment.md` Bounds gains the CI objective; best-effort names the shared cache |
| Component     | Unchanged   | Unit builds keep their outputs and entries                                                     |
| Related pages | Changed     | `git-lifecycle.md` (landing wait), contributor guide for hooks                                 |

## Verification plan

- Before and after timings of real CI runs: cold, a one-unit change, and documentation only.
- **Cache correctness:** for each newly cached task, a changed input causes a miss, and the hit reproduces the fresh result (`--force` and compare). Tests for missing inputs: a root config change misses every lint.
- **Stale output:** removing a source file and rebuilding leaves no output for it.
- The structure gate passes, and the control change is reviewed.

## Progress

Planned after HEALTH-01 lands.
