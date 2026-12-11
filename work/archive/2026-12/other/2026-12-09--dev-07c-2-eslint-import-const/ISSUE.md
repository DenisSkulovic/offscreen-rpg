# DEV-07C-2 | ESLint type imports and prefer-const (safe subset)

Compact direct Change on `change/DEV-07C-2-eslint-import-const`. **Done at source scope.** Candidate `08e6a370585168d19042fe63561d97b480759c61` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `bcb491a3995ff2a5bb43df7f4753d1f90ddd0dfc`. Safe `consistent-type-imports` and `prefer-const` only; six Nest/DI and Usage `typeof` findings deferred to DEV-07C-3.

## Outcome

Mechanically correct only `@typescript-eslint/consistent-type-imports` and `prefer-const` findings identified from root `eslint . -f json` on the integration tree, without unrestricted `eslint --fix`, suppression comments, ESLint config edits, or design-specimen changes.

## Scope

First-party executable source and tests under `apps/`, `packages/`, `tools/`, `scripts/`, and `infra/`.

## Lint delta (JSON baseline)

| Rule                                         |  Before |                 After |
| -------------------------------------------- | ------: | --------------------: |
| Total errors                                 | **127** |               **123** |
| `@typescript-eslint/consistent-type-imports` |  **10** |                 **7** |
| `prefer-const`                               |   **1** |                 **0** |
| `@typescript-eslint/no-unused-vars`          |  **88** | **88** (not in scope) |

## Safe corrections applied

| Path                                              | Change                                                  |
| ------------------------------------------------- | ------------------------------------------------------- |
| `apps/api/src/health/health.module.ts`            | `DynamicModule` → `import type`                         |
| `apps/api/src/modules/auth/auth.guard.ts`         | `CanActivate`, `ExecutionContext` → `import type`       |
| `packages/ai/agents/src/tools/local-tool.ts`      | `z` → `import type` (type-only uses in this module)     |
| `packages/ai/models/src/execution/usd-decimal.ts` | `let coefficient` → `const` in `assertUsdDecimalLexeme` |

## Findings not corrected (runtime or DI)

| Path                                             | Rule                    | Reason                                                                                    |
| ------------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------- |
| `apps/api/src/bootstrap/database-lifecycle.ts`   | consistent-type-imports | `AuthOperations` constructor injection; `emitDecoratorMetadata` needs a value import      |
| `apps/api/src/health/health.controller.ts`       | consistent-type-imports | `HealthCheckService`, `HealthIndicatorService`, `AuthOperations` injected via constructor |
| `apps/api/src/modules/admin/admin.controller.ts` | consistent-type-imports | `AuthOperations` constructor injection                                                    |
| `apps/api/src/modules/auth/auth.guard.ts`        | consistent-type-imports | `AuthOperations` constructor injection                                                    |
| `packages/commerce/usage/src/dispatch.ts`        | consistent-type-imports | `typeof livePermissionAssociationSchema` for `z.infer` needs the schema value             |
| `packages/commerce/usage/src/live-permission.ts` | consistent-type-imports | `typeof usageOperation.$inferInsert` needs the Drizzle table value                        |

## Proof

| Check                                                                        | Result                     |
| ---------------------------------------------------------------------------- | -------------------------- |
| Prettier on changed paths                                                    | PASS                       |
| Root `eslint . -f json`                                                      | **123** errors (see delta) |
| `pnpm lint:web`                                                              | PASS                       |
| `turbo typecheck` `@offscreen/api`, `@offscreen/agents`, `@offscreen/models` | PASS                       |
| `@offscreen/models` test                                                     | **143/143** PASS           |
| `@offscreen/agents` test                                                     | **135/135** PASS           |

**Joined-tree proof (main at `bcb491a39`):** root `eslint . -f json` **123** errors; `pnpm lint:web` PASS.

NOT RUN: full root `pnpm lint` clean baseline; broad API test suite.
