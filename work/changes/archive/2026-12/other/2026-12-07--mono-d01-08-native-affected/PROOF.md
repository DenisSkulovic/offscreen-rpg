# MONO-D01-08 | Assigned proof

**Boundary.** Offline, in the linked Change worktree and disposable local clones, Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, after the frozen install. Observed 2026-12-07 on `implementation/monorepo-engineering` `1308aa084` (D01-05/-06 on main). CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P1 | Native affected selection

**Requirement** (design §6.4, owner decision 2026-12-07: native Turbo Git-selection semantics; the bespoke conservative fallback is retired; global inputs are proportionate toolchain files, not a reproduction of the old path classification). Pass: package changes select the package and its dependents and not unrelated leaves; shared toolchain inputs select and re-hash every task; planning documents and investigation specimens re-hash nothing; a clean diff selects nothing; the task inventory is unchanged; missing or shallow history selects everything. Incomplete or empty plans in other cases are accepted, and an empty plan is never acceptance evidence.

### Final configuration

`globalDependencies`: `.node-version`, `.npmrc`, `pnpm-workspace.yaml`, `tsconfig*.json`, `packages/foundation/config/typescript/base.json`, `patches/**`.

Observed 2026-12-07 on target `1658f0178c` (main `fcb820b631` merged) with the `turbo.json` committed in `642f38d0a`. Each case used a fresh local clone, Turbo 2.10.13. The same `turbo run build typecheck test --dry=json` ran before and after one committed change, and task hashes were compared; selection added `--affected` with `TURBO_SCM_BASE`/`TURBO_SCM_HEAD`. All exits 0. Counts are actionable tasks.

| Case  | Change                                                                       | Inventory | Selected                                      | Hashes changed                    |
| ----- | ---------------------------------------------------------------------------- | --------- | --------------------------------------------- | --------------------------------- |
| M1    | shared TypeScript base                                                       | 63 → 63   | 63                                            | 63                                |
| M2    | `foundation/cache` source                                                    | 63 → 63   | 3 (cache only)                                | 3 (cache only)                    |
| M3    | design-system source                                                         | 63 → 63   | 9, including design-system, authn-web and web | 7 (design-system, authn-web, web) |
| M4a   | catalog entry in `pnpm-workspace.yaml`                                       | 63 → 63   | 63                                            | 63                                |
| M4b–e | `.node-version`; `.npmrc`; new root `tsconfig.base.json`; file in `patches/` | 63 → 63   | 63 each                                       | 63 each                           |
| M5    | `work/QUEUE.md`                                                              | 63 → 63   | 0                                             | 0                                 |
| M6    | existing `work/designs/**` Python specimen                                   | 63 → 63   | 0                                             | 0                                 |
| M7    | clean diff                                                                   | 63 → 63   | 0                                             | 0                                 |
| I1    | DB migration SQL (read by `db-migrations` tests)                             | 63 → 63   | 30                                            | 26, including `db-migrations`     |
| I2    | root `package.json` script                                                   | 63 → 63   | 0                                             | 0                                 |

Task IDs, commands, dependencies, outputs and cache settings of all 63 tasks are identical under this configuration, main's and the previous candidate's. Nothing in `turbo.json` outside `globalDependencies` changed.

**Control.** With the `base.json` entry removed, a change to that file still changed 63 of 63 hashes: Turbo already propagates `@offscreen/config` through its dependents. The entry is kept as the owner-specified list states; it is redundant on Turbo 2.10.13.

**Removed inputs.** A source search found no cached `build`, `typecheck` or `test` task reading a removed path outside its own workspace. `infra/` reads are in integration fixtures that these tasks do not run, `apps/*` `dev` and `start` scripts that call `scripts/dev.sh` are not cached tasks, and DB migration reads are covered by the dependency hash (I1). This is a source search, not a file-access trace.

## P2 | Retirement (T05)

1. `node --test scripts/repo-tools/root-command-surface.test.mjs` passes.
2. `git grep -n -E 'repo:affected|affected-check'` over `package.json`, `scripts`, `.github`, `.agents`, `docs`, `ENGINEERING.md`, `REPOSITORY-STRUCTURE.md`, `apps`, `packages`, `tools` returns nothing. `work/**` historical records, archive, ledger and sessions are not rewritten.
3. `scripts/repo-tools/ci-change-scope.test.mjs` passes unchanged.
4. Root script count: one fewer.

