# DEV-07C-3 | ESLint unused imports and Usage type imports

**State: candidate ready for ChatGPT review.** Compact direct Change on `change/DEV-07C-3-eslint-unused-imports`. Worktree `/home/dskul/projects/offscreen-rpg-dev-07c-3-eslint-unused-imports`. Base `main` after DEV-07C-2 join (`8eade340f`).

## Outcome

1. Remove unused **import specifiers** reported by `@typescript-eslint/no-unused-vars` on the refreshed standard ESLint JSON baseline (Part A).
2. Convert Usage `typeof` type-query bindings to type-only imports without changing runtime emit (Part B).

## Scope

`apps/`, `packages/`, `tools/`, `scripts/`, `infra/`. No lint-config, suppression, dependency, CI, or design-specimen edits. No removal of unused functions, parameters, locals, destructuring bindings, or assignments.

## Lint delta (JSON baseline)

| Rule | Before | After |
| --- | ---: | ---: |
| Total errors | **123** | **86** |
| `@typescript-eslint/no-unused-vars` (repo) | **88** | **51** |
| `@typescript-eslint/no-unused-vars` (scoped paths) | **61** | **45** |
| `@typescript-eslint/consistent-type-imports` | **7** | **5** |

Removed **37** unused import bindings across **35** files. Part B cleared **2** Usage `consistent-type-imports` findings (Nest DI imports unchanged).

## Part B

| Path | Change |
| --- | --- |
| `packages/commerce/usage/src/dispatch.ts` | `livePermissionAssociationSchema` → `import type` (used only in `typeof` type query) |
| `packages/commerce/usage/src/live-permission.ts` | `usageOperation` → `import type` (used only in `typeof usageOperation.$inferInsert`) |

Isolated `transpileModule` check: `dispatch.ts` emit **identical**; `live-permission.ts` emit drops erased `require('./db/tables.js')` with no runtime use of `usageOperation`.

## Proof

| Check | Result |
| --- | --- |
| Prettier on changed TypeScript paths | PASS |
| Root `eslint . -f json` | **86** errors (see delta) |
| `pnpm lint:web` | PASS |
| `turbo typecheck` `@offscreen/usage`, `@offscreen/stories`, `@offscreen/storyteller`, `@offscreen/models` | PASS |
| `@offscreen/usage` unit test | **97/97** PASS |

NOT RUN: full root `pnpm lint` clean baseline; broad integration suites beyond usage unit tests.

## Changed paths

35 paths under `apps/`, `infra/`, `packages/`, `tools/` (see commit stat).