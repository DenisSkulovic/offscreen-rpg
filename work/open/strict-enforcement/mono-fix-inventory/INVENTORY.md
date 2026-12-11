# MONO-FIX-INV | working list

Snapshot at `cdcbae981`, 2026-12-11. This page is the index. The rows live in [evidence/](evidence/). A later chat reads this page and filters the evidence file. It does not rerun the repository lint to reconstruct the list.

**Clearing a slice.** Fix the code. Run that workspace's `eslint . --max-warnings 0` (or the matching command below). Delete the cleared rows from the evidence file and set the status here to `clear`. Line numbers are from the re-lint after the 2026-12-11 rule change, not from `cdcbae981`.

Filter example, from this directory:

```bash
awk -F '\t' '$1 == "apps/api" && $6 == "typescript"' evidence/lint.tsv
```

Columns: `workspace`, `file`, `line`, `column`, `rule`, `group`, `severity`, `message`. Groups: `typescript`, `naming-other`, `naming-snake-key`, `naming-wire-caps` (a variable copying a provider's caps, or `isOAuthEnvSatisfied`), `node`, `local-style`, `imports`, `react-a11y`, `framework`, `other`.

## Already clear

`packages/web/admin`, `packages/web/document-viewer`, `packages/web/http`, `packages/web/library`, `packages/foundation/object-storage`, `packages/web/story-workbench`, `packages/web/stories`, `packages/web/story-play`, `tools/verification`. Their lint exits 0. They have no rows.

## Lint | 3,743 rows | evidence/lint.tsv

Re-recorded 2026-12-11 after the naming and program-entry rules. The first snapshot had 5,616 rows. Copied keys, unused `_` bindings, class and story names, program shebangs and `process.exit`, and everything under `work/archive/` are no longer rows. What remains is a real miss against the current rules. Ten of the rows are warnings; `--max-warnings 0` still fails the script.

**Model.** `cheap` is a fast model: the edit is local and must not change behavior (renames, import style, braces, `void`, a described disable on an intentional empty stub). `careful` is a slower model: removing `!`, typing `any`, deleting a condition, an `async` with no `await`, a deprecated call, a floating promise, an experimental Node API, an architecture import, or an unused export. The wrong edit changes behavior or a boundary. `split` means both piles are large enough to assign separately. Cheap and careful counts are the rows in that workspace.

| Group | Model | Rows | What it is |
| --- | --- | ---: | --- |
| typescript | careful | 3,732 | Strict and stylistic typescript-eslint. Largest rules: `no-non-null-assertion` 845, `no-unsafe-member-access` 525, `restrict-template-expressions` 370, `require-await` 363. The mechanical subset (type-import style, `dot-notation`, `void`, empty stubs) is counted as cheap on each workspace. |
| local-style | cheap | 75 | Nested ternaries, braces, undescribed disable comments. |
| naming | cheap | 53 | Local `UPPER_CASE` and one-letter names (31), names with an underscore that are not an unused `_` binding (14, including `old_string`, `new_string`, `base_digest`, `REDIS_URL` and `close_`), and variables that copy a provider's caps (`imageID`, `podIP`) or say `isOAuthEnvSatisfied` (8). |
| imports | cheap | 40 | Duplicate imports 37, three devDependency imports. |
| other | cheap | 26 | `no-useless-assignment` 7, `no-control-regex` 5, four unused disables, `preserve-caught-error` 4, `no-redeclare` 3, `no-empty` 3. The regex and caught-error rows are the exception: leave those for a careful pass. |
| node | careful | 16 | Experimental Node APIs on the declared `>=24.19.0 <25` range: `EventSource`, `module.register`, `module.registerHooks`, and `zlib` zstd. Allowing one is a product decision, not a rewrite. |
| react-a11y | careful | 16 | React and accessibility, including the 10 warnings. Keyboard and label fixes change what the control does. |
| framework | careful | 5 | TanStack Query. Dependency arrays and query options. |

| Workspace | Status | Model | Total | Cheap | Careful |
| --- | --- | --- | ---: | ---: | ---: |
| packages/domain/story-play | open | careful | 1920 | 164 | 1756 |
| packages/platform/document-collections | open | careful | 523 | 67 | 456 |
| apps/web | open | split | 161 | 68 | 93 |
| root | open | split | 145 | 107 | 38 |
| packages/domain/stories | open | careful | 120 | 8 | 112 |
| apps/api | open | cheap | 115 | 102 | 13 |
| packages/ai/models | open | split | 111 | 62 | 49 |
| packages/commerce/usage | open | careful | 86 | 5 | 81 |
| packages/domain/storyteller | open | careful | 80 | 10 | 70 |
| packages/foundation/temporal-payloads | open | careful | 79 | 12 | 67 |
| packages/web/story-play | open | split | 72 | 45 | 27 |
| packages/foundation/db | open | split | 59 | 25 | 34 |
| packages/web/design-system | open | careful | 59 | 10 | 49 |
| packages/platform/authn | open | split | 56 | 28 | 28 |
| packages/web/stories | open | split | 53 | 39 | 14 |
| packages/web/authn | open | split | 42 | 19 | 23 |
| packages/foundation/cache | open | careful | 38 | 14 | 24 |
| tools/storyteller-publish | open | careful | 35 | 8 | 27 |
| tools/db-migrations | open | careful | 31 | 6 | 25 |
| packages/commerce/entitlements | open | careful | 30 | 2 | 28 |
| packages/ai/agents | open | careful | 24 | 5 | 19 |
| tools/api-integration | open | careful | 23 | 9 | 14 |
| packages/foundation/observability | open | cheap | 21 | 14 | 7 |
| packages/domain/admin | open | careful | 19 | 5 | 14 |
| packages/foundation/text-versioning | open | careful | 18 | 1 | 17 |
| packages/domain/content-packages | open | careful | 14 | 0 | 14 |
| apps/worker | open | cheap | 12 | 8 | 4 |
| packages/web/story-workbench | clear | cheap | 0 | 0 | 0 |
| tools/verification | clear | cheap | 0 | 0 | 0 |

`root` is everything outside `apps/`, `packages/` and `tools/`. 132 of its 145 rows are under `infra/`.

## Dependency rules | 13 errors | evidence/lint-deps.txt

Recorded after the packages were built, which is the CI order. Status: open. **Model: careful.** These are package boundaries. A rename does not fix them.

| Rule | Rows | Where |
| --- | ---: | --- |
| web-peer-isolation | 4 | `packages/web/story-play` (3) and `packages/web/stories` (1) import `packages/web/authn` |
| no-cross-package-relative | 9 | `tools/verification` reaches into `infra/verification` (6); `apps/web/e2e/support` reaches into `infra/development` (3) |

No cycles. No other architecture law fired.

## Typecheck | 1 error

Status: open. **Model: careful.** One error, and the fix has to keep `exactOptionalPropertyTypes` intact.

`packages/foundation/temporal-payloads/test/unit/converter.test.ts:299` — `TS2412`, `undefined` is not assignable to `Error` under `exactOptionalPropertyTypes`. The other 53 typecheck tasks passed.

## Knip | evidence/knip.txt

Status: open. **Model: careful.** Thirty workspaces are on `knip-inherited.json`, so the structure gate does not treat their existing findings as a new violation. `pnpm knip` still fails. Deleting an export or a file needs a consumer check. Unused dependencies are the same kind of check.

| Kind | Count | Where it concentrates |
| --- | ---: | --- |
| Unused exports | 318 | `infra/platform` 114, `infra/verification` 38, `packages/domain/story-play` 24, `infra/environments` 18 |
| Unused files | 54 | `packages/ai/models/src/execution/` 14, `infra/development` 9, `apps/web` 5 |
| Unused exported types | 35 | `packages/domain/story-play` 17, `packages/platform/document-collections` 12 |
| Unlisted dependencies | 8 | observability tests, and archived prototypes |
| Unused dependencies | 4 | three in `packages/ai/models`, `zod` in `tools/api-integration` |
| Unused devDependencies | 1 | `@testing-library/user-event` in `packages/web/document-viewer` |
| Unlisted binaries | 2 | `script`, `helmfile` |
| Unresolved imports | 2 | an archived prototype |
| Duplicate exports | 2 | `infra/platform/observability`, `packages/domain/story-play` |

## Prettier | 707 files | evidence/prettier-unformatted.txt

Status: open. **Model: cheap.** Run Prettier. It then aborted on `work/sessions/entries/2026-12-09/story-workbench--t03-metadata-review--ec93f6d3761b4f819f3844a6ca5712a5.md`, so this file is the list it reached, not files dated after that note.

| Area | Files |
| --- | ---: |
| work | 442 |
| infra | 177 |
| packages/domain | 27 |
| packages/commerce | 17 |
| content | 10 |
| scripts | 8 |
| tools | 11 |
| apps/web | 3 |
| other | 12 |
