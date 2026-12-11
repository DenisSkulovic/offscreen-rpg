# DEV-07C-3 | ESLint unused imports and Usage type imports

Compact direct Change on `change/DEV-07C-3-eslint-unused-imports`. **Done at source scope.** Candidate `9718270292f7223c54cc7ec89386a9aa6d29eece` independently accepted by ChatGPT on 2026-12-09 (corrected series `b691973f2` after review of `1fdd0d142`). Joined `main` at `57a9346030ef3583a1c73d8073b49dcf00812ffb`. Base `main` after DEV-07C-2 join (`8eade340f`).

## Outcome

1. Remove unused **import specifiers** reported by `@typescript-eslint/no-unused-vars` on the refreshed standard ESLint JSON baseline (Part A).
2. Convert Usage `typeof` type-query bindings to type-only imports without changing runtime emit (Part B).

## Scope

`apps/`, `packages/`, `tools/`, `scripts/`, `infra/`. No lint-config, suppression, dependency, CI, or design-specimen edits. No removal of unused functions, parameters, locals, destructuring bindings, or assignments.

## Review correction (invalid JavaScript)

Independent diff review on `1fdd0d142` found two malformed imports left after specifier removal. **H01:** delete the entire import declaration (not an empty `import` binding):

| Path                                                  | Fix                                            |
| ----------------------------------------------------- | ---------------------------------------------- |
| `infra/platform/observability/tests/receipt.test.mjs` | Removed invalid `import  from 'node:process';` |
| `infra/verification/chaos/controller.mjs`             | Removed invalid `import  from 'node:fs';`      |

**M01:** pinned Prettier (`prettier@3.9.7`) on all **35** changed executable source files (including `.mjs`), fixing malformed multiline imports in `infra/platform/observability/inventory.mjs` and `infra/platform/postgres/bootstrap/release-plan.mjs`.

## Lint delta (JSON baseline)

Measured with root `pnpm exec eslint . -f json` against `main` at `8eade340f` (before **123** errors, **0** fatal) and the accepted candidate tree (after).

| Metric                                                            | Before (`main`) | After (candidate) |
| ----------------------------------------------------------------- | --------------: | ----------------: |
| Total errors                                                      |         **123** |            **84** |
| Total warnings                                                    |           **5** |             **5** |
| Fatal parsing errors                                              |           **0** |  **0** (required) |
| `@typescript-eslint/no-unused-vars` (repo)                        |          **88** |            **51** |
| `@typescript-eslint/no-unused-vars` (35 changed executable files) |          **45** |             **8** |
| `@typescript-eslint/consistent-type-imports`                      |           **7** |             **5** |

**Removed import bindings:** **37**, reconciled as repo `no-unused-vars` delta **88 − 51** and changed-file delta **45 − 8** (Part A only; no further unused-variable cleanup).

**Remaining `no-unused-vars` (51):** non-import unused bindings and assignments outside this Change scope (e.g. `apps/worker/test/start.test.mjs`, `infra/development/launcher.test.mjs`, observability install tests).

**Remaining `consistent-type-imports` (5):** deferred Nest constructor-injection value imports on API health/admin/auth surfaces (`apps/api/src/bootstrap/database-lifecycle.ts`, `health.controller.ts`, `admin.controller.ts`, `auth.guard.ts`).

## Part B

| Path                                             | Change                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `packages/commerce/usage/src/dispatch.ts`        | `livePermissionAssociationSchema` → `import type` (used only in `typeof` type query) |
| `packages/commerce/usage/src/live-permission.ts` | `usageOperation` → `import type` (used only in `typeof usageOperation.$inferInsert`) |

Isolated `transpileModule` check: `dispatch.ts` emit **identical**; `live-permission.ts` emit drops erased `require('./db/tables.js')` with no runtime use of `usageOperation`.

## Proof

| Check                                                                                                     | Result                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --check` on every changed `.mjs` / `.cjs`                                                           | PASS                                                                                                                                                                                                                                                      |
| Prettier `--check` on every changed executable source file (`.mjs` included)                              | PASS                                                                                                                                                                                                                                                      |
| Root `eslint . -f json`                                                                                   | **84** errors, **5** warnings, **0** fatal (see delta)                                                                                                                                                                                                    |
| `pnpm lint:web`                                                                                           | PASS                                                                                                                                                                                                                                                      |
| Focused offline infra tests (changed import paths; no Docker)                                             | **116/116** PASS — `receipt.test.mjs`, `infra-cli.test.mjs`, postgres `render` / `release-install`, chaos `preflight` / `pod-delete` / `scripted-driver`, `tools/verification/runner/report.test.mjs`, `tools/verification/suites/infra/adapter.test.mjs` |
| `turbo typecheck` `@offscreen/usage`, `@offscreen/stories`, `@offscreen/storyteller`, `@offscreen/models` | PASS (prior receipt preserved; cache replay)                                                                                                                                                                                                              |
| `@offscreen/usage` unit test                                                                              | **97/97** PASS                                                                                                                                                                                                                                            |

NOT RUN: full root `pnpm lint` clean baseline; broad integration suites beyond the focused infra bundle and usage unit tests.

**Joined-tree proof (main at `57a934603`):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.

### Inherited unresolved infrastructure finding (not repaired here)

| Item                       | Detail                                                                                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Test                       | `infra/clusters/kind/manager/lifecycle.test.mjs` — `foreign or stale release inventory refuses without kind mutations` (L106)                                                                                                                                |
| Failed assertion           | `assert.equal(foreign.ok, false)` — **actual** `true`, **expected** `false` (`ERR_ASSERTION`, `strictEqual`)                                                                                                                                                 |
| Expected follow-on         | `foreign.refusals` should include `id === 'foreign-context'` with `foreign.mutated === false` and zero `kind` subprocess calls; not reached because `ok` is wrongly `true`                                                                                   |
| Baseline comparison limits | Failure reproduces on isolated checkouts at `main` `8eade340f` and on the accepted candidate; the focused DEV-07C-3 proof bundle did not include this test, so no before/after attribution to this Change’s edits. Not a regression gate for DEV-07C-3 join. |
| Disposition                | Carried to [infrastructure review backlog](../../../open/infra-operational-ownership/README.md#infrastructure-review-backlog); repair outside DEV-07C-3.                                                                                                     |

## Changed paths

35 executable paths under `apps/`, `infra/`, `packages/`, `tools/` (see commit stat).
