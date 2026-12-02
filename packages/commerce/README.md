# Commerce packages

Node-only workspaces for entitlement semantics and inference financial custody. Layout follows the [foundation package conventions](../foundation/README.md): production code under `src/`, offline suites under `test/unit/`, cross-package checks under `test/integration/` where applicable, and shared harness code under `test/fixtures/`.

## Workspaces

| Package | Role |
| --- | --- |
| [`@offscreen/usage-policy`](usage-policy/) | Pure allocation, budget and entitlement resolution (no spending) |
| [`@offscreen/usage-custody`](usage-custody/) | Transactional reserves, dispatch, settlement, recovery and schema |

## Standard scripts

| Script | `@offscreen/usage-policy` | `@offscreen/usage-custody` |
| --- | --- | --- |
| `build` | `tsc` | `tsc` |
| `typecheck` | `tsc --noEmit` | `tsc --noEmit` |
| `test` | `build` + `dist/test/unit/*.test.js` | `build` + quoted recursive `'dist/test/unit/**/*.test.js'` |
| `test:integration` | — | `build` + inference closure build + `dist/test/integration/*.test.js` |

Public export paths (`@offscreen/usage-custody`, `./schema`, and the four `@offscreen/usage-policy/*` entrypoints) are unchanged; only internal module paths moved under responsibility directories.