## P3 | Instructions (T04)

The rewritten ENGINEERING and deployment paragraphs name only commands that exist and behaviors recorded in P1; no sentence describes a removed tool or its prior state.

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm typecheck`; `pnpm test` with no new failure against the counts recorded on the dispatch tip before the Change; `node --test scripts/repo-tools/ci-change-scope.test.mjs scripts/repo-tools/root-command-surface.test.mjs`; `pnpm exec turbo run build --dry=json` parses.

## Receipt shape

Per task: commit, diff paths, commands with exit code, P1 table, the final `globalDependencies` list with its cost note, and every NOT RUN item. Owner-approved narrowing: the 2026-12-07 decision in P1.

## Observed P2–P4

| Check                                                                                                      | Tested revision                            | Result                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test scripts/repo-tools/root-command-surface.test.mjs scripts/repo-tools/ci-change-scope.test.mjs` | `71a3dbee8`                                | PASS 9/9                                                                                                                                                                                                                                                                              |
| `pnpm exec turbo run build typecheck test --dry=json`                                                      | `71a3dbee8`                                | exit 0; 63 actionable of 72                                                                                                                                                                                                                                                           |
| Scoped Prettier on `turbo.json`, ENGINEERING, deployment doc, design                                       | `71a3dbee8`                                | `turbo.json` and the deployment doc pass; ENGINEERING and the design fail, as they do on main `fcb820b631`                                                                                                                                                                            |
| P2 grep for `repo:affected`, `affected-check`                                                              | `6691ab064`                                | only the retirement guard in `root-command-surface.test.mjs`                                                                                                                                                                                                                          |
| P2 root script count                                                                                       | `34752d95c`                                | one fewer (`repo:affected`)                                                                                                                                                                                                                                                           |
| P4 `lint:deps`                                                                                             | `6691ab064`                                | PASS, 0 errors, 12 warnings                                                                                                                                                                                                                                                           |
| P4 `lint:deps:test`                                                                                        | `6691ab064`                                | PASS 19/19                                                                                                                                                                                                                                                                            |
| P4 `pnpm typecheck`                                                                                        | tree of `60427a715`                        | PASS 34/34; NOT RERUN since the main refreshes                                                                                                                                                                                                                                        |
| P4 `pnpm test`                                                                                             | base `1308aa084` and tree of `60427a715`   | `test --continue` fails only `content-packages` on both; NOT RERUN since                                                                                                                                                                                                              |
| P4 `pnpm format:check`                                                                                     | none                                       | NOT RUN                                                                                                                                                                                                                                                                               |
| Joint acceptance CI, pruned installs, release builds, DB integration                                       | none                                       | NOT RUN                                                                                                                                                                                                                                                                               |
| Source-checkpoint CI                                                                                       | `808a3a70a842cd3f10022bc86f791ad803ef3f8e` | FAIL: Code checks, Documentation checks, Repository maintenance (GitHub runs 47839348199, 47839348330, 47839348197); local comparison reports prior DB/infra/content/format/docs/maintenance failures and one new archived PROOF formatting warning. Joint acceptance is outstanding. |

## Earlier observations

These ran against earlier configurations. The selection behavior they record for Git history and uncovered paths does not depend on the global list; the per-path results for listed globs do not describe the final configuration.

### Oracle comparison (T01–T03)

**Observed (T01–T03).** Each case ran in a fresh `git clone --local --no-hardlinks` of the Change worktree. The oracle was `node scripts/repo-tools/affected-check.mjs --base <b> --head <h>` (with `pnpm_config_verify_deps_before_run=false`, otherwise `pnpm exec turbo` tries to reinstall in the clone). Native was `TURBO_SCM_BASE=<b> TURBO_SCM_HEAD=<h> turbo run build typecheck test --affected --dry=json` using the worktree's Turbo 2.10.13; dirty cases set no head. Scale: 24 workspace packages, of which 22 define build, typecheck or test: 63 actionable tasks (`<NONEXISTENT>` placeholders excluded; 24 x 3 = 72 with them). A12 counts a package's own tasks only. The runner's raw output is not kept; the table below is the receipt. A5 selects 21 packages because the deleted package no longer exists.

