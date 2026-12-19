# HEALTH-05 | A clone checks its own changes before commit and push, fast

**Type:** Improvement
**State:** Selected
**Blocked:** waits for HEALTH-01. It changes quality-control files, so its join needs `--allow-control-change` bound to its reviewed revision.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 (whole epic)

## Outcome

- `pnpm install` installs the hooks (a `prepare` script).
- **pre-commit** formats and lints only the staged files, in seconds.
- **pre-push** runs the structure gate and `turbo run lint typecheck test --affected` against `origin/main`. Turbo's cache makes an unchanged workspace free.
- `lint` is cacheable in Turbo, and CI restores the Turbo cache.

## Requirements

- **Kind of change:** requirements change to the process (`verification.md` today tells developers not to run unassigned checks), plus tooling.
- **Requirements built to:** the [engineering environment](../../../../docs/system/engineering-environment.md) engineering system; [git lifecycle](../../../../.agents/rules/git-lifecycle.md) enforcement points; [verification: who runs what](../../../../.agents/rules/verification.md#test-levels-and-who-runs-what).
- **Open questions:**
  - Which tool runs the staged checks. Recommended: `lint-staged`, the mainstream choice, under the existing `.githooks` path rather than Husky.
  - The local memory budget: affected runs keep to one heavy job at a time (`--concurrency`) so WSL does not stall.

## Scope

- **In scope:** `package.json` `prepare`; `.githooks/pre-commit`; `.githooks/pre-push`; the `turbo.json` `lint` cache and inputs; the CI cache step; the rule text in `verification.md` and `git-lifecycle.md`.
- **Out of scope:**
  - Coverage in hooks (epic D4).
  - Integration, durable and e2e suites. They stay at verification points and in CI because they need services.
- **Investigated source:** `.githooks/`, `turbo.json`, `.github/workflows/*.yml` at `e6c836bb8` ([tooling](../evidence/ci-and-work-state.md#tooling)).
- **Removed or replaced:** the uncached `lint` task setting; the sentence in `verification.md` that discourages local checks.

## Specification impact

| Specification | Disposition | Evidence or decision                                                   |
| ------------- | ----------- | ---------------------------------------------------------------------- |
| Product       | Unchanged   | No product behavior changes                                            |
| System        | Changed     | `engineering-environment.md`: local hooks and their scope              |
| Component     | Unchanged   | No unit set changes                                                    |
| Related pages | Changed     | `verification.md`, `git-lifecycle.md`, the fresh-clone bootstrap guide |

## Plan

1. Rule text first.
2. Make `lint` cacheable, keyed on the dependencies' build outputs, and measure a cold and a warm `pnpm lint`.
3. Add the hooks.
4. Measure a one-file change's pre-commit and pre-push times on the workstation.

## Verification plan

- **Acceptance criteria:**
  - A fresh clone has `core.hooksPath` set after install.
  - A staged formatting error is refused at commit.
  - A failing test in a changed workspace is refused at push; an unchanged workspace is a cache hit.
- **Checks:** `pnpm check:structure --allow-control-change <rev>`; timings recorded.

## Footprint

| Lines                           | Expected added | Expected removed | Actual added | Actual removed |
| ------------------------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code                    | 0              | 0                |              |                |
| Tests                           | 0              | 0                |              |                |
| Documentation and configuration | ~60            | ~10              |              |                |

## Progress

Proposed. Next: owner selection after HEALTH-01.
