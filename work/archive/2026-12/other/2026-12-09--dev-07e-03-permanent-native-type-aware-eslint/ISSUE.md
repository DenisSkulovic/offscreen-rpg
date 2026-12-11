# DEV-07E-03 | Permanent native type-aware ESLint enforcement

**State: Done at source scope (2026-12-09).** ChatGPT **ACCEPT** of published candidate `dc97429a55676e7b4691cd632e18b96943802f6b` on `change/DEV-07E-03-permanent-native-type-aware-eslint`; M01, L01 and L02 resolved. Implementation `f99c6411ee`; M01 evidence recovery `93126bd6eb9342fadb8675a915cb4c4d9af8d96f`; prior review candidate `3058cc7784e9458e3f416eca9b8431c58063407e`. Planner baseline `5fd486a40bcbe2a140008461529abe91991c193d`; join refresh base `fae502b579e63354bceb5cd594820a24945c70d7` on `origin/main`. Joined `main` at `c0c2d892d54c83c38cef92468b286000374cf573`. Compact direct Change: configuration-only activation of the five [DEV-07E-01](../2026-12-09--dev-07e-01-native-type-aware-eslint/ISSUE.md) selected rules on bounded backend production `src/` scopes. No source fixes, no CI, no preset adoption (`strictTypeChecked` / `stylisticTypeChecked` remain out of scope).

## Custody

| Field                        | Value                                                                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integration target           | `main`                                                                                                                                                                                 |
| Planner baseline             | `5fd486a40bcbe2a140008461529abe91991c193d`                                                                                                                                             |
| Independent review candidate | `3058cc7784e9458e3f416eca9b8431c58063407e`                                                                                                                                             |
| M01 evidence recovery commit | `93126bd6eb9342fadb8675a915cb4c4d9af8d96f`                                                                                                                                             |
| Accepted published candidate | `dc97429a55676e7b4691cd632e18b96943802f6b`                                                                                                                                             |
| Pre-join integration tree    | `f5357838f` (includes `origin/main` refresh)                                                                                                                                           |
| Branch                       | `change/DEV-07E-03-permanent-native-type-aware-eslint`                                                                                                                                 |
| Worktree                     | `/home/dskul/projects/offscreen-rpg-dev-07e-03-typed-eslint`                                                                                                                           |
| Primary checkout             | Untouched (`change/ordinary-gameplay-usage-lane-coexistence`, unrelated dirty tree)                                                                                                    |
| `eslint.config.mjs` custody  | Reviewed candidate bytes restored after M01 baseline substitution (`sha256` `8ad61ff5…`); see [evidence/BASELINE-RECOVERY-PROVENANCE.json](evidence/BASELINE-RECOVERY-PROVENANCE.json) |

Prior DEV-07E-02A/B/C1/C2/C3 corrections are integrated on main; this Change assumes zero remaining five-rule production findings before activation.

## Maintained changes

| Path                                                  | Change                                                                                                                                               |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| [eslint.config.mjs](../../../../../eslint.config.mjs) | Named flat block `offscreen/backend-type-aware` immediately after mandatory `curly` braces; native `projectService` + five selected rules at `error` |
| [package.json](../../../../../package.json)           | New `lint:typed` script (scoped globs, maintained config, `--max-warnings 0`)                                                                        |

No dependency or lockfile edits. No second ESLint config file.

Because [eslint.quality.config.mjs](../../../../../eslint.quality.config.mjs) spreads the maintained root config, ordinary `pnpm lint` and `pnpm lint:quality` **also** apply the typed block on the five production `src/` scopes (in addition to `pnpm lint:typed`).

## Permanent coverage

Production `src/` only (244 linted files at qualification):

- `packages/ai/models/src/**/*.ts`
- `packages/commerce/usage/src/**/*.ts`
- `packages/domain/story-play/src/**/*.ts`
- `apps/api/src/**/*.ts`
- `apps/worker/src/**/*.ts`

**Excluded (unchanged):** package tests, integration harnesses outside `src/`, all `apps/web` and `packages/web` production code, repository-wide expansion of frontend typed presets, CI enforcement.

**Command:** `pnpm lint:typed` — uses root [eslint.config.mjs](../../../../../eslint.config.mjs), not the archived qualification overlay.

## Evidence provenance (M01 correction)

