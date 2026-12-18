# MONO-FIX-INV | working list

Position on `main` after the 2026-12-18 fix rounds. This page is the index; the rows are in [evidence/](evidence/). A later chat reads this page and filters the evidence file; it does not rerun the repository lint to reconstruct the list.

Columns of `evidence/lint.tsv`: `workspace`, `file`, `line`, `column`, `rule`, `group`, `severity`, `message`.

## Position

| Command                | Result on `main`                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm typecheck`       | PASS, 54 of 54 tasks                                                                          |
| `pnpm lint:deps`       | PASS, no violations                                                                           |
| `pnpm lint`            | One row: `infra/environments/release/web-e1-artifact-qualification.test.mjs:630`              |
| `pnpm knip`            | FAIL, about 330 findings ([Knip](#knip--evidenceknip-txt))                                    |
| `pnpm format:check`    | FAIL, four story-play files ([Prettier](#prettier--4-files--evidenceprettier-unformattedtxt)) |
| `pnpm check:structure` | PASS                                                                                          |

Every workspace is clear of strict lint. Integration, durable, end-to-end and cluster tests were not run for any of the fixed workspaces; they were checked by typecheck, unit tests and reading.

## Lint | 1 row | evidence/lint.tsv

`infra/environments/release/web-e1-artifact-qualification.test.mjs:630` deletes a computed property key (`no-dynamic-delete`). It sits under `infra/environments/release/`, a path agents do not write without the owner asking for that edit. The fix is the same as in the other infra tests: build a new object without the key.

## Dependency rules | clear

`pnpm lint:deps` passes: the infra workspaces and the `web-http` owner-refusal rule removed the 13 recorded errors.

## Typecheck | clear

All 54 tasks pass. The recorded `exactOptionalPropertyTypes` error is gone, and two regressions that earlier lint passes introduced (the `story-play` build and a renamed test variable in `document-collections`) are fixed.

## Knip | evidence/knip.txt

Status: open. **Model: careful.** A Knip finding is a lead, not permission to delete, and most of these are capabilities or entry points that nothing wires yet. `work/**` is ignored; the system binaries `script` and `helmfile` are declared; unused entry patterns are gone.

| Kind                  | Count | What it is                                                                                                                                                                                                                                                                        |
| --------------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unused files          |    26 | `packages/ai/models/src/execution/` (14, the invoke path that Story Play has not adopted), dev-only pages and e2e fixtures in `apps/web`, `apps/api/src/dev-main.ts`, and scripts that shell scripts or runbooks call (`release-process-env-shim.mjs`, `headlamp-kubeconfig.mjs`) |
| Unused exports        |   263 | concentrated in `infra/platform` and `infra/verification` (exported helpers nothing imports) and `packages/domain/story-play`                                                                                                                                                     |
| Unused exported types |    36 | `packages/domain/story-play` and `packages/platform/document-collections`                                                                                                                                                                                                         |
| Unused dependencies   |     3 | `@ai-sdk/provider`, `@openrouter/ai-sdk-provider`, `@opentelemetry/core` in `packages/ai/models`, tied to the unwired execution path                                                                                                                                              |
| Duplicate exports     |     2 | `infra/platform/observability/identity.mjs`, `packages/domain/story-play/src/schemas/selection.ts`                                                                                                                                                                                |

Each deletion needs its requirement owner to say the capability is not intended. The models execution files and their three dependencies go or stay together.

## Prettier | 4 files | evidence/prettier-unformatted.txt

Status: open. **Model: split.** `create-activities.ts`, `stream.ts`, `generate-step.ts` and `recover.ts` each hold one function of 66 to 509 lines that the structure gate already tolerates. Prettier wraps a few lines in each, and the gate refuses growth. Formatting them needs those functions decomposed, which is a requirements-driven refactor of the generation step, not a formatting task. `.prettierignore` holds two exceptions only, both necessary: vendored third-party manifests pinned by sha256 (`infra/platform/**/vendor/**`) and Helm chart templates, which are Go templates, not YAML.

## Pre-existing test failures found on the way

Run on clean `main`, not caused by lint edits: `tools/api-integration` 1 failing unit test (invalid-port configuration); `tools/db-migrations` 2 (journal digest, frozen baseline digest); `tools/storyteller-publish` 15 (`validateReleaseTree` reports a skill `treeDigest` that does not match its prepared digest). In the infra node suite 10 tests fail for reasons unrelated to formatting: the compose tests need the `docker` binary, the `infra/kubernetes/platform/*` suites and the workspace-closure tests have drifted.
