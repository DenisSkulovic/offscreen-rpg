# MONO-FIX-INV | working list

Position on `main` after the 2026-12-18 fix rounds. This page is the index; the rows are in [evidence/](evidence/). A later chat reads this page and filters the evidence file; it does not rerun the repository lint to reconstruct the list.

Columns of `evidence/lint.tsv`: `workspace`, `file`, `line`, `column`, `rule`, `group`, `severity`, `message`.

## Position

| Command                | Result on `main`                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`       | PASS, 54 of 54 tasks                                                                                    |
| `pnpm lint:deps`       | PASS, no violations                                                                                     |
| `pnpm lint`            | FAIL, 30 rows in two places: `apps/api` 15 and `root` 15 ([Lint](#lint--30-rows--evidencelinttsv))      |
| `pnpm knip`            | FAIL, about 350 findings ([Knip](#knip--evidenceknip-txt))                                              |
| `pnpm format:check`    | FAIL, 12 files and one Helm template ([Prettier](#prettier--13-paths--evidenceprettier-unformattedtxt)) |
| `pnpm check:structure` | PASS                                                                                                    |

Every other workspace is clear of strict lint: the document-collections, apps/web, stories, usage, storyteller, temporal-payloads, models, design-system, db, cache, entitlements, authn and story-play packages, and the three tools. Integration, durable, end-to-end and cluster tests were not run for any of them; they were checked by typecheck and by reading.

## Lint | 30 rows | evidence/lint.tsv

These rows need a decision or a change outside the slice; none is a code-effort problem.

| Where      | Rows | Rule and cause                                                                                                                                                                                                                            | What it needs                                                                                               |
| ---------- | ---: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `apps/api` |   10 | `no-extraneous-class`: Nest `@Module` classes with a static `register()`. The framework requires the decorated class.                                                                                                                     | Owner decision: typescript-eslint's `allowWithDecorator` is the documented option for decorator frameworks. |
| `apps/api` |    2 | `no-unsafe-class-instance-assignment`: the options literal passed to `NestFactory.create`, whose parameter type is a class.                                                                                                               | Owner decision, or a Nest-typed options helper.                                                             |
| `apps/api` |    3 | `no-unsafe-enum-comparison` in `request-span-admission.ts`: OpenTelemetry's `SpanKind` and `SpanStatusCode` are typed twice (CJS typings through `ReadableSpan`, ESM typings for the imports).                                            | Align the observability package's exported types or the resolution mode.                                    |
| `root`     |    5 | `no-control-regex`: terminal-escape patterns in `infra-presentation.test.mjs`, `topology-presentation.test.mjs`, `diagnostic-engine.mjs` (2), `live-http.mjs`.                                                                            | Each needs a judgment: the control characters are the point of the pattern.                                 |
| `root`     |    4 | `import-x/no-extraneous-dependencies`: `yaml` twice, `@opentelemetry/api`, `@opentelemetry/sdk-logs`, imported from root test files and not declared at the root.                                                                         | A `package.json` change and lockfile update.                                                                |
| `root`     |    3 | `no-require-imports` in `.cursor/hooks/model-budget-guard.test.cjs`, a CommonJS hook file.                                                                                                                                                | Convert the hook to ESM or decide the CommonJS file stays.                                                  |
| `root`     |    3 | `.dependency-cruiser.cjs` (unused constant) and `scripts/repo-tools/check-structure.mjs` (empty block): protected quality controls. `infra/environments/release/web-e1-artifact-qualification.test.mjs` (dynamic delete): a blocked path. | A tooling issue authorized to edit the controls; the release path needs its own authorization.              |

## Dependency rules | clear

`pnpm lint:deps` passes: the infra workspaces and the `web-http` owner-refusal rule removed the 13 recorded errors.

## Typecheck | clear

All 54 tasks pass. The recorded `exactOptionalPropertyTypes` error is gone, and two regressions that earlier lint passes introduced (the `story-play` build and a renamed test variable in `document-collections`) are fixed.

## Knip | evidence/knip.txt

Status: open. **Model: careful.** Thirty workspaces are on `knip-inherited.json`, so the structure gate does not treat their existing findings as a new violation. `pnpm knip` still fails. Deleting an export or a file needs a consumer check, because many are used by tests only and Knip's production mode ignores tests.

| Kind                   | Count |
| ---------------------- | ----: |
| Unused exports         |   262 |
| Unused files           |    43 |
| Unused exported types  |    36 |
| Unlisted dependencies  |     8 |
| Unused dependencies    |     4 |
| Unused devDependencies |     1 |
| Unlisted binaries      |     2 |
| Unresolved imports     |     2 |
| Duplicate exports      |     2 |
| Configuration hints    |     5 |

## Prettier | 13 paths | evidence/prettier-unformatted.txt

Status: open (residual). The listed `story-play`, `usage` and archive sources are on purpose unformatted: Prettier wraps their long lines, which lengthens functions the structure gate already tolerates (`generateStep` 509 to 513 lines), and the gate refuses growth. Formatting them needs those functions split, or an owner decision on the structure baseline. `infra/platform/object-storage/providers/seaweedfs/chart/templates/pvc.yaml` is a Helm template Prettier cannot parse; it belongs in `.prettierignore` beside the other chart templates.

## Pre-existing test failures found on the way

Run on clean `main`, not caused by lint edits: `tools/api-integration` 1 failing unit test (invalid-port configuration); `tools/db-migrations` 2 (journal digest, frozen baseline digest); `tools/storyteller-publish` 15 (`validateReleaseTree` reports a skill `treeDigest` that does not match its prepared digest); six platform install tests under `infra/platform` fail at load with `apiServerAddress must be a quoted string`.
