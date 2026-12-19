# HEALTH-09 | The structure rules, cognitive complexity and duplication detection cover tools, scripts and infrastructure code

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 (decision D5, approved as recommended)

## Outcome

`pnpm check:structure` applies the structure limits to `tools/`, `scripts/` and `infra/**/*.mjs` as it does to `apps/` and `packages/`, adds `sonarjs/cognitive-complexity` at 15, and a duplication check reports repeated code. No baseline entry is added.

## Requirements

- **Kind of change:** requirements change to the [engineering environment](../../../../docs/system/engineering-environment.md) ("Every file is checked") and the structure gate in [code quality](../../../../.agents/rules/code-quality.md#structure-gate). Written in both owners.
- **Open questions:** none; existing violations are reported by the gate and a candidate may not add one ([no hidden debt](../../../../docs/system/engineering-environment.md)).

## Scope

- **In scope:** `eslint.quality.config.mjs` globs and rule, `eslint-plugin-sonarjs` and `jscpd` as root dev dependencies and gate tools, cleanup of the code they flag.
- **Out of scope:** product source behavior.

## Plan

One control commit (`Quality-controls: declared`): globs, `sonarjs/cognitive-complexity` 15, `jscpd`, and the gate compares each file's later-rule count and each clone's text with the target's. Cleanup of the reported debt is routed to per-folder issues below (not yet created).

## Verification plan

- Each touched unit's own tests; `pnpm check:structure` passing on the final state; one refused case (a function above 15).

## Progress

Measured with the proposed config (the existing six limits plus `sonarjs/cognitive-complexity` 15, files `tools/**/*.{ts,mts,mjs}`, `scripts/**/*.mjs`, `infra/**/*.mjs`, tests excluded as in `apps` and `packages`), no baseline. Diagnostics, all rules:

| Folder                      | Diagnostics                                                                                | Cognitive complexity   |
| --------------------------- | ------------------------------------------------------------------------------------------ | ---------------------- |
| `infra/platform`            | 510                                                                                        | 75                     |
| `infra/verification`        | 101                                                                                        | 16                     |
| `scripts/repo-tools`        | 49                                                                                         | 9                      |
| `infra/development`         | 32                                                                                         | 3                      |
| `infra/environments`        | 31                                                                                         | 6                      |
| `tools/verification`        | 29                                                                                         | 4                      |
| `infra/images`              | 15                                                                                         | 4                      |
| `tools/storyteller-publish` | 13                                                                                         | 2                      |
| `tools/db-migrations`       | 12                                                                                         | 1                      |
| `infra/clusters`            | 9                                                                                          | 1                      |
| `infra/monitoring`          | 9                                                                                          | 1 (0 listed; see note) |
| `apps` and `packages`       | 11 new (cognitive complexity only); the existing limits stay in `eslint-suppressions.json` | 11                     |

Total in the new areas: 810 diagnostics; each row is reported debt for a per-folder cleanup issue. Duplication (`jscpd` 5.4.4, 15 lines and 100 tokens, tests and generated files excluded): 59 clones in JavaScript and TypeScript (0.76 % of lines), 7 in Python, plus large repeated blocks in vendored YAML.

Adding the 11 new cognitive-complexity findings in `apps` and `packages` also needs fixing there, since no suppression may be added. The gate prints 821 existing violations as reported and 7 existing clones (production code, tests excluded). Probes: the tree as is passes; a new function over 15 in `scripts/repo-tools/` is refused (`sonarjs/cognitive-complexity: 0 -> 1`); a copied file is refused as new duplicated code. Both probes reverted.

**Landed** with review 01 (ACCEPT WITH FIXES: a copy within one file passed; tool ranges; wording), all fixed, and a confirmation ACCEPT at `61799c412`. The gate takes about 18 s in all. Existing debt stays reported until the per-folder cleanups close it: 821 lint findings in the new areas and apps/packages complexity, 7 clones. Not covered: duplication in Python and YAML, and a copy that differs only in comments.

**Two stages.** The pre-push hook and the Structure gate run `main`'s gate, which lints with the candidate's configuration and has no report-only step for a newly introduced rule: it counted the 11 existing complexity findings in `apps/` and `packages/` as new. So the gate landed first (`b63bb9ff0`, stage 1), and stage 2 switches `sonarjs/cognitive-complexity` on, judged by the new gate. Stage 2 also fixes two hook defects found while landing: a push that only deletes refs ran every check, and type-aware lint of a large staged set exhausted Node's default heap in pre-commit.
