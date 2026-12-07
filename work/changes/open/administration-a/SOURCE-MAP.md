# ADM-D01 A | Source map

- **Verified at:** main `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`. Source inspected by `git`/`grep`/`cat` only; nothing built, installed or run.
- **Wave V:** checkpoint `56c5a11a493253d9ca7e032528f8783afa67d10c` is an ancestor of this main. Stories, Story Play, migration `0004` through `0007_story_publication`, and `tools/db-migrations/src/registry/{stories,story-play}.ts` are on main. The old "not on main / tail 0006" statement is retired.
- **Rule:** an anchor that differs when the executor reads it stops the card (TASKS common rules). A difference this map already records is not a stop.

## Interfaces that exist today (main and Wave V branch alike)

| Anchor | Fact A relies on |
|---|---|
| `packages/platform/authn/src/session.ts:resolveSession(auth, headers)` | One database-backed read; `getSession` with `disableCookieCache`/`disableRefresh`. Returns `authenticated {actor:{userId}, user}`, `unauthenticated`, or `unavailable` (only native `FAILED_TO_GET_SESSION`; anything else throws). No session id, age or incarnation is exposed, so "same user" is a `userId` comparison. |
| `packages/platform/authn/src/index.ts` | Public API: `createAuth`, `authOptions`, `readAuthConfig`, `resolveSession` and types. No account read, no grant concept. `./schemas` exports `currentUserSchema`; `./db` exports tables. |
| `packages/platform/authn/src/db/tables.ts:user` | `id text PK`, `created_at timestamp` (without time zone, Drizzle `Date`), plus name/email columns A never selects. `game_runtime` has SELECT through the `public` default privileges. |
| `packages/platform/authn/package.json` | No `@offscreen/db` dependency today. `document-collections` (same family) depends on it and defines `type Db = Database['db']`. |
| `apps/api/src/modules/auth/auth.guard.ts:AuthGuard`, `AUTH` symbol | Passes only the `cookie` header to `resolveSession` inside `AuthOperations.run`; 503 on `unavailable`, 401 otherwise; sets `request.user`. Depends on `AUTH` and the global `AuthOperations`. |
| `apps/api/src/modules/auth/auth.module.ts:AuthModule.register` | Exports only `AuthGuard`; `AUTH` is not exported. A second module therefore re-provides `AUTH` and `AuthGuard` itself (stateless; same `AUTH` symbol imported from `auth.guard.ts`). |
| `apps/api/src/modules/auth/auth-operations.ts:AuthOperations` (`@Global`) | `run(op)` tracks pending promises; `settled()` is awaited by `DatabaseLifecycle` before the pool closes. Shutdown refuses new runs with 503. |
| `apps/api/src/app.module.ts:buildAppModule`, `app.ts:createApp`, `server.ts:run`, `main.ts` | Imports AuthOperations, Health and Auth only. No extension point: A adds one optional module list (TASKS T05). `main.ts` starts telemetry then `import('./server.js')`. |
| `apps/api/src/bootstrap/configure-http.ts` | Global prefix `api`; `Cache-Control: no-store` on `/api`; HEAD denied; Origin required on non-GET; strict, case-sensitive routing; `request-logging.ts` omits URL, body and headers. |
| `apps/api/test/auth-me-http.test.mjs` | Pattern for Nest HTTP tests: `createApp(database, auth, ORIGIN)` on `dist`, `mock.method(auth.api, 'getSession')`, stub `database = {close, db: {}}`. |
| `apps/web/src/server/session.ts:fetchSessionUser`, `requireUser` | Server-only cookie-forward `fetch` to `${origin}/api/me`, `no-store`, 10 s timeout, strict parse, 401 distinct from backend error. Template for the Admin server fetch; not a staff authorization function. |
| `apps/web/app/` | Route root (`(authenticated)/account`, `sign-in`, `healthz`). No `/control`. `next.config.ts` `transpilePackages` lists `@offscreen/authn-web`, `@offscreen/design-system`. |
| `packages/web/authn` (`@offscreen/authn-web`) | Model for `packages/web/admin`: `exports ".": "./src/index.ts"`, screens take props, depends on design-system and the server package's browser-safe schemas. |
| `eslint.config.mjs` | `webBackendPatterns` bans `@offscreen/admin` and `@offscreen/admin/*`; `SERVER_ONLY_SPECIFIERS` bans the `admin` prefix; AuthN already has a narrow regex exception (`^@offscreen/authn(/db)?$`). A needs the same narrow exception for `@offscreen/admin/schemas` only. `scripts/repo-tools/web-lint-negatives.mjs` holds the lint negatives. |
| `pnpm-workspace.yaml` | Already includes `packages/domain/*` and `packages/web/*`. |
| `packages/foundation/db` | `createDatabase(config, onError)` returns `{db, checkConnection, close}`; one `pg` Pool; no per-query timeout. Runtime role is `game_runtime`, migrator `game_migrate` (`infra/development/postgres-init.sh`). |
| `infra/development/postgres-init.sh` L40–43 | Default privileges `FOR ROLE game_migrate IN SCHEMA public` give runtime SELECT/INSERT/UPDATE/DELETE on future tables and sequence privileges. They do not apply to another schema. `game_migrate` has `CREATE` on the database (so `CREATE SCHEMA` works) and owns `public`. |
| `packages/foundation/db/migrations/0001_provider_expense_custody.sql` | Template for the ACL tail: full `REVOKE ALL`, then a `DO $...$` block asserting roles, ownership, table and column privileges with `aclexplode`/`has_table_privilege` (uses `MAINTAIN`, so PostgreSQL 17+). |
| `tools/db-migrations/src/registry/index.ts`, `drizzle.config.ts`, `scripts/check-history.mjs`, `check-schema.mjs`, `test/schema-registry-identity.test.ts`, `test/fixtures/schema-baseline.json` | One `export *` per owner; Drizzle Kit generates into `packages/foundation/db/migrations`; terminal-table lists in the identity test and the baseline digest are `public.*` only today. A non-`public` schema is new to this tooling (T03 stop condition). |
| `scripts/dev-actions.sh` L320–331 | `api-start` runs only `node dist/src/main.js`. No Admin or alternate entry exists. `infra/development/config.mjs` derives the project name from the checkout and sets `BETTER_AUTH_COOKIE_PREFIX` to it. DEV owns both files. |

