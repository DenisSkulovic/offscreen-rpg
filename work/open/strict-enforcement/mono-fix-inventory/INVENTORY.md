# MONO-FIX-INV | working list

Snapshot at `cdcbae981`, 2026-12-11. This page is the index. The rows live in [evidence/](evidence/). A later chat reads this page and filters the evidence file. It does not rerun the repository lint to reconstruct the list.

**Clearing a slice.** Fix the code. Run that workspace's `eslint . --max-warnings 0` (or the matching command below). Delete the cleared rows from the evidence file and set the status here to `clear`. Line numbers are from the re-lint after the 2026-12-11 rule change, not from `cdcbae981`.

Filter example, from this directory:

```bash
awk -F '\t' '$1 == "apps/api" && $6 == "typescript"' evidence/lint.tsv
```

Columns: `workspace`, `file`, `line`, `column`, `rule`, `group`, `severity`, `message`. Groups: `typescript`, `naming-other`, `naming-snake-key`, `naming-wire-caps` (a variable copying a provider's caps, or `isOAuthEnvSatisfied`), `node`, `local-style`, `imports`, `react-a11y`, `framework`, `other`.

## Already clear

`packages/web/admin`, `packages/web/document-viewer`, `packages/web/http`, `packages/web/library`, `packages/foundation/object-storage`, `packages/web/story-workbench`, `packages/web/stories`, `packages/web/story-play`, `packages/domain/story-play`, `tools/verification`. Their lint exits 0. They have no rows.

## Lint | 1,368 rows | evidence/lint.tsv

Re-recorded 2026-12-11 after the naming and program-entry rules. The first snapshot had 5,616 rows. Copied keys, unused `_` bindings, class and story names, program shebangs and `process.exit`, and everything under `work/archive/` are no longer rows. What remains is a real miss against the current rules. Ten of the rows are warnings; `--max-warnings 0` still fails the script.

**Model.** `cheap` is a fast model: the edit is local and must not change behavior (renames, import style, braces, `void`, a described disable on an intentional empty stub). `careful` is a slower model: removing `!`, typing `any`, deleting a condition, an `async` with no `await`, a deprecated call, a floating promise, an experimental Node API, an architecture import, or an unused export. The wrong edit changes behavior or a boundary. `split` means both piles are large enough to assign separately. Cheap and careful counts are the rows in that workspace.

| Group       | Model   |  Rows | What it is                                                                                                                                                                                                                                                                                         |
| ----------- | ------- | ----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| typescript  | careful | 3,732 | Strict and stylistic typescript-eslint. Largest rules: `no-non-null-assertion` 845, `no-unsafe-member-access` 525, `restrict-template-expressions` 370, `require-await` 363. The mechanical subset (type-import style, `dot-notation`, `void`, empty stubs) is counted as cheap on each workspace. |
| local-style | cheap   |    75 | Nested ternaries, braces, undescribed disable comments.                                                                                                                                                                                                                                            |
| naming      | cheap   |    53 | Local `UPPER_CASE` and one-letter names (31), names with an underscore that are not an unused `_` binding (14, including `old_string`, `new_string`, `base_digest`, `REDIS_URL` and `close_`), and variables that copy a provider's caps (`imageID`, `podIP`) or say `isOAuthEnvSatisfied` (8).    |
| imports     | cheap   |    40 | Duplicate imports 37, three devDependency imports.                                                                                                                                                                                                                                                 |
| other       | cheap   |    26 | `no-useless-assignment` 7, `no-control-regex` 5, four unused disables, `preserve-caught-error` 4, `no-redeclare` 3, `no-empty` 3. The regex and caught-error rows are the exception: leave those for a careful pass.                                                                               |
| node        | careful |    16 | Experimental Node APIs on the declared `>=24.19.0 <25` range: `EventSource`, `module.register`, `module.registerHooks`, and `zlib` zstd. Allowing one is a product decision, not a rewrite.                                                                                                        |
| react-a11y  | careful |    16 | React and accessibility, including the 10 warnings. Keyboard and label fixes change what the control does.                                                                                                                                                                                         |
| framework   | careful |     5 | TanStack Query. Dependency arrays and query options.                                                                                                                                                                                                                                               |

| Workspace                              | Status | Model   | Total | Cheap | Careful |
| -------------------------------------- | ------ | ------- | ----: | ----: | ------: |
| packages/domain/story-play             | clear  | careful |     0 |     0 |       0 |
| packages/platform/document-collections | open   | careful |   485 |     0 |     485 |
| apps/web                               | open   | careful |   129 |     0 |     129 |
| root                                   | open   | careful |    48 |     0 |      48 |
| packages/domain/stories                | open   | careful |   110 |     0 |     110 |
| apps/api                               | open   | careful |    27 |     0 |      27 |
| packages/ai/models                     | open   | careful |    52 |     0 |      52 |
| packages/commerce/usage                | open   | careful |    82 |     0 |      82 |
| packages/domain/storyteller            | open   | careful |    72 |     0 |      72 |
| packages/foundation/temporal-payloads  | open   | careful |    67 |     0 |      67 |
| packages/web/story-play                | clear  | split   |     0 |     0 |       0 |
| packages/foundation/db                 | open   | careful |    32 |     0 |      32 |
| packages/web/design-system             | open   | careful |    49 |     0 |      49 |
| packages/platform/authn                | open   | careful |    27 |     0 |      27 |
| packages/web/stories                   | clear  | split   |     0 |     0 |       0 |
| packages/web/authn                     | open   | careful |    14 |     0 |      14 |
| packages/foundation/cache              | open   | careful |    25 |     0 |      25 |
| tools/storyteller-publish              | open   | careful |    26 |     0 |      26 |
| tools/db-migrations                    | open   | careful |    26 |     0 |      26 |
| packages/commerce/entitlements         | open   | careful |    28 |     0 |      28 |
| packages/ai/agents                     | open   | careful |    19 |     0 |      19 |
| tools/api-integration                  | open   | careful |    13 |     0 |      13 |
| packages/foundation/observability      | open   | careful |     7 |     0 |       7 |
| packages/domain/admin                  | open   | careful |    15 |     0 |      15 |
| packages/foundation/text-versioning    | open   | careful |    17 |     0 |      17 |
| packages/domain/content-packages       | open   | careful |    14 |     0 |      14 |
| apps/worker                            | open   | careful |     4 |     0 |       4 |
| packages/web/story-workbench           | clear  | cheap   |     0 |     0 |       0 |
| tools/verification                     | clear  | cheap   |     0 |     0 |       0 |

`root` is everything outside `apps/`, `packages/` and `tools/`. 132 of its 145 rows are under `infra/`.

## Dependency rules | 13 errors | evidence/lint-deps.txt

Recorded after the packages were built, which is the CI order. Status: open. **Model: careful.** These are package boundaries. A rename does not fix them.

| Rule                      | Rows | Where                                                                                                                   |
| ------------------------- | ---: | ----------------------------------------------------------------------------------------------------------------------- |
| web-peer-isolation        |    4 | `packages/web/story-play` (3) and `packages/web/stories` (1) import `packages/web/authn`                                |
| no-cross-package-relative |    9 | `tools/verification` reaches into `infra/verification` (6); `apps/web/e2e/support` reaches into `infra/development` (3) |

No cycles. No other architecture law fired.

## Typecheck | 1 error

Status: open. **Model: careful.** One error, and the fix has to keep `exactOptionalPropertyTypes` intact.

`packages/foundation/temporal-payloads/test/unit/converter.test.ts:299` — `TS2412`, `undefined` is not assignable to `Error` under `exactOptionalPropertyTypes`. The other 53 typecheck tasks passed.

## Knip | evidence/knip.txt

Status: open. **Model: careful.** Thirty workspaces are on `knip-inherited.json`, so the structure gate does not treat their existing findings as a new violation. `pnpm knip` still fails. Deleting an export or a file needs a consumer check. Unused dependencies are the same kind of check.

| Kind                   | Count | Where it concentrates                                                                                   |
| ---------------------- | ----: | ------------------------------------------------------------------------------------------------------- |
| Unused exports         |   318 | `infra/platform` 114, `infra/verification` 38, `packages/domain/story-play` 24, `infra/environments` 18 |
| Unused files           |    54 | `packages/ai/models/src/execution/` 14, `infra/development` 9, `apps/web` 5                             |
| Unused exported types  |    35 | `packages/domain/story-play` 17, `packages/platform/document-collections` 12                            |
| Unlisted dependencies  |     8 | observability tests, and archived prototypes                                                            |
| Unused dependencies    |     4 | three in `packages/ai/models`, `zod` in `tools/api-integration`                                         |
| Unused devDependencies |     1 | `@testing-library/user-event` in `packages/web/document-viewer`                                         |
| Unlisted binaries      |     2 | `script`, `helmfile`                                                                                    |
| Unresolved imports     |     2 | an archived prototype                                                                                   |
| Duplicate exports      |     2 | `infra/platform/observability`, `packages/domain/story-play`                                            |

## Prettier | 8 files | evidence/prettier-unformatted.txt

Status: open (residual). **Model: split.** The 707-file snapshot and 153 follow-on paths are formatted; eight paths remain. Six are production sources at or past the `max-lines` cap (`operations.ts`, `settlement.ts`, four in `domain/story-play`); Prettier adds lines and fails `check:structure` (**careful**: format only with a line-budget fix or exemption). `pvc.yaml` is unparsable Go-template YAML (**careful** tooling: `.prettierignore` extension). `knip.json` is a quality-control file (no trailing newline by policy; do not hand-edit).