| Issue                          | Truth                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Earliest pre-activation JSON   | **145** production files on planner baseline config                                                  |
| First 244-file glob correction | Ran while **post-activation** `eslint.config.mjs` was still active                                   |
| Contaminated blobs             | `pre-standard.json`, `pre-typed-selected.json`, and `post-standard.json` shared Git blob `8aad1b7c…` |

**Recovery:** In the isolated worktree, [evidence/recover-baseline-evidence.mjs](evidence/recover-baseline-evidence.mjs) (historical evidence only; not a maintained verification command) substituted the exact baseline config from `5fd486a40`, captured fresh pre-activation JSON, verified baseline `--print-config` on `apps/api/src/main.ts` (no `projectService`, no five selected rules), then restored reviewed candidate `eslint.config.mjs` byte-for-byte.

`post-standard.json` was **not** rerun: genuine typed pre-activation output matches its blob and post-activation scoped diagnostics (7 errors, 5 warnings, zero five-rule findings).

## Pre-activation fresh qualification (stop condition)

Run on baseline `5fd486a4` before config edits. Build: `pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...` (PASS).

| Mode           | Config                                        | Exit | Files | Errors | Warnings | Fatals | Five-rule findings |  Peak RSS |    Wall |
| -------------- | --------------------------------------------- | ---: | ----: | -----: | -------: | -----: | -----------------: | --------: | ------: |
| Standard       | baseline `eslint.config.mjs`                  |    1 |   244 | **12** |    **1** |      0 |              **0** | ~0.66 GiB |  ~3.5 s |
| Typed selected | archived `eslint.qualify-selected.config.mjs` |    1 |   244 |  **7** |    **5** |      0 |              **0** |  ~1.8 GiB | ~11.5 s |

**Stop condition:** PASS — zero selected-rule violations and zero project-service failures in typed qualification.

**Genuine pre/post contrast:** Baseline standard mode still reports **5** Nest `consistent-type-imports` false positives (`apps/api` DI imports). Typed selected mode drops those under `projectService` and surfaces **5** unused legacy `eslint-disable` `(parser)` warnings instead—matching [DEV-07E-01](../2026-12-09--dev-07e-01-native-type-aware-eslint/ISSUE.md) reconciliation. No material unexplained regression beyond that expected swap.

Standard-rule debt on scopes (not blocking activation): `no-unused-vars` (6), `preserve-caught-error` (1), plus the unused-disable warnings above under typed measurement only.

Machine detail: [evidence/BASELINE-RECEIPT.json](evidence/BASELINE-RECEIPT.json), [evidence/BASELINE-RECOVERY-PROVENANCE.json](evidence/BASELINE-RECOVERY-PROVENANCE.json), raw JSON under [evidence/](evidence/).

## Post-activation qualification

| Check                                                        | Result                                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Five selected rules on scoped production `src/`              | **0** findings (maintained config JSON + `lint:typed` human output)                      |
| Project-service / parser fatals                              | **0**                                                                                    |
| `pnpm lint:typed`                                            | **exit 1** — residual **standard** debt (7 errors, 5 warnings); not five-rule violations |
| `pnpm lint:web` before activation                            | **exit 0** (~617 MiB peak, ~2.7 s)                                                       |
| `pnpm lint:web` after activation                             | **exit 0** (~1.0 GiB peak, ~5.6 s)                                                       |
| Full repository `lint` / `lint:quality` / tests / live stack | **NOT RUN** or **outstanding** (configuration-only)                                      |

### Residual `lint:typed` debt (standard rules + unused disables)

| Rule / kind                         | Count | Notes                                                                                                               |
| ----------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------- |
| `@typescript-eslint/no-unused-vars` |     6 | models `stream-guard.ts`; story-play `local-live-funding.ts`, `route-policy.ts`, `settle.ts`                        |
| `preserve-caught-error`             |     1 | `apps/api/src/bootstrap/story-runtime.ts`                                                                           |
| Unused `eslint-disable` (warnings)  |     5 | Legacy `consistent-type-imports` / `no-non-null-assertion` directives that type-aware API modules no longer trigger |

`--max-warnings 0` treats the five unused-disable warnings as failing exit even though selected rules are clean.

## Effective configuration proof

