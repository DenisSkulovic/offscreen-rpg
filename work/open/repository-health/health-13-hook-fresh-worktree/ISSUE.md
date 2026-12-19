# HEALTH-13 | Pre-commit lint works in a fresh worktree

**State:** Done
**Kind:** Maintenance against the baseline (corrective)
**Epic:** [Repository health](../EPIC.md)
**Selected by:** owner, 2026-12-19 ("ok sure, continue")

## Outcome

A commit in a fresh clone or worktree is no longer refused by type-aware lint because a staged file imports a workspace package whose `dist/` was never built.

## Requirements

Unchanged: the pre-commit hook checks staged files' formatting and lint ([verification](../../../../.agents/rules/verification.md)); CI is unaffected because its `lint` task depends on `build`.

## Scope

`.githooks/pre-commit` only.

## Specification impact

None: the hook's required behavior is unchanged; this fixes a defect in meeting it.

## Plan

Before lint, when lintable files are staged, run `turbo run build --filter='[HEAD]'` (packages with staged or uncommitted changes, plus their dependencies through `^build`): a cache hit in a built worktree, a real build in a fresh one.

## Verification plan

Stage an edit to `tools/db-migrations/scripts/check-schema.mjs` (which imports its own `dist/`) in a worktree with no `dist/`, run the hook, time it.

## Footprint

`.githooks/pre-commit`: +5 lines.

## Progress

- Found while landing HEALTH-12: the hook refused the squash in a fresh landing worktree with `n/no-missing-import` and unsafe-type errors.
- Verified: in a worktree with no `tools/db-migrations/dist`, the hook passed in 3 s (dist restored from the shared cache); a second run took 2 s.
- Review 01 REVISE: `--affected` depended on a local `main` and built dependents lint never needs, and `>/dev/null` hid the compiler errors of a failed build. Fixed: `--filter='[HEAD]'`; build output is printed when it fails. Re-verified: a valid change with no `dist/` passes in 2 s; a staged type error stops the commit and shows `error TS2322`.
