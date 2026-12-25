# RS-07 | The same lint runs in Oxlint

**Type:** Tooling
**State:** Done
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/oxlint-trial`
**Selected by:** owner, 2026-12-25, with a yes to change the protected quality controls listed under Scope

## Outcome

Everyday lint, the commit hook, the push checks and CI run Oxlint. It refuses what ESLint refused, except the four minor rules of the [trial](../evidence/oxlint-trial.md), in a fraction of the time and memory.

## Requirements

- **Kind of change:** maintenance (perfective) of the quality controls. Judged by the strict checking of the [engineering environment](../../../../docs/system/engineering-environment.md) and by the lint cases, whose rules do not change.
- **Open questions:** none.

## Scope

- **In scope:** `oxlint` and `oxlint-tsgolint` as development dependencies; `oxlint.config.ts`, `oxlint.server.config.ts` and our own rules in `scripts/lint/`; the lint scripts, the commit hook, `turbo.json` and the lists of the structure gate; a refusal of comments in Oxlint's own spelling; the compiler settings that the type engine rejects.
- **Out of scope:** the structure gate's complexity rules, which stay on ESLint with their baseline; stricter or new rules, except the two that replace a lost one.
- **Removed or replaced:** `eslint.config.mjs`, `eslint.server.config.mjs`, `eslint.code-suppressions.json` and the dependency `globals`.

## Specification impact

| Specification | Disposition | Evidence or decision                                               |
| ------------- | ----------- | ------------------------------------------------------------------ |
| Product       | Unchanged   | No behavior changes                                                |
| System        | Changed     | A rule the linter cannot run is left out with its reason beside it |
| Component     | Unchanged   | The rules are the harness's                                        |
| Related pages | Changed     | The rules name the new files and command                           |

## Plan

1. The lint cases run through Oxlint and fail, because it has no configuration.
2. The configuration, until they pass; then the hooks, scripts and gate.

## Verification plan

- **Acceptance criteria:** the lint cases pass; every rule of the trial still finds its planted mistake, except the four; the whole repository passes.
- **Checks:** the lint cases, the gate's witness, `pnpm lint`, a commit and a push through the hooks.

## Footprint

| Lines              | Expected added | Expected removed | Actual added | Actual removed |
| ------------------ | -------------- | ---------------- | ------------ | -------------- |
| Tool configuration | 1700           | 1750             | 804          | 522            |
| Tests              | 150            | 40               | 405          | 131            |

## Progress

- 2026-12-25: for all 2,869 linted files the rules that ESLint and Oxlint have on were compared one by one. The same rules are on, with these differences, which the configuration explains: `@eslint-react/no-implicit-key`, `no-implicit-ref`, `no-unused-props` and `@tanstack/query/no-void-query-fn` are gone; `strict-boolean-expressions` in web code and `offscreen-server/ignored-result` replace `no-leaked-conditional-rendering` and `sonarjs/no-ignored-return`; `react-hooks/config`, `react-hooks/gating`, `no-octal` and `no-dupe-args` have nothing to find here; `.dependency-cruiser.cjs` has no naming rule.
- 2026-12-25: planted mistakes of 166 rules through both linters: Oxlint misses only the rules named above. Its `no-useless-assignment` found two of four places in one file.
- 2026-12-25: the lint of the whole repository takes about 17 seconds in one run; the 177 lint cases take 5.5 seconds in one start of Oxlint.
- 2026-12-25: running every unit's lint at once froze the owner's workstation. Lint now uses two threads and two compiler or lint tasks run at once; two threads are as fast as four.
- 2026-12-25: the gate refused the foundation conversion below this branch: two methods were too long in the new SQL layout, and exports that only the requirements name (TV-11, TV-12, TV-25) looked unused. The statements are judged by DB-20, DB-28 and the store's integration cases, which pass (db 30, text-versioning 19).
- 2026-12-25: independent review of the built result: two High findings, both ways to switch lint off unseen (comments in other spellings; configuration and ignore files in a folder). `lint-exceptions.check.ts` refuses both, and the gate protects it. The configuration package now has a lint task.
- 2026-12-25: on `main` (6e612a624c). It had also set `noEmit` for the API's release build; corrected with a test in [RS-08](../rs-08-fast-checks/ISSUE.md).

## Verification record

| Check                                                 | Result                                             |
| ----------------------------------------------------- | -------------------------------------------------- |
| The lint cases through Oxlint without a configuration | FAIL, 179 of 180                                   |
| The lint cases with the configuration                 | PASS, 177 cases                                    |
| The exception check                                   | PASS, 19 cases                                     |
| The gate's witness `check-structure`                  | FAIL, 4 then 2 cases; PASS with the protected list |
| Every unit's unit tests                               | PASS                                               |
| The structure gate, and lint of every unit            | PASS; run again by the push to `main`              |
| Independent review                                    | 2 High, 4 Medium and 4 Low findings; corrected     |
