# Commerce packages

Node-only workspaces for entitlement semantics and inference financial custody. Layout follows the [foundation package conventions](../foundation/README.md): production code under `src/`, offline suites under `test/unit/`, cross-package checks under `test/integration/` where applicable, and shared harness code under `test/fixtures/`.

## Workspaces

| Package | Role |
| --- | --- |
| [`@offscreen/entitlements`](entitlements/) | Pure entitlement, restriction and dispatch-authority resolution (no spending) |
| [`@offscreen/usage`](usage/) | Budget allocation semantics (`./budgets`), transactional reserves, dispatch, settlement, recovery and schema |

## Standard scripts

| Script | `@offscreen/entitlements` | `@offscreen/usage` |
| --- | --- | --- |
| `build` | `tsc` | `tsc` |
| `typecheck` | `tsc --noEmit` | `tsc --noEmit` |
| `test` | `build` + `dist/test/unit/*.test.js` | `build` + quoted recursive `'dist/test/unit/**/*.test.js'` |
| `test:integration` | — | `build` + inference closure build + `dist/test/integration/*.test.js` |

Public export paths: `@offscreen/entitlements/{policy,resolution,dispatch-authority}`, `@offscreen/usage`, `@offscreen/usage/schema`, and `@offscreen/usage/budgets`.