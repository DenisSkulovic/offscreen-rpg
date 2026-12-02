# HOR-C03 | Persistence and authority readability

**When:** 2026-12-02  
**Baseline:** `ff9ec671a364972a46d982e842a1bd5ad6a954c5`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/commerce/usage-custody` mechanical splits and schema proof path; no SQL, transaction or financial semantic changes.

## Integrated

- `src/session-policy.ts`: protected-session snapshot types, privilege matrix, `validateProtectedSession`, catalog bounds, finance relation catalog, role-name helpers, OID validation.
- `src/session-catalog.ts`: catalog decoding, SQL predicate, `loadSessionCatalog`, `emptySnapshot` (imports policy constants/types).
- `src/storage.ts` retained: method allowlists, transaction policy, advisory lock, `verifyProtectedSession`, `ProtectedSessionRefusedError`, `CustodyStore`; re-exports `validateProtectedSession` / `ProtectedSessionSnapshot`.
- `src/scope-pointers.ts`: budget scope pointer types, `readScopePointer`, `assembleScopePointerVector`, `readScopePointerVector`.
- `src/authority.ts`: `freezeTrustedAuthority` (consolidated from runtime-factory and operator); scope pointer logic removed.
- Consumers: admission, dispatch, operator, scope-policies, tests; README navigation map.
- `test/schema.test.ts`: `migrationsRoot` `../../../../foundation/db/migrations` (from compiled `dist/test`).

## Module sizes (lines)

| Module | Before | After |
| --- | ---: | ---: |
| `storage.ts` | 1252 | 192 |
| `authority.ts` | 741 | 582 |
| `session-policy.ts` | — | 557 |
| `session-catalog.ts` | — | 529 |
| `scope-pointers.ts` | — | 181 |

## Verification

Root `pnpm install` blocked by missing `@offscreen/game-authority` consumer (`apps/api`).

Filtered workspace install plus corrected workspace symlinks for closure: `typecheck` PASS, `build` PASS, offline custody suite **337/337** PASS (includes schema migration proof against repo `packages/foundation/db/migrations`).

Cross-package `tools/verification` custody suites: **NOT RUN** (out of package script scope).

`git diff --check`: clean.

## Publication

See commit message on `origin/main` after push.