# ADM-D01 A | Assigned proof

**Boundary.** Source proof (U, W, M, lint/graph) runs offline in the linked Change worktree after the frozen install. Native proof (D, N, L, R2-spawn) needs an explicitly assigned disposable PostgreSQL, the DEV launcher Change and resource authority; it is **NOT RUN at planning and at source join**. Nothing here is a PASS claim. Receipts name the command, exit code and counts; "NOT RUN" is a valid receipt. No provider call, no OAuth, no real grant, no production data.

## Source proof (offline)

| ID | Card | Proves | Pass condition |
|---|---|---|---|
| U1 | T01 | AuthN predicate and projection | Matrix in T01; result keys exactly `kind,userId,createdAt,observedAt`; no query for no-grant/expired; error -> `unavailable` |
| U2 | T02 | Grant document, staff access, table declaration | Each CHANGE rejection rule has a failing fixture; `nowMs < expiresAtMs` at `-1ms/0/+1ms`; no union; table columns/CHECKs exact; no select/returning on the audit table in `src` |
| U3 | T04 | Order and fail-closed behavior | Recorded call order `owner read < audit < session recheck < clock sample < return`; audit reject/timeout/never-settle -> no data; denied row has no subject; unavailable read writes nothing; recheck failure leaves exactly one audit call; expiry after audit -> `not-found` |
| U4 | T05 | HTTP contract with stub ports | Every status/body row of CHANGE §Request order; forged headers ignored; slot cap; shutdown refusal |
| R1 | T05 | Ordinary graph has no Admin | `createApp(database, auth, ORIGIN)` with `OFFSCREEN_ADMIN_ENABLED=1`, `OFFSCREEN_ADMIN_GRANTS=...` and a fabricated `--grants` argument present answers 404 to `/api/admin/me` and `/api/admin/accounts/x`; the same app with the Admin module composed answers 401 anonymous. `main.ts`, `server.ts`, `buildAppModule` contain no `admin` token (`git grep -n -i admin -- apps/api/src/main.ts apps/api/src/app.module.ts apps/api/src/app.ts` shows only the generic `modules` parameter text, no Admin import) |
| R2 | T05 | Forged-activation negatives (validator level) | `readAdminDevActivation` refuses: no arguments with all variables set; one argument missing; duplicated argument; relative path; environment differing from `BETTER_AUTH_COOKIE_PREFIX`; environment differing from the file; `NODE_ENV=production`; non-loopback `API_HOST`; symlink; directory; file over 64 KiB; expired or malformed grants. Each returns a refusal with no value echoed |
| R3 | CHANGE | Planner resolutions for readiness review (not tests) | (a) `/api/admin/me` is unaudited; (b) denied rows only after step 2; (c) 4-slot concurrency cap and 5 s deadline are bounded-load choices, not a limiter product; (d) `actor_user_id` NOT NULL. A reviewer may reverse any before dispatch |
| W1 | T06 | Web | Screens, server-fetch mapping, identical not-visible rendering, lint negatives (`@offscreen/admin` and `/db` still banned from web, `/schemas` allowed), no reference echo |
| M1 | T03 | History | `pnpm --filter @offscreen/db-migrations check:history` exit 0 on the new tail; earlier journal entries and SQL byte-identical (`git diff` shows additions only) |
| M2 | T03 | Schema | `pnpm --filter @offscreen/db-migrations check:schema` exit 0 and `test` green (registry identity, baseline digest, rolling guards) |
| M3 | T03 | Tail text | The migration SQL contains `CREATE SCHEMA "admin"`, `REVOKE ALL ON SCHEMA`, `GRANT USAGE ON SCHEMA "admin" TO "game_runtime"`, `GRANT INSERT ON TABLE "admin"."access_audit" TO "game_runtime"`, the assertion block with every item of CHANGE §Migration tail, and no `ALTER DEFAULT PRIVILEGES`, no `GRANT` other than the two, no `SECURITY DEFINER`, no `public.` reference |
| G1 | T05/T06 | Graph and lint | `pnpm lint`, `pnpm typecheck` for the touched workspaces, and `pnpm repo:module-graph` show no new forbidden edge (AuthN does not import Admin; `packages/domain/admin` imports no Nest/Express/React/app; web imports only `@offscreen/admin/schemas`); full run is a join gate or recorded NOT RUN |

Targeted commands: `pnpm --filter @offscreen/authn test`, `pnpm --filter @offscreen/admin test`, `pnpm --filter @offscreen/admin-web test`, `pnpm --filter @offscreen/api test`, `pnpm --filter @offscreen/web test`, each through Turbo when the MONO-D01-04 graph is joined.

## Native proof (NOT RUN; separately authorized disposable resources)

**Authority prerequisite.** Disposable loopback PostgreSQL via `DB_TEST_ADMIN_URL` (fixture creates and drops its own roles/database, refuses preexisting `game_migrate`/`game_runtime`), the real migration history including the audit migration, real Better Auth against that database, no OAuth, no network. Never a shared development database unless the owner designates an isolated fixture.

### D | Audit custody as the real `game_runtime` role

| ID | Case | Expected |
|---|---|---|
| D1 | Migration applies on the real history; assertion block passes in the same transaction | applied; ledger row present |
| D2 | As runtime: `INSERT` one valid row, no `RETURNING` | succeeds |
| D3 | As runtime: `SELECT`, `UPDATE`, `DELETE`, `TRUNCATE`, `INSERT ... RETURNING id`, `INSERT ... ON CONFLICT DO UPDATE`, `CREATE TABLE admin.x`, `DROP TABLE`, `ALTER TABLE`, `SET ROLE game_migrate` | each fails `42501`, row count unchanged (verified as migrator) |
| D4 | Constraint rejects: unknown action, unknown outcome, `denied` with subject, `disclosure-authorized` without subject, null actor | `23514`/`23502`; nothing inserted |
| D5 | Catalog: migrator read of `pg_namespace`/`pg_class`/`aclexplode` shows only runtime `INSERT`; no `pg_default_acl` row for `admin`; no sequence, function or view in the schema | as CHANGE |
| D6 | Negative control: (a) migrator `GRANT SELECT` to runtime makes the D3 SELECT case succeed, then `REVOKE` restores denial; (b) a table created by the migrator in `public` of the same fixture is readable and writable by runtime through the default privileges while `admin.access_audit` is not | proves the denial test and the separate schema discriminate |

### N | API behavior over real Better Auth, real PostgreSQL, real HTTP (`apps/api/test/integration/admin-native.integration.mjs`)

Fixture users and sessions are minted through Better Auth's own internal adapter and signed cookie format; the harness uses a lock held by the migrator on `admin.access_audit` (`LOCK TABLE ... ACCESS EXCLUSIVE`) to hold the audit insert deterministically.

| ID | Case | Expected |
|---|---|---|
| N1 | **Logout during audit:** start the read, hold the insert, native sign-out of that session, release | audit row exists; final recheck -> 401; no summary bytes in the response |
| N2 | **Duplicate cookie:** two session cookies of the same name for two different users, both orders, plus one invalid duplicate | the actor recorded in the audit row equals the user the guard resolved; the final check resolves the same user; whichever user native Better Auth selects is **recorded in the receipt** (the design asserts none); never data for a different user than the audit actor's grant allows |
| N3a | **Identity-backend failure at the final check:** first `getSession` calls through, second throws native `FAILED_TO_GET_SESSION` | 503, audit row exists, no bytes |
| N3b | **Audit failure:** migrator temporarily revokes runtime `INSERT`; request with a valid grant | 503, no bytes, no row; privilege restored |
| N4 | **Same-user re-login with the original cookie:** hold the insert; sign out session 1; create session 2 for the same user; release; also the variant without sign-out | the HTTP outcome equals the oracle (direct native `resolveSession` of the original cookie string): authenticated same user -> 200, otherwise 401; the observed native behavior is recorded; no claim of atomic revocation or incarnation distinction |
| N5 | **Expiry boundary:** injected clock at `expiresAt-1ms`, `expiresAt`, and crossing during a held insert | 200 / 404 / 404; the crossing case leaves its audit row |
| N6 | **Forged identity headers** (`x-offscreen-actor-id`, `authorization`, `x-forwarded-user`, a body or query actor) | ignored; actor is the cookie's user |
| N7 | **Undesignated authenticated user and unauthenticated caller** hammer the routes (bounded loop) | 403/401; audit row count unchanged; designated denied target writes exactly one `denied` row per request with null subject |

Each N case also asserts the response never contains `email`, `name`, session or token material.

### R2-spawn and L | Launch (needs the DEV Change)

| ID | Case | Expected |
|---|---|---|
| R2s | `node apps/api/dist/src/admin-dev-main.js` as a child with each R2 refusal | exit non-zero before any listening socket exists; stderr has no grant content, path, or user ID |
| L1 | Ordinary `pnpm dev`/`api-start`/release `main.js` with forged `OFFSCREEN_ADMIN*` and a forged `--grants` | `/api/admin/*` 404 |
| L2 | The DEV launcher's validated opt-in starts the dev entry in the owned fixture checkout; a mismatched checkout, project, database or role file is refused | per the DEV Change's own qualification; A does not substitute for it |
| L3 | Browser proof against the lab: `/control` with no grant, expired grant, granted account, ungranted existing account, absent account; back/forward, old tab after sign-out, same-user re-login, direct deep link | no stale private render; ungranted and absent render identically; responses `no-store`; already-delivered content is not claimed erasable |

## Join gate (coordinator)

1. U1–U4, R1, R2, W1, M1–M3, G1 green or recorded NOT RUN with a reason the owner accepts.
2. `pnpm format:check` for touched files; targeted `typecheck`.
3. The diff touches no path outside the TASKS "May write" lists; `git diff` on migrations is additions only.
4. D, N, R2s, L remain NOT RUN with the missing authority named.

## Receipt shape

Per task: commit and diff paths; each command with exit code; test counts per ID; every NOT RUN with its missing prerequisite; for T03 the chosen migration index and the observed target journal tail; for N2/N4 the observed native behavior verbatim (what the original cookie resolved to) so the design can cite evidence rather than assumption.