| Case | Setup                                                          | Oracle (retired tool) | Native before T03 | Native after T03  | Class                                  |
| ---- | -------------------------------------------------------------- | --------------------- | ----------------- | ----------------- | -------------------------------------- |
| A1   | edit design-system `button.tsx`                                | affected 5            | 5 pkg / 9 tasks   | 5 pkg / 9 tasks   | equal                                  |
| A2   | edit `foundation/cache/src/index.ts`                           | affected 1            | 1 pkg / 3 tasks   | 1 pkg / 3 tasks   | equal                                  |
| A3   | edit `foundation/config/typescript/base.json`                  | full 22               | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal                                  |
| A4   | delete `cache/src/deadline.ts`                                 | affected 1            | 1 pkg / 3 tasks   | 1 pkg / 3 tasks   | equal                                  |
| A5   | delete `cache/package.json`                                    | full 22               | 0 pkg / 0 tasks   | 21 pkg / 60 tasks | equal                                  |
| A6   | rename `foundation/cache` dir                                  | full 22               | 1 pkg / 3 tasks   | 22 pkg / 63 tasks | equal                                  |
| A7   | lock importer bump (cache `redis`)                             | full 22               | 1 pkg / 3 tasks   | 1 pkg / 3 tasks   | narrower, within ratified requirement  |
| A8   | catalog entry in `pnpm-workspace.yaml`                         | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A9a  | `.node-version`                                                | full 22               | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal                                  |
| A9b  | `.npmrc`                                                       | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A9c  | `eslint.config.mjs`                                            | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A9d  | `.github/workflows/code.yml`                                   | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A9e  | root `package.json`                                            | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A9f  | `turbo.json`                                                   | full 22               | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal                                  |
| A9g  | `scripts/repo-tools/module-graph.mjs`                          | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A10  | missing base ref                                               | full 22               | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal                                  |
| A11  | shallow clone, base outside history                            | full 22               | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal                                  |
| A12a | uncommitted tracked edit                                       | full 22               | 1 pkg / 3 tasks   | 1 pkg / 3 tasks   | narrower, within ratified requirement  |
| A12b | new untracked source file                                      | full 22               | 1 pkg / 3 tasks   | 1 pkg / 3 tasks   | narrower, within ratified requirement  |
| A13a | `infra/x.yaml`                                                 | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13b | `content/rules/x.txt`                                          | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13c | `Tiltfile`                                                     | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13d | `compose.yaml`                                                 | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13e | `patches/x.patch`                                              | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13f | `.prettierrc.json`                                             | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13g | `scripts/dev-x.sh`                                             | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13h | `.githooks/pre-commit`                                         | full 22               | 0 pkg / 0 tasks   | 22 pkg / 63 tasks | equal                                  |
| A13i | `.dependency-cruiser.cjs`                                      | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| A13j | `.dockerignore`                                                | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| A13k | `.editorconfig`                                                | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| A13l | `.env.example`                                                 | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| A13m | `scripts/dev.sh`                                               | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| A13n | `compose.redis.yaml`                                           | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| A13o | `infra/sub/y.yaml`                                             | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| D1   | `infra/README.md` (docs under a code root)                     | docs-only             | -                 | 22 pkg / 63 tasks | exceeds (conservative)                 |
| D2   | `scripts/repo-tools/README.md`                                 | docs-only             | -                 | 22 pkg / 63 tasks | exceeds (conservative)                 |
| D3   | `content/NOTES.md`                                             | full 22               | -                 | 22 pkg / 63 tasks | equal                                  |
| D4   | `CHATGPT.md` (root markdown)                                   | full 22               | -                 | 0 pkg / 0 tasks   | native empty; non-code path (see note) |
| D5   | `work/designs/.../native-discriminator.py` (non-code specimen) | full 22               | -                 | 0 pkg / 0 tasks   | native empty; non-code path (see note) |
| M1   | whitespace edit of one workspace manifest                      | affected 1            | -                 | 1 pkg / 3 tasks   | equal                                  |
| A14a | root `README.md` (docs-only)                                   | docs-only             | 0 pkg / 0 tasks   | 0 pkg / 0 tasks   | equal                                  |
| A14b | clean diff                                                     | empty                 | 0 pkg / 0 tasks   | 0 pkg / 0 tasks   | equal                                  |

Findings that still apply: A10 and A11 (missing base, shallow clone with the base outside history) select everything with exit 0. With only `.node-version` as a global input, deleting a workspace manifest (A5) selected nothing and renaming a workspace (A6) selected only the renamed package. Turbo ignores negated globs when `--affected` decides whether a global file changed.

