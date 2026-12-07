# MONO-D01-08 | Assigned proof

**Boundary.** Offline, in the linked Change worktree and disposable local clones, Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, after the frozen install. Observed 2026-12-07 on `implementation/monorepo-engineering` `1308aa084` (D01-05/-06 on main). CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P1 | Parity table (T01–T03)

For every case A1–A14: command, exit code, selected packages and tasks for the oracle and for native, and the class (equal, exceeds, narrower, empty). Pass: every code-path case is equal or exceeds; A5, A6, A10, A11 are error or all, never empty; A12 includes uncommitted and untracked changes; A14 selects zero code tasks in both; no silent empty selection. The final `globalDependencies` list and the files that invalidate every task hash are listed.

**Observed (T01–T03).** Each case ran in a fresh `git clone --local --no-hardlinks` of the Change worktree. The oracle was `node scripts/repo-tools/affected-check.mjs --base <b> --head <h>` (with `pnpm_config_verify_deps_before_run=false`, otherwise `pnpm exec turbo` tries to reinstall in the clone). Native was `TURBO_SCM_BASE=<b> TURBO_SCM_HEAD=<h> turbo run build typecheck test --affected --dry=json` using the worktree's Turbo 2.10.13; dirty cases set no head. Scale: 24 workspace packages, of which 22 define build, typecheck or test: 63 actionable tasks (`<NONEXISTENT>` placeholders excluded; 24 x 3 = 72 with them). A12 counts a package's own tasks only. The runner's raw output is not kept; the table below is the receipt. A5 selects 21 packages because the deleted package no longer exists.

| Case | Setup | Oracle (retired tool) | Native before T03 | Native after T03 | Class |
|---|---|---|---|---|---|
| A1 | edit design-system `button.tsx` | affected 5 | 5 pkg / 9 tasks | 5 pkg / 9 tasks | equal |
| A2 | edit `foundation/cache/src/index.ts` | affected 1 | 1 pkg / 3 tasks | 1 pkg / 3 tasks | equal |
| A3 | edit `foundation/config/typescript/base.json` | full 22 | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal |
| A4 | delete `cache/src/deadline.ts` | affected 1 | 1 pkg / 3 tasks | 1 pkg / 3 tasks | equal |
| A5 | delete `cache/package.json` | full 22 | 0 pkg / 0 tasks | 21 pkg / 60 tasks | equal |
| A6 | rename `foundation/cache` dir | full 22 | 1 pkg / 3 tasks | 22 pkg / 63 tasks | equal |
| A7 | lock importer bump (cache `redis`) | full 22 | 1 pkg / 3 tasks | 1 pkg / 3 tasks | narrower, within ratified requirement |
| A8 | catalog entry in `pnpm-workspace.yaml` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A9a | `.node-version` | full 22 | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal |
| A9b | `.npmrc` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A9c | `eslint.config.mjs` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A9d | `.github/workflows/code.yml` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A9e | root `package.json` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A9f | `turbo.json` | full 22 | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal |
| A9g | `scripts/repo-tools/module-graph.mjs` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A10 | missing base ref | full 22 | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal |
| A11 | shallow clone, base outside history | full 22 | 22 pkg / 63 tasks | 22 pkg / 63 tasks | equal |
| A12a | uncommitted tracked edit | full 22 | 1 pkg / 3 tasks | 1 pkg / 3 tasks | narrower, within ratified requirement |
| A12b | new untracked source file | full 22 | 1 pkg / 3 tasks | 1 pkg / 3 tasks | narrower, within ratified requirement |
| A13a | `infra/x.yaml` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13b | `content/rules/x.txt` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13c | `Tiltfile` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13d | `compose.yaml` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13e | `patches/x.patch` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13f | `.prettierrc.json` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13g | `scripts/dev-x.sh` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13h | `.githooks/pre-commit` | full 22 | 0 pkg / 0 tasks | 22 pkg / 63 tasks | equal |
| A13i | `.dependency-cruiser.cjs` | full 22 | - | 22 pkg / 63 tasks | equal |
| A13j | `.dockerignore` | full 22 | - | 22 pkg / 63 tasks | equal |
| A13k | `.editorconfig` | full 22 | - | 22 pkg / 63 tasks | equal |
| A13l | `.env.example` | full 22 | - | 22 pkg / 63 tasks | equal |
| A13m | `scripts/dev.sh` | full 22 | - | 22 pkg / 63 tasks | equal |
| A13n | `compose.redis.yaml` | full 22 | - | 22 pkg / 63 tasks | equal |
| A13o | `infra/sub/y.yaml` | full 22 | - | 22 pkg / 63 tasks | equal |
| D1 | `infra/README.md` (docs under a code root) | docs-only | - | 22 pkg / 63 tasks | exceeds (conservative) |
| D2 | `scripts/repo-tools/README.md` | docs-only | - | 22 pkg / 63 tasks | exceeds (conservative) |
| D3 | `content/NOTES.md` | full 22 | - | 22 pkg / 63 tasks | equal |
| D4 | `CHATGPT.md` (root markdown) | full 22 | - | 0 pkg / 0 tasks | native empty; non-code path (see note) |
| D5 | `work/designs/.../native-discriminator.py` (non-code specimen) | full 22 | - | 0 pkg / 0 tasks | native empty; non-code path (see note) |
| M1 | whitespace edit of one workspace manifest | affected 1 | - | 1 pkg / 3 tasks | equal |
| A14a | root `README.md` (docs-only) | docs-only | 0 pkg / 0 tasks | 0 pkg / 0 tasks | equal |
| A14b | clean diff | empty | 0 pkg / 0 tasks | 0 pkg / 0 tasks | equal |

