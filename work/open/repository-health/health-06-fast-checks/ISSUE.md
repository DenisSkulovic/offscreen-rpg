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
- **Open decision:** a remote cache shared between the workstation and CI (Vercel Remote Cache, free, needs an account and a token as a GitHub secret). Not built until the owner decides and the task inputs are proven complete.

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
  - The remote cache (open decision).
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

## Progress

Built on `change/health-06-fast-checks`; awaiting review (controls: `turbo.json`, `code.yml`, `eslint.config.mjs`, `.githooks/pre-push`).

- **Cached:**
  - package `lint` (inputs: ESLint configs, suppressions, every manifest), `lint:root`, the Web build (`.next/types` left to typecheck) and the Web typecheck;
  - cross-unit test inputs declared for Storyteller, the Worker and Admin.
- **Clean builds:** all 21 TypeScript builds run `@offscreen/config`'s `tsc-build.mjs`: tsc stages into its own `dist.next-*` folder, and on success `dist` is updated in place (changed files written, outputs of removed sources deleted).
- **Prettier** `--cache` (content strategy, so CI's fresh checkout can use it). **dependency-cruiser** `--cache` locally (metadata strategy; a new violation is still caught), `--no-cache` in CI.
- **CI:**
  - one setup action restores the Turbo cache;
  - `code` runs `pnpm check` (build, typecheck, lint, lint:root, test) in one graph, one task per core, then saves the cache;
  - `format` and `dependency-rules` are parallel jobs; the duplicate cruise is gone (one JSON cruise for the gate and the report);
  - the Storybook build moved to `design-system-browser`.
- **Hooks:**
  - `prepare` installs them;
  - pre-commit checks the staged files' format and lint (0.8 s for a format refusal, 3 s for a lint refusal);
  - pre-push adds the affected units' build, typecheck, lint and test.
- **Race fixed:** the schema check's scratch history (`tools/db-migrations/.check-schema-*`) was linted while it was being written; it is now ignored by git (so by the task hash) and by ESLint.
- **Local timings** (this workstation, concurrency 4):
  - full lint 67 s cold, 5 s warm;
  - format check 16 s cold, 5 s warm;
  - dependency rules 36 s cold, 1 s warm;
  - `pnpm check`, all 122 tasks: 52 s after a lint config change, 0 s when nothing changed.

**Review 01** (`d7a34d989`) returned REVISE; every finding is fixed:

- **H1:** replacing `dist` stopped `node --watch` after the first rebuild. Builds now run `@offscreen/config`'s `tsc-build.mjs`: it compiles to `dist.next`, writes only changed files into `dist`, and deletes outputs the sources no longer produce. The directory is never replaced: `node --watch` restarted 4/4 times, a removed source left no output, and a failed compile kept `dist`. It is called through `node_modules/@offscreen/config`, because a newly declared workspace binary is not linked into existing checkouts.
- **H2:** pre-commit used the structure gate's suppressions; it now uses `eslint.code-suppressions.json` like `lint:root`, and takes NUL-separated names.
- **H3:** further tests read `content/` and the Admin grants SQL. Every test task now hashes `content/**` and that file, replacing the per-package overrides.
- **H4:** generated route types had no owner. Web typecheck owns `.next/types` and `next-env.d.ts`, and Web lint depends on it.
- **H5:** `format` and `dependency-rules` become required checks at landing.
- **M:**
  - Prettier really uses the content strategy;
  - local `pnpm check` and pre-push run 4 tasks at once (4 is one per core on the CI runner);
  - the prune comment is corrected;
  - the jobs without Turbo tasks skip the cache restore;
  - `build:clean` is removed (`pnpm build --force` is the remedy, documented).
- **Open, owner:** the CI objective in Bounds.

`pnpm check`: 122/122 green, 164 s with every build hash new, 1 s warm.

Next: confirmation review, then CI timings measured on the `land/` run.
