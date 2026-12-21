# MONO-FIX-INV | working list

Position on `main` after the 2026-12-18 fix rounds. This page is the index; the rows are in [evidence/](evidence/). A later chat reads this page and filters the evidence file; it does not rerun the repository lint to reconstruct the list.

Columns of `evidence/lint.tsv`: `workspace`, `file`, `line`, `column`, `rule`, `group`, `severity`, `message`.

## Position

| Command                | Result on `main`                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm typecheck`       | PASS, 54 of 54 tasks                                                                           |
| `pnpm lint:deps`       | PASS, no violations                                                                            |
| `pnpm lint`            | Clear                                                                                          |
| `pnpm knip`            | FAIL, 254 findings ([Knip](#knip--evidencekniptxt))                                            |
| `pnpm format:check`    | FAIL, three story-play files ([Prettier](#prettier--3-files--evidenceprettier-unformattedtxt)) |
| `pnpm check:structure` | PASS                                                                                           |

Every workspace is clear of strict lint. Integration, durable, end-to-end and cluster tests were not run for any of the fixed workspaces; they were checked by typecheck, unit tests and reading.

## Lint | clear

Strict lint is clear in every workspace. The last row, a computed `delete` in `infra/environments/release/web-e1-artifact-qualification.test.mjs`, was removed at the owner's request by never adding the dropped probe key.

## Dependency rules | clear

`pnpm lint:deps` passes: the infra workspaces and the `web-http` owner-refusal rule removed the 13 recorded errors.

## Typecheck | clear

All 54 tasks pass. The recorded `exactOptionalPropertyTypes` error is gone, and two regressions that earlier lint passes introduced (the `story-play` build and a renamed test variable in `document-collections`) are fixed.

## Knip | evidence/knip.txt

Status: open. **Model: careful.** Exports that only their own file used, in modules that are not a package entry, are no longer exported (107 declarations, 2026-12-18; `git show 99af52c2f` lists each). No package's public entry changed. A module-level export is an interface the package designs for its own next consumers, so re-export a symbol the moment a consumer needs it; five limit constants named in a REQUIREMENTS.md carry a comment saying so; what remains is entry-point exports, symbols tests import, and whole unused files. A Knip finding is a lead, not permission to delete, and most of these are capabilities or entry points that nothing wires yet. `work/**` is ignored; the system binaries `script` and `helmfile` are declared; unused entry patterns are gone.

| Kind                  | Count | What it is                                                                                                                                                                                                                                                                        |
| --------------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unused files          |    26 | `packages/ai/models/src/execution/` (14, the invoke path that Story Play has not adopted), dev-only pages and e2e fixtures in `apps/web`, `apps/api/src/dev-main.ts`, and scripts that shell scripts or runbooks call (`release-process-env-shim.mjs`, `headlamp-kubeconfig.mjs`) |
| Unused exports        |   214 | concentrated in `infra/platform` and `infra/verification` (exported helpers nothing imports) and `packages/domain/story-play`                                                                                                                                                     |
| Unused exported types |     9 | `packages/domain/story-play` and `packages/platform/document-collections`                                                                                                                                                                                                         |
| Unused dependencies   |     3 | `@ai-sdk/provider`, `@openrouter/ai-sdk-provider`, `@opentelemetry/core` in `packages/ai/models`, tied to the unwired execution path                                                                                                                                              |
| Duplicate exports     |     2 | `infra/platform/observability/identity.mjs`, `packages/domain/story-play/src/schemas/selection.ts`                                                                                                                                                                                |

Each deletion needs its requirement owner to say the capability is not intended. The models execution files and their three dependencies go or stay together.

## Prettier | 3 files | evidence/prettier-unformatted.txt

Status: open, owned by SPG-01. `create-activities.ts`, `generate-step.ts` and `recover.ts` hold one tolerated function each of 66 to 509 lines, and Prettier wraps a few lines in each, which the gate refuses as growth. [SPG-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/implementation/spg-01-generation-step-replacement/ISSUE.md) replaces all three, so decomposing them now would be thrown away. SPG-01's closure includes formatting them. `.prettierignore` holds two exceptions only, both necessary: vendored third-party manifests pinned by sha256 (`infra/platform/**/vendor/**`) and Helm chart templates, which are Go templates, not YAML.

## Exceptions in force

Each is an exception to a rule the owner set strictly, so each has a reason and a way out.

| Exception                                             | Count            | Why it exists                                                                                                                                                                                                                                                              | Way out                                                                                 |
| ----------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `eslint-suppressions.json` (size and complexity only) | 288 in 121 files | Tolerated structural debt. The gate refuses growth and prunes what is fixed.                                                                                                                                                                                               | Decompose the files; the baseline shrinks by itself.                                    |
| `knip-inherited.json`                                 | 30 workspaces    | Findings that predate Knip enforcement.                                                                                                                                                                                                                                    | Each finding goes to its requirement owner; see Knip.                                   |
| `eslint-disable` comments with a reason               | 7                | Playwright's required empty fixture destructure; one intentional test capture; two array-index and tabindex a11y reasons in the document viewer; three TanStack Query key rules in web/stories.                                                                            | Revisit each when its component is next changed; the gate refuses restricted rules.     |
| `@ts-expect-error`                                    | 3                | Tests that pass deliberately wrong input.                                                                                                                                                                                                                                  | None needed.                                                                            |
| Double assertions and `as never`                      | 0 (lint error)   | Enforced by `no-restricted-syntax`; no baseline. Every fake is a real Drizzle client over `scriptedDatabase`, a consumer-owned interface or a checked narrowing.                                                                                                           | None needed.                                                                            |
| Typing workarounds that remain                        | 8 sites          | `Reflect.apply`/`Reflect.set` to pass deliberately invalid input (stories, story-play archive and usage-binding, storyteller, db) or read a Proxy (agents); one `as FinanceResult<T>` stub (launch.test); `Object.create(base)` Db override (story-play `db-override.ts`). | Replace each when its function gains a typed seam; widen no production type for a test. |
| `allowWithDecorator` for `no-extraneous-class`        | 1 rule option    | Nest modules are decorated classes by framework contract.                                                                                                                                                                                                                  | None needed.                                                                            |
| `.prettierignore`                                     | 2 patterns       | See Prettier.                                                                                                                                                                                                                                                              | None needed.                                                                            |

## Pre-existing test failures found on the way

Run on clean `main`, not caused by lint edits: `tools/api-integration` 1 failing unit test (invalid-port configuration); `tools/db-migrations` 2 (journal digest, frozen baseline digest); `tools/storyteller-publish` 15 (`validateReleaseTree` reports a skill `treeDigest` that does not match its prepared digest). In the infra node suite 10 tests fail for reasons unrelated to formatting: the compose tests need the `docker` binary, the `infra/kubernetes/platform/*` suites and the workspace-closure tests have drifted.
