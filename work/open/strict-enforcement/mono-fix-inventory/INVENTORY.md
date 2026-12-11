# MONO-FIX-INV | working list

Snapshot at `cdcbae981`, 2026-12-11. This page is the index. The rows live in [evidence/](evidence/). A later chat reads this page and filters the evidence file. It does not rerun the repository lint to reconstruct the list.

**Clearing a slice.** Fix the code. Run that workspace's `eslint . --max-warnings 0` (or the matching command below). Delete the cleared rows from the evidence file and set the status here to `clear`. Line numbers are from the re-lint after the 2026-12-11 rule change, not from `cdcbae981`.

Filter example, from this directory:

```bash
awk -F '\t' '$1 == "apps/api" && $6 == "typescript"' evidence/lint.tsv
```

Columns: `workspace`, `file`, `line`, `column`, `rule`, `group`, `severity`, `message`. Groups: `typescript`, `naming-other`, `naming-snake-key`, `naming-wire-caps` (a variable copying a provider's caps, or `isOAuthEnvSatisfied`), `node`, `local-style`, `imports`, `react-a11y`, `framework`, `other`.

## Already clear

`packages/web/admin`, `packages/web/document-viewer`, `packages/web/http`, `packages/web/library`, `packages/foundation/object-storage`. Their lint exits 0. They have no rows.

## Lint | 3,963 rows | evidence/lint.tsv

Re-recorded 2026-12-11 after the naming and program-entry rules. The first snapshot had 5,616 rows. Copied keys, unused `_` bindings, class and story names, program shebangs and `process.exit`, and everything under `work/archive/` are no longer rows. What remains is a real miss against the current rules. Ten of the rows are warnings; `--max-warnings 0` still fails the script.

| Group | Rows | What it is |
| --- | ---: | --- |
| typescript | 3,732 | Strict and stylistic typescript-eslint. Largest rules: `no-non-null-assertion` 845, `no-unsafe-member-access` 525, `restrict-template-expressions` 370, `require-await` 363. |
| local-style | 75 | Nested ternaries, braces, undescribed disable comments. |
| naming | 53 | Local `UPPER_CASE` and one-letter names (31), names with an underscore that are not an unused `_` binding (14, including `old_string`, `new_string`, `base_digest`, `REDIS_URL` and `close_`), and variables that copy a provider's caps (`imageID`, `podIP`) or say `isOAuthEnvSatisfied` (8). |
| imports | 40 | Duplicate imports 37, three devDependency imports. |
| other | 26 | `no-useless-assignment` 7, `no-control-regex` 5, four unused disables, `preserve-caught-error` 4, `no-redeclare` 3, `no-empty` 3. |
| node | 16 | Experimental Node APIs on the declared `>=24.19.0 <25` range: `EventSource`, `module.register`, `module.registerHooks`, and `zlib` zstd. |
| react-a11y | 16 | React and accessibility, including the 10 warnings. |
| framework | 5 | TanStack Query. |

| Workspace | Status | Total | TypeScript | Naming | Rest |
| --- | --- | ---: | ---: | ---: | ---: |
| packages/domain/story-play | open | 1920 | 1876 | 12 | 32 |
| packages/platform/document-collections | open | 523 | 506 | 14 | 3 |
| apps/web | open | 161 | 157 | 0 | 4 |
| root | open | 145 | 79 | 21 | 45 |
| packages/domain/stories | open | 120 | 120 | 0 | 0 |
| apps/api | open | 115 | 106 | 3 | 6 |
| packages/ai/models | open | 111 | 109 | 0 | 2 |
| packages/commerce/usage | open | 86 | 85 | 0 | 1 |
| packages/domain/storyteller | open | 80 | 80 | 0 | 0 |
| packages/foundation/temporal-payloads | open | 79 | 74 | 0 | 5 |
| packages/web/story-play | open | 72 | 66 | 0 | 6 |
| packages/foundation/db | open | 59 | 59 | 0 | 0 |
| packages/web/design-system | open | 59 | 51 | 0 | 8 |
| packages/platform/authn | open | 56 | 40 | 0 | 16 |
| packages/web/stories | open | 53 | 40 | 0 | 13 |
| packages/web/authn | open | 42 | 37 | 0 | 5 |
| packages/foundation/cache | open | 38 | 37 | 1 | 0 |
| tools/storyteller-publish | open | 35 | 33 | 0 | 2 |
| tools/db-migrations | open | 31 | 31 | 0 | 0 |
| packages/commerce/entitlements | open | 30 | 30 | 0 | 0 |
| packages/ai/agents | open | 24 | 24 | 0 | 0 |
| tools/api-integration | open | 23 | 20 | 0 | 3 |
| packages/foundation/observability | open | 21 | 20 | 0 | 1 |
| packages/domain/admin | open | 19 | 19 | 0 | 0 |
| packages/foundation/text-versioning | open | 18 | 5 | 0 | 13 |
| packages/domain/content-packages | open | 14 | 14 | 0 | 0 |
| apps/worker | open | 12 | 9 | 2 | 1 |
| packages/web/story-workbench | open | 12 | 0 | 0 | 12 |
| tools/verification | open | 5 | 5 | 0 | 0 |

`root` is everything outside `apps/`, `packages/` and `tools/`. 132 of its 145 rows are under `infra/`.

## Dependency rules | 13 errors | evidence/lint-deps.txt

Recorded after the packages were built, which is the CI order. Status: open.

| Rule | Rows | Where |
| --- | ---: | --- |
| web-peer-isolation | 4 | `packages/web/story-play` (3) and `packages/web/stories` (1) import `packages/web/authn` |
| no-cross-package-relative | 9 | `tools/verification` reaches into `infra/verification` (6); `apps/web/e2e/support` reaches into `infra/development` (3) |

No cycles. No other architecture law fired.

## Typecheck | 1 error

Status: open.

`packages/foundation/temporal-payloads/test/unit/converter.test.ts:299` — `TS2412`, `undefined` is not assignable to `Error` under `exactOptionalPropertyTypes`. The other 53 typecheck tasks passed.

## Knip | evidence/knip.txt

Status: open. Thirty workspaces are on `knip-inherited.json`, so the structure gate does not treat their existing findings as a new violation. `pnpm knip` still fails.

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

Status: open. Prettier then aborted on `work/sessions/entries/2026-12-09/story-workbench--t03-metadata-review--ec93f6d3761b4f819f3844a6ca5712a5.md`, so this file is the list it reached, not files dated after that note.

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