### Checkpoint discriminators

Observed on the refreshed target `40eb70d406` (main `2bd34cf565` merged) with the `turbo.json` committed in `0e2abf07f`. Each case used a fresh local clone. Native: `TURBO_SCM_BASE=<b> TURBO_SCM_HEAD=<h> turbo run build typecheck test --affected --dry=json` (Turbo 2.10.13). Oracle: `classifyChangedPath()` and `decideAffectedScope()` imported from `affected-check.mjs` and `ci-change-scope.mjs` at `1308aa084` (pure functions; the retired tool was not executed). All exits were 0. "Before" is the configuration at `40eb70d406`.

| Case    | Changed                                                                                                                                            | Oracle                            | `40eb70d406` config | `0e2abf07f` config | Observation                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------- | ------------------ | -------------------------------- |
| G1–G3   | `.gitignore`, `.github/dependabot.yml`, `.github/PULL_REQUEST_TEMPLATE.md`                                                                         | full                              | 63 tasks            | 63                 | equal                            |
| G4      | `.github/README.md`                                                                                                                                | docs                              | 63                  | 63                 | exceeds                          |
| T1 (A9) | new root `tsconfig.base.json` (no root `tsconfig*.json` exists today)                                                                              | full                              | 0                   | 63                 | selected by the added glob       |
| R1–R4   | `CHATGPT.md`, `NOTICE.md`, `REPOSITORY-STRUCTURE.md`, `WORKFLOW.md`                                                                                | full                              | 0                   | 63                 | selected by the added glob       |
| W1–W3   | `work/QUEUE.md`, a `work/tasks/**/TASK.md`, an undertaking `OVERVIEW.md`                                                                           | full                              | 0                   | 63                 | selected by the added glob       |
| X       | new `work/designs/**` specimen: cjs, mjs, ts, py, sh, patch, json, jsonl, yaml, tsv, txt                                                           | full                              | 0                   | 63 each            | selected by the added glob       |
| C1–C9   | `docs/*.json`, `.claude/*.json`, `.agents/*.md`, `.cursor/hooks/*.cjs`, markdown under `work/{changes,designs,sessions}`, `README.md`, `AGENTS.md` | docs                              | 0                   | 0                  | equal                            |
| V1      | `tools/verification/**` source                                                                                                                     | affected, then full on zero tasks | 0                   | 0                  | empty                            |
| N1      | non-ancestor base; base side edits design-system, head edits cache                                                                                 | full                              | cache, 3 tasks      | same               | narrower: head-side changes only |
| N2      | non-ancestor base; base side edits cache, head edits docs                                                                                          | full                              | 0                   | 0                  | silent empty                     |
| N3      | base ahead of head by a cache edit (rewind)                                                                                                        | full                              | 0                   | 0                  | silent empty                     |
| N4      | non-ancestor base; base side edits `.npmrc`, head edits docs                                                                                       | full                              | 0                   | 0                  | silent empty                     |
| N5      | base from an unrelated history                                                                                                                     | full                              | 63                  | 63                 | equal                            |

N1–N4 (non-ancestor and rewound bases) and V1 (`tools/verification`) are the accepted limits of native selection.

## Independent review

ChatGPT source review of published candidate `784ce4ec85b3c8c2046ff6b83d1c6739be8eca9e`, relayed by the owner on 2026-12-07: **ACCEPT WITH MINOR CORRECTIONS** (Critical 0, High 0, Medium 2, Low 2). The reviewer reports verifying that Turbo task definitions, lockfile, CI workflow and CI classifier are unchanged, the legacy analyzer is retired and MONO-07 implementation source is excluded. Corrections confirmed by ChatGPT.

| ID  | Severity | Finding                                                                                          | Disposition             |
| --- | -------- | ------------------------------------------------------------------------------------------------ | ----------------------- |
| M01 | Medium   | obsolete fallback instructions in the archived Change                                            | corrected               |
| M02 | Medium   | outstanding full verification had no explicit receiving boundary                                 | corrected in design §10 |
| L01 | Low      | stale design and construction standing                                                           | corrected               |
| L02 | Low      | the shared TypeScript global input is redundant under the observed native dependency propagation | deliberately retained   |

The corrections after `784ce4ec85` are documentation only; the reviewed candidate with them is `e83ee7d7fd`.
