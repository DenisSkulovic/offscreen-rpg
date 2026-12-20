# HEALTH-12 | Structure findings in `scripts/` and `tools/` are removed

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 ("ok so continue")

## Outcome

`scripts/repo-tools` (except the two gate files, owned by another change), `tools/verification`, `tools/storyteller-publish` and `tools/db-migrations` report no structure-rule finding in `pnpm check:structure`'s lint step. Behavior is identical.

## Requirements

- **Kind of change:** maintenance against the baseline (preventive). The unchanged requirements are the tools' own behavior, judged by each unit's existing tests, which do not change.
- **Open questions:** none.

## Scope

- **In scope:** refactoring the flagged functions and files (extract, flatten, split, group parameters).
- **Out of scope:** `scripts/repo-tools/check-structure.mjs` and `check-coverage.mjs` (gate area), `infra/`, any quality configuration or suppression.

## Specification impact

None. No requirement or public contract changes.

## Plan

One commit per unit: `tools/storyteller-publish`, `tools/db-migrations`, `tools/verification`, `scripts/repo-tools`.

## Verification plan

- ESLint with `eslint.quality.config.mjs` on each folder; each unit's own tests before and after.

## Footprint

Source files in the four folders only, plus new sibling modules where a file exceeds 300 lines.

## Progress

Baseline lint findings: `scripts/repo-tools` 54 (3 in `check-structure.mjs`), `tools/verification` 29, `tools/storyteller-publish` 13, `tools/db-migrations` 12.

Done: `tools/storyteller-publish` (13 to 0), `tools/db-migrations` (12 to 0), `tools/verification` (29 to 0), and in `scripts/repo-tools` check-trace, check-work, work-prune and check-commit-message (54 to 43).

Done in `scripts/repo-tools` part 2: stack-lifecycle, stack-preflight, stack-health, stack, stack-acceptance, offscreen and headlamp-kubeconfig (46 to 0 findings together). Each got characterization tests first (stub runners and stub binaries on PATH, no Docker, Kind or cluster), green before and after the refactor; they run in `pnpm docs:check`. Only the 3 findings in `check-structure.mjs` (gate area, owned by another change) remain, so the issue is Done for its scope.

**Found by review, left open:** `tools/db-migrations` `test` never runs `scripts/review-change.test.mjs`. That suite reads Git history and reports itself unavailable when the branch is behind `main`, so adding it to the unit run needs a hermetic fixture repository first.

**Resolved:** `scripts/repo-tools/stack-browser-proof.mjs` (`assessBrowserProof`) had no caller and no requirement. It came from DXK07 (b8fae1006): a fresh environment is accepted on a player journey, not on green Pods. That intent is now KUB-29, not built, and the function is kept as its judge ([release definition gaps](../../../../infra/kubernetes/README.md#known-gaps)).