[evidence/PRINT-CONFIG-PROOF.json](evidence/PRINT-CONFIG-PROOF.json): seven **tracked** representatives (Models `packages/ai/models/src/execution/step-invoker.ts`, Usage dispatch, Story Play launch command, API/Worker mains, Story Play unit test, Web `apps/web/src/story-host/ordinary.tsx`). In-scope production files show all five rules at severity `2`, `no-floating-promises` options `{ ignoreVoid: false, checkThenables: true }`, `projectService: true`, `tsconfigRootDir` at repository root. Story Play unit test and `apps/web` omit typed rules and `projectService`.

Inline suppressions targeting the five selected rules in scoped production `src/`: **none** (repository search at activation).

## Native witness proof (maintained config)

Temporary specimens under `packages/ai/models/src/dev-07e-03-witness/` during proof only; removed before commit. Canonical sources preserved under [evidence/witness-sources/](evidence/witness-sources/).

| Case                                                            | Expected | Rule                                      |
| --------------------------------------------------------------- | -------- | ----------------------------------------- |
| Unhandled Promise                                               | Fail     | `no-floating-promises`                    |
| `void` discarded Promise                                        | Fail     | `no-floating-promises`                    |
| Unhandled structural thenable                                   | Fail     | `no-floating-promises` (`checkThenables`) |
| Async callback in void slot                                     | Fail     | `no-misused-promises`                     |
| `await` non-thenable                                            | Fail     | `await-thenable`                          |
| Switch with default, missing union case                         | Fail     | `switch-exhaustiveness-check`             |
| `throw` string                                                  | Fail     | `only-throw-error`                        |
| Awaited / caught promises, exhaustive switch, `throw new Error` | Pass     | —                                         |

**PASS** — [evidence/WITNESS-PROOF.json](evidence/WITNESS-PROOF.json) (unchanged; native specimens still valid).

## Runtime cost (scoped production `src/`)

| Phase                                               | Approx. peak RSS | Approx. wall |
| --------------------------------------------------- | ---------------: | -----------: |
| Pre standard (baseline config, no project service)  |        ~0.66 GiB |       ~3.5 s |
| Pre typed-overlay qualification                     |         ~1.8 GiB |      ~11.5 s |
| Post `lint:typed` (maintained config + typed block) |         ~1.8 GiB |      ~11.0 s |
| `lint:web` after activation                         |         ~1.0 GiB |       ~5.6 s |

Sequential execution used for heavy ESLint runs.

## Join-tree qualification (`origin/main` refresh merged)

Build: `pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...` — PASS.

| Check                                                   | Result                                                                                        |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| ESLint JSON on five production `src/` globs (245 files) | **7** errors, **5** warnings, **0** fatals; **0** five-rule findings                          |
| Residual standard rules (joined tree)                   | `no-unused-vars` **6**, `preserve-caught-error` **1**, unused `eslint-disable` warnings **5** |
| `pnpm lint:typed`                                       | **exit 1** (standard debt + `--max-warnings 0`; not five-rule violations)                     |
| `pnpm lint:web`                                         | **exit 0** (~1.0 GiB peak, ~5.9 s)                                                            |
| Typed lint wall / peak RSS (joined tree)                | ~11.0 s / ~1.79 GiB                                                                           |

Concurrent Usage and Story Play `main` changes were preserved; no new selected-rule violations introduced.

## Out of scope (outstanding)

CI gate for `lint:typed`; `strictTypeChecked` / `stylisticTypeChecked`; test-file typed lint; repairing residual standard-rule debt; full-repo `lint` / `lint:quality` qualification; automated test suite; frontend typed expansion.

## Proof summary

| Check                                                         | Result                                  |
| ------------------------------------------------------------- | --------------------------------------- |
| ChatGPT focused corrective confirmation                       | ACCEPT (`dc97429a5`)                    |
| Genuine pre-activation five-rule / project-service gate       | PASS (M01 recovered)                    |
| Permanent `offscreen/backend-type-aware` block + `lint:typed` | Implemented (accepted config unchanged) |
| Join-tree five-rule / project-service gate                    | PASS                                    |
| `--print-config` representatives                              | PASS (paths corrected)                  |
| Native witnesses                                              | PASS ([evidence](evidence/))            |
| Maintained production `src/` tree after witnesses             | No temporary specimens                  |
| Unrelated primary checkout                                    | Untouched                               |