**Findings.**
1. Before T03, native selected nothing (0 tasks) for A5, A8, A9b, A9c, A9d, A9e, A9g and every A13 path, where the oracle fell back to full. T03 closed those. The checkpoint discriminators below found further empty cases; the ones a global input cannot close remain open.
2. A10 and A11 (missing base, shallow clone with the base outside history) already selected everything natively with exit 0; no error and no empty selection.
3. A7, A12a and A12b are narrower than the oracle's blanket `full` but meet the ratified native requirement of design §6.4 (the changed package and its dependents; uncommitted and untracked changes included; never none). Native also exceeds the oracle on nothing there. No owner narrowing is claimed.
4. Manifest globs (`apps/*/package.json`, `packages/*/package.json`, `packages/*/*/package.json`, `tools/*/package.json`) are required: without them A5 selects nothing and A6 selects only the renamed package. Turbo applies them only to deletions and renames; an ordinary manifest edit (M1) still selects just that package, which matches the oracle.
5. Turbo ignores negated globs when `--affected` decides whether a global file changed (probed with exact and pattern negations, in clones with the config committed first), so documentation under `infra/`, `scripts/` and `content/` selects everything (D1, D2: the oracle selected nothing). It is over-selection, not narrowing, so it is kept; the negations still keep markdown out of the cache hash (a README edit leaves the task hash unchanged, a YAML edit changes it).
6. D4 and D5 are paths the oracle classed `unknown` and sent to full: a root markdown file outside its docs list, and a non-code specimen under `work/`. Native selects nothing. They are documentation and data, not code, so no glob was added. The independent review found more classes of this kind that the oracle sent to full and native now leaves empty: `.cursor/hooks/*.cjs`, `.claude/**`, `docs/**/*.json`, `NOTICE.md`. None is built, typechecked or tested by Turbo and none is referenced by a package script or workflow (not exhaustively verified); `.gitignore` and `.github/**` were added as globs. Non-ancestor bases were not observed. **Owner confirmation requested:** if strict parity is wanted for every non-workspace path, `work/**` and the root markdown files would need globs, at the price of full selection for every design edit.

**Final `globalDependencies` and cost.** `.node-version`, `.npmrc`, `package.json`, `pnpm-workspace.yaml`, `eslint*.mjs`, `.dependency-cruiser.cjs`, `.github/**` (markdown excluded), `.gitignore`, the four manifest globs, `scripts/**`, `infra/**`, `content/**`, `patches/**`, `Tiltfile`, `compose*.yaml`, `.dockerignore`, `.editorconfig`, `.env.example`, `.gitattributes`, `.prettierignore`, `.prettierrc.json`, `.githooks/**`, with `!scripts/**/*.md`, `!infra/**/*.md`, `!content/**/*.md` and `!patches/**/*.md`. Any change to a listed file invalidates every task hash, as the oracle's full fallback did. Markdown under those roots does not. `pnpm-lock.yaml` and `tsconfig*.json` are not listed: Turbo maps lockfile changes to the affected packages (A7) and the repository has no root `tsconfig*.json`; `packages/foundation/config/**` reaches every dependent natively (A3: 22 of 22).

6. D4 and D5 are paths the oracle classed `unknown` and sent to full. The checkpoint run closes them with explicit globs. `.cursor/**`, `.claude/**`, `.agents/**` and `docs/**` are documentation to the oracle (`isDocsPath` prefixes), so they correctly select nothing.

### Checkpoint discriminators

Observed on the refreshed target `40eb70d406` (main `2bd34cf565` merged) with the `turbo.json` committed in `0e2abf07f`. Each case used a fresh local clone. Native: `TURBO_SCM_BASE=<b> TURBO_SCM_HEAD=<h> turbo run build typecheck test --affected --dry=json` (Turbo 2.10.13). Oracle: `classifyChangedPath()` and `decideAffectedScope()` imported from `affected-check.mjs` and `ci-change-scope.mjs` at `1308aa084` (pure functions; the retired tool was not executed). All exits were 0. "Before" is the configuration at `40eb70d406`.