## Interfaces that Wave V has already landed on main

| Anchor | Fact | A consequence |
|---|---|---|
| `packages/foundation/db/migrations/` | `0004_stories` through `0007_story_publication`. Journal tail idx 7. | The audit migration takes the next free index at T03 dispatch. No number is reserved. Another Change may take it first. |
| `tools/db-migrations/src/registry/index.ts` | Exports `./stories.js` and `./story-play.js`. | T03 adds one admin export on this tree. Rebase if a later migration Change has edited the same files. |
| `packages/domain/stories`, `packages/domain/story-play` | On main. `readMembershipForPair` and `readStoryRootSummary` are absent. | None for A. B1 still waits on the Stories request in the [ADM dossier §9](../../../designs/open/administration/E1-DRAFT.md). |
| `packages/domain/stories/test/fixtures/postgres.ts`, `test/integration/stories-privileges.integration.ts` | On main. Disposable-PostgreSQL fixture and a runtime-role ACL matrix test. | Pattern for A's own fixture and 42501 tests. A copies the shape into `packages/domain/admin/test/fixtures/`; it does not import another package's test code. |

## Does not exist anywhere yet (A must create or depend on)

`packages/domain/admin`, `packages/web/admin`, `apps/api/src/modules/admin`, `apps/api/src/admin-dev-main.ts`, `apps/web/app/(control)`, the AuthN account-summary read, the audit schema/table/migration, and the **DEV launcher opt-in** (a separate DEV-owned Change, requested in the [dossier §9](../../../designs/open/administration/E1-DRAFT.md); not commissioned). Without the DEV Change A has source and offline proof but no activation path.

## Concurrent-custody collisions

| Shared path | Other writer | Rule |
|---|---|---|
| `pnpm-lock.yaml`, `apps/api/package.json`, `apps/web/package.json`, `packages/platform/authn/package.json` | MONO-D01-04 (script values), Wave VI/VII Changes | A edits dependency and the single `test:integration` key only; rebase onto the other result, never overwrite. |
| `eslint.config.mjs` | MONO-D01-04 T01 (`ignores`) | A edits only the two `admin` regex/patterns named in T06. |
| `tools/db-migrations/src/registry/index.ts`, `test/fixtures/schema-baseline.json`, `schema-registry-identity.test.ts`, migrations dir and journal | Wave V (until joined), any later migration Change | Serialized migration custody (CHANGE §Custody). |
| `scripts/dev-actions.sh`, `infra/development/**` | DEV | A never edits these. |
| Root `package.json`, `turbo.json`, `.github/workflows/code.yml` | MONO, INFRA B1 | A does not touch them. |