| Case | Changed | Oracle | Before | Candidate | Standing |
|---|---|---|---|---|---|
| G1–G3 | `.gitignore`, `.github/dependabot.yml`, `.github/PULL_REQUEST_TEMPLATE.md` | full | 63 tasks | 63 | equal |
| G4 | `.github/README.md` | docs | 63 | 63 | exceeds |
| T1 (A9) | new root `tsconfig.base.json` (no root `tsconfig*.json` exists today) | full | 0 | 63 | closed |
| R1–R4 | `CHATGPT.md`, `NOTICE.md`, `REPOSITORY-STRUCTURE.md`, `WORKFLOW.md` | full | 0 | 63 | closed |
| W1–W3 | `work/QUEUE.md`, a `work/tasks/**/TASK.md`, an undertaking `OVERVIEW.md` | full | 0 | 63 | closed |
| X | new `work/designs/**` specimen: cjs, mjs, ts, py, sh, patch, json, jsonl, yaml, tsv, txt | full | 0 | 63 each | closed |
| C1–C9 | `docs/*.json`, `.claude/*.json`, `.agents/*.md`, `.cursor/hooks/*.cjs`, markdown under `work/{changes,designs,sessions}`, `README.md`, `AGENTS.md` | docs | 0 | 0 | equal |
| V1 | `tools/verification/**` source | affected, then full on zero tasks | 0 | 0 | **open** |
| N1 | non-ancestor base; base side edits design-system, head edits cache | full | cache, 3 tasks | same | narrower: head-side changes only |
| N2 | non-ancestor base; base side edits cache, head edits docs | full | 0 | 0 | **open: silent empty** |
| N3 | base ahead of head by a cache edit (rewind) | full | 0 | 0 | **open: silent empty** |
| N4 | non-ancestor base; base side edits `.npmrc`, head edits docs | full | 0 | 0 | **open: silent empty** |
| N5 | base from an unrelated history | full | 63 | 63 | equal |

**Open exceptions (owner decision; no narrowing is approved).**
- N2–N4: Turbo compares from the merge base, so differences on the base side are invisible. `globalDependencies` cannot express this.
- V1: `@offscreen/verification` is selected (`turbo ls --affected`) but defines no build, typecheck or test task. A `globalDependencies` glob inside a workspace package did not change selection.
- A new root file, directory or `work/` extension that no glob lists selects nothing, where the oracle's `unknown` class selected full. This is inherent in an explicit list.

**Final `globalDependencies` (37 entries) and cost.** `turbo.json` is the list. Any listed file selects every package. Listed non-markdown files also invalidate every task hash, now including script and data files under `work/**`. Listed markdown does not: the negations keep it out of the hash (observed for `work/QUEUE.md`, `work/tasks/TEMPLATE.md` and the four root files). Root markdown is written as one brace pattern because literal file names stayed in the hash despite their negations. `pnpm-lock.yaml` is not listed: Turbo maps lockfile changes to affected packages (A7).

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

Per task: commit, diff paths, commands with exit code, P1 table, the final `globalDependencies` list with its cost note, and every NOT RUN item. An owner-approved narrowing, if any, is named with the approval reference; otherwise none.

## Observed P2–P4

| Check | Tested revision | Result |
|---|---|---|
| P2 surface and CI-scope tests | `34752d95c`, again `6691ab064` | PASS 9/9 |
| P2 grep for `repo:affected`, `affected-check` | `6691ab064` | only the retirement guard in `root-command-surface.test.mjs` |
| P2 root script count | `34752d95c` | one fewer (`repo:affected`) |
| P3 instructions | `0e2abf07f` | ENGINEERING and deployment paragraphs inspected; they name existing commands and observed behavior |
| P4 `lint:deps` | `6691ab064` | PASS, 0 errors, 12 warnings |
| P4 `lint:deps:test` | `6691ab064` | PASS 19/19 |
| P4 Turbo dry plans (`build`; `build typecheck test`) | `6691ab064` | parse, exit 0 |
| Scoped Prettier | `6691ab064` | `turbo.json`, `package.json` pass; `ENGINEERING.md` fails outside the edited section, as it does on main `2bd34cf565` |
| P4 `pnpm typecheck` | tree of `60427a715`, before the main refresh | PASS 34/34; NOT RERUN on the candidate |
| P4 `pnpm test` | base `1308aa084` and the tree of `60427a715` | `test --continue` fails only `content-packages` on both; NOT RERUN on the candidate |
| P4 `pnpm format:check` | none | NOT RUN |

Between `1308aa084` and `6691ab064`, the inputs under `apps`, `packages`, `tools/api-integration`, `tools/db-migrations`, the lockfile, the workspace file and `eslint.config.mjs` differ only by an observability README and the deletion of `tools/api-integration/scripts/d08-native*`. That bears on whether the older typecheck and test results still apply; it is not a new PASS.
