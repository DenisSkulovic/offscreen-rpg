# ADM-D01 A | Task queue

- **Base:** main `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`. Rebind to the target tip at dispatch; re-read the [SOURCE-MAP](SOURCE-MAP.md) rows each card names. A difference the source map already records is not a stop.
- **State:** READY (dependency-gated), not commissioned. Wave V is on this main. Activation and native proof still need the DEV launcher Change, which does not exist. This queue does not commission ADM.
- **Contract:** [CHANGE](CHANGE.md) (security contract is binding; a card never relaxes it). Proof IDs refer to [PROOF](PROOF.md).
- **Graph:** T01 and T02 independent. T04 needs T01+T02. T05 needs T04 (may start against stub ports). T06 needs T02 (schemas) only. **T03 needs the migration lock** and T02 (tables). Wave V is already integrated. T07 needs T01–T05 source and, to run, T03. T08 last. Overlap source construction. Native proof stays gated on the DEV launcher Change.

**Common rules for every card**

- Work in the linked Change worktree only; one coordinator, no child spawning, no Git join by a worker.
- Stop when an anchor differs from SOURCE-MAP; report, do not adapt silently.
- No `any` or suppressions, no new dependency beyond those named, no `utils/`/`helpers/`/`common/` folders, no business logic in `apps/*`, no `export *` of internals, no logging of URLs, cookies, bodies, IDs of denied targets or grant contents.
- No real grant, credential, database, network, install (except the named lockfile step), or Docker action. Tests use fakes, `node:test` or Vitest as the package already does. Disposable PostgreSQL only under the T07/PROOF authority.
- Packages' `package.json` scripts follow MONO-D01-04's Family A target. That Change is joined on this main. Do not edit other packages' `test`/`build` values. Pin `zod` at `4.6.5`, the version already used by `@offscreen/authn` and `apps/api`. Do not follow Stories' `4.6.7`.

## T01 | AuthN-owned exact account-summary read | PLANNER-READY (commission-gated)
DEPTH=PATCH

**May write:**
- `packages/platform/authn/src/accounts/account-summary-grants.ts` (strict grant schema, `createAccountSummaryReader`)
- `packages/platform/authn/src/accounts/read-account-summary.ts` (only if the reader is clearer split in two)
- `packages/platform/authn/src/index.ts` (add exports only)
- `packages/platform/authn/package.json` (`dependencies`: `@offscreen/db` `workspace:*`; nothing else)
- `packages/platform/authn/test/account-summary.test.ts` (top-level so the existing `test/*.test.ts` glob finds it)
- `packages/platform/authn/README.md` (one row, one refusal)
- `pnpm-lock.yaml` via `pnpm install --lockfile-only --frozen-lockfile=false` at the end of T01 only; stop if it needs the registry and report.

**Read:** `session.ts`, `db/tables.ts:user`, `test/session.test.ts` (style), `packages/platform/document-collections/src/operations.ts` L14 (`Db`), CHANGE §Grant tuple and §Request order step 5.

**Steps:**
1. `AccountSummaryGrant` = `{designationId, actorUserId, targetUserId, environment, purpose: 'development-fixture-diagnostic', expiresAt: string}` validated with a strict Zod object (bounds as CHANGE). `createAccountSummaryReader({db, environment, grants, now})`: validates once, rejects duplicates `(actorUserId, targetUserId)` and any grant whose `environment` differs, freezes a copy. `db` type is `Pick<Database['db'], 'select'>`.
2. `readAccountSummary({actorUserId, targetUserId})` returns `{kind:'ok', userId, createdAt: Date, observedAt: Date}` | `{kind:'not-visible'}` | `{kind:'unavailable'}`. Order: find the one grant for exactly `(actorUserId, targetUserId)`; none or `now() >= expiresAt` -> `not-visible` **without querying**; else one `select({id: user.id, createdAt: user.createdAt, observedAt: sql<Date>\`now()\`}).from(user).where(eq(user.id, targetUserId)).limit(1)`; no row -> `not-visible`; any thrown error -> `unavailable` (no message or cause leaves the function).
3. Export only the factory, its input/result types and the grant schema type. No `authorized` boolean, no arbitrary lookup, no other column, no email/name.

**Test (U1):** grant validation (duplicate, wrong environment, wildcard/empty, oversize, bad timestamp, extra key, expired at load rejected by the caller not here); predicate matrix (match; other actor; other target; expired at `expiresAt-1ms` ok and `expiresAt` not-visible; no query issued for no-grant/expired, asserted with a counting fake); only `id`/`createdAt`/`observedAt` keys in the result; error -> `unavailable`; `createdAt` is a `Date` (assert the converted ISO equals the fixture, covering the `timestamp` without-zone column).

**Stop:** `@offscreen/db` creates a cycle with authn; the lockfile step needs network; a column other than `id`/`created_at` would be required.

**Receipt:** diff; U1 lines.

## T02 | `@offscreen/admin`: schemas, grants, staff access, audit declarations | PLANNER-READY (commission-gated)
DEPTH=SLICE

**Requires:** none (T01 type import is added in T04).

**May write (new):**
- `packages/domain/admin/{package.json,tsconfig.json,README.md}`; `exports` `.`, `./schemas`, `./db` (`dist/src/...` like Stories)
- `src/index.ts` (curated), `src/schemas/index.ts` (browser-safe, Zod only: `adminMeSchema`, `accountSummarySchema`, `adminErrorSchema`, closed action tuple)
- `src/access/grants.ts` (`readGrantDocument(text, {environment, now})` strict, per CHANGE), `src/access/staff-access.ts` (`createStaffAccess(grants, clock)`: `isAdmitted(actor, now)`, `actions(actor, now)`, `holdsAccountRead(actor, target, now)`, `accountSummaryGrants()` for AuthN)
- `src/db/tables.ts` (`pgSchema('admin').table('access_audit', ...)` exactly as CHANGE incl. CHECKs and indexes), `src/db/queries.ts` (`recordAccessAudit(db, row)`: `db.insert(accessAudit).values(...)` awaited, no `.returning()`)
- `test/unit/{schemas,grants,staff-access,tables}.test.ts`
- `pnpm-lock.yaml` (importer for the new package; same lockfile rule as T01)

**Read:** `packages/domain/stories/package.json`, `tsconfig.json` and `src/db/tables.ts` on the target, `packages/web/authn/src/index.ts`, CHANGE §Grant tuple and §Audit table.

**Steps:**
1. Scaffold the package (deps: `@offscreen/authn`, `@offscreen/db`, `drizzle-orm` `catalog:`, `zod` `4.6.5`; dev `@offscreen/config`, `@types/node`, `typescript`, and `pg`/`@types/pg` as Stories for integration).
2. Implement the strict grant document reader and `StaffAccess` with the single injected clock; `nowMs < expiresAtMs`.
3. Declare the table and CHECK constraints; write the audit insert with application-generated `randomUUID()` for `id` and no read helper (no `select` on the audit table anywhere in `src`).
4. Add README (purpose, entrypoints, refusals: no audit read, no SQL on foreign tables, no grant issuance).

**Test (U2):** every rejection in CHANGE §Grant tuple (one assertion each); admission/read predicate matrix incl. expiry boundary; no union (a `control.enter` holder without an account grant, and the reverse, are denied); schema strictness and exact keys; `tables.test.ts` asserts column set, nullability, CHECK texts and that no other table is declared; a unit test greps its own `src` for `.select(`/`.returning(` on `accessAudit` (guards the INSERT-only intent).

**Stop:** a different closed-action or purpose is needed; `pgSchema` unsupported by the pinned Drizzle for this shape (report, do not hand-roll SQL).

**Receipt:** diff; U2 lines.

## T03 | Audit migration and registry (SERIALIZED) | PLANNER-READY (commission-gated)
DEPTH=SLICE

**Requires:** T02; the coordinator holds migration custody and no other migration is in flight. On this main the journal tail is `0007_story_publication` and `registry/index.ts` exports stories and story-play. Read the target journal at dispatch and take the next free index. If those exports are absent, **stop**.

**May write:**
- `tools/db-migrations/src/registry/admin.ts` (`export { accessAudit } from '@offscreen/admin/db'`), `registry/index.ts` (one export line), `tools/db-migrations/package.json` (`@offscreen/admin` dep)
- `tools/db-migrations/test/schema-registry-identity.test.ts`, `test/fixtures/schema-baseline.json` (regenerate per its existing instructions; add `admin.access_audit` terminal-table expectations)
- `packages/foundation/db/migrations/<N>_admin_access_audit.sql` and `meta/<N>_snapshot.json`, `meta/_journal.json` (generated; `N` = next free index on the target; **not reserved**)
- `pnpm-lock.yaml` (tool dependency only)

**Read:** migrations `0001` tail and `0006` (ACL tail style), `tools/db-migrations/README.md`, `scripts/check-history.mjs`, `scripts/check-schema.mjs`, CHANGE §Audit table and INSERT-only custody.

**Steps:**
1. Add the registry export; run `pnpm --filter @offscreen/db-migrations generate` (it runs `check:history` first). Expect `CREATE SCHEMA "admin"`, the table, two indexes and CHECKs.
2. Append the hand-written tail: REVOKE/GRANT and the `DO $admin_acl$` assertion block listed in CHANGE, in the style of `0001`. Do not edit any earlier migration, snapshot or journal entry.
3. Update the identity test and baseline for the new non-`public` table (terminal list `admin.access_audit`). If the history/schema checks cannot represent a non-`public` schema, **stop**: the tool change is a separate decision, not part of this card.
4. Run the offline checks (PROOF M1–M3). Do not apply the migration; application is T07/PROOF D under authority.

**Stop:** Wave V not integrated; journal tail unexpected; Kit emits `public.` or no `CREATE SCHEMA`; `check:schema` mismatch after the tail; any need to modify `postgres-init.sh`.

**Receipt:** diff; M1–M3; the chosen `N` and the target journal tail observed.

## T04 | Disclosure orchestration | PLANNER-READY (commission-gated)
DEPTH=SLICE

**Requires:** T01, T02.

**May write:**
- `packages/domain/admin/src/accounts/disclose-account.ts` (`createAdminControl({access, accountReader, audit, clock, deadlineMs})` -> `{me(actor), discloseAccount(input)}`), `src/audit/audit-port.ts` (`AccessAuditWriter` port) and `src/index.ts` exports
- `packages/domain/admin/test/unit/disclose-account.test.ts`

**Steps:** implement CHANGE §Request order steps 5–9 exactly as a pure function over ports: `accountReader`, `audit.record`, `recheckSession(): Promise<SessionResolution>`, `clock`. Results are a closed union: `disclosed{summary}`, `not-found`, `unavailable`, `session-ended`. 5 s per-step deadline via `Promise.race` with a cleared timer (late completion ignored). `discloseAccount` never returns owner data on any non-`disclosed` path.

**Test (U3):** a recording fake proves the call order `read < audit < recheck < clock-sample < return`; audit rejection, timeout and never-settling write -> `unavailable` and no data; denied path writes one `denied` row with `subject` absent and returns `not-found`; unavailable owner read writes nothing; recheck `unavailable`/`unauthenticated`/different user never discloses and leaves the audit call count at 1; expiry crossing after audit (clock advance) -> `not-found`; `me` calls no audit; identical `not-found` result object for no-grant, expired and absent user.

**Stop:** a needed port requires a Nest or Express import.

**Receipt:** diff; U3 lines.

## T05 | API composition, controller and dev entry | PLANNER-READY (commission-gated)
DEPTH=SLICE

**Requires:** T04 (against the real orchestration; may start with a stub).

**May write:**
- `apps/api/src/app.module.ts` (`BuildAppModuleInput.modules?: readonly DynamicModule[]`, spread into `imports`), `app.ts` (`CreateAppOptions.modules`), `server.ts` (`run(level, shutdown, composition?)` where `composition(deps): DynamicModule[]`)
- `apps/api/src/modules/admin/{admin.module.ts,admin.controller.ts,admin-admission.guard.ts,admin-load.ts}` (module re-provides `AUTH` and `AuthGuard`; controller `@Controller('admin')`, `@UseGuards(AuthGuard, AdminAdmissionGuard)`; the controller only authorizes, parses, delegates and maps; `admin-load.ts` = counter of 4 in-flight slots)
- `apps/api/src/admin-dev-main.ts` (telemetry start identical to `main.ts`, then activation validation, then `run(...)` with the Admin composition) and `src/admin-dev/activation.ts` (`readAdminDevActivation(argv, env)`, grant file read: `lstat` regular non-symlink, <= 64 KiB)
- `apps/api/package.json` (`@offscreen/admin` dependency; one `test:integration` key)
- `apps/api/test/{admin-http,admin-activation,admin-ordinary}.test.mjs`, `apps/api/README.md` (routes, entry, refusals)
- `pnpm-lock.yaml`

**Read:** `auth.guard.ts`, `auth.module.ts`, `auth-operations.ts`, `configure-http.ts`, `app.ts`, `server.ts`, `main.ts`, `test/auth-me-http.test.mjs`.

**Steps:**
1. Add the optional module list through `buildAppModule`/`createApp`/`run` with no Admin knowledge in them.
2. Implement the module (providers: `AUTH`, `AuthGuard`, admission guard, load counter, an `AdminSessionRecheck` provider that calls `resolveSession(auth, cookieOnlyHeaders)` and the controller body wrapped in `AuthOperations.run`).
3. Controller routes `GET /api/admin/me` and `GET /api/admin/accounts/:userId`; map the closed result union to the CHANGE status/body table; fixed bodies `{code}`; never echo the target reference in any body or log.
4. Dev entry: refuse (exit 1, one generic stderr line with no values) unless activation validates (CHANGE §Release); build `createAccountSummaryReader`, `createStaffAccess`, `recordAccessAudit` over the same `database.db` and one injected clock.

**Test (U4, stub ports and `mock.method(auth.api,'getSession')`):** status/body for every row of the order table; forged `x-offscreen-actor-id`/`authorization`/`x-forwarded-user` ignored; `userId` taken only from the verified session; concurrency 5th slot -> 503 busy; shutdown refusal; ordinary `createApp` returns 404 for `/api/admin/*` with misleading `OFFSCREEN_ADMIN*` variables set (R1); activation validator refuses each missing/duplicate/mismatched argument (R2 unit part).

**Stop:** Nest cannot resolve `AuthGuard` without exporting `AUTH` (report; do not change `AuthModule` exports without owner note); any need for a flag in `main.ts`/`buildAppModule`.

**Receipt:** diff; U4 lines.

## T06 | Web: `@offscreen/admin-web`, routes, server fetch, lint exception | PLANNER-READY (commission-gated)
DEPTH=SLICE

**Requires:** T02 (schemas only).

**May write:**
- `packages/web/admin/{package.json,tsconfig.json,vitest.config.ts,README.md,src/index.ts,src/control-shell.tsx,src/account-finder.tsx,src/account-summary-screen.tsx,src/states.tsx,test/*.test.tsx,test/setup.ts}` (model `packages/web/authn`; deps design-system, `@offscreen/admin` for `./schemas`)
- `apps/web/app/(control)/control/layout.tsx`, `page.tsx`, `accounts/[userId]/page.tsx` (dynamic, `no-store`; each page performs its own backend call; the layout is not a security gate)
- `apps/web/src/server/admin.ts` (+ `admin.test.ts`): server-only cookie-forward fetch of `/api/admin/me` and `/api/admin/accounts/:userId`, `no-store`, timeout, `redirect:'error'`, strict parse via `@offscreen/admin/schemas`; results `ok | unauthenticated | forbidden | not-found | unavailable`
- `apps/web/package.json` (deps `@offscreen/admin`, `@offscreen/admin-web`), `apps/web/next.config.ts` (`transpilePackages` + `@offscreen/admin-web`)
- `eslint.config.mjs` (narrow: replace the `@offscreen/admin`/`@offscreen/admin/*` entry in `webBackendPatterns` and the `admin` token in `SERVER_ONLY_SPECIFIERS` with a regex that bans everything except `@offscreen/admin/schemas`), `scripts/repo-tools/web-lint-negatives.mjs` (add: `@offscreen/admin` root and `@offscreen/admin/db` still banned from web; `schemas` allowed)
- `pnpm-lock.yaml`

**Steps:** native HTML `GET` form (`name="reference"`, `maxlength=256`) on `/control` that redirects to `/control/accounts/<encodeURIComponent>`; shell shows environment and the permitted action names only; account screen shows `userId`, `createdAt`, `observedAt` and the fixed "metadata only" note; distinct unavailable, forbidden/not-found (single "not visible" state, same text), sign-in redirect on 401. No client cache, no TanStack Query, no client store, no API proxy route, no tool links, no dashboard, no placeholder pages.

**Test (W1):** screens (RTL), fetch mapping (fixture responses, malformed body -> unavailable, 401, 403, 404, 5xx, timeout), identical rendering for 403/404 body variants, no raw reference echoed outside the page route, lint negatives, `next typegen`/typecheck only if the standard script runs offline.

**Stop:** the lint exception cannot be expressed as the narrow regex; a `use client` leaf is needed beyond the form's input.

**Receipt:** diff; W1 lines; lint negative counts.

## T07 | Native proof suites (authoring; execution gated) | PLANNER-READY (commission-gated)
DEPTH=SLICE

**Requires:** T01–T05 source; T03 for execution.

**May write:**
- `packages/domain/admin/test/fixtures/postgres.ts` (copy the Stories fixture shape: `DB_TEST_ADMIN_URL`, loopback only, refuses preexisting roles, real history, drops only what it created)
- `packages/domain/admin/test/integration/audit-privileges.integration.ts` (PROOF D)
- `apps/api/test/integration/admin-native.integration.mjs` (PROOF N, real Better Auth over the fixture database, fixture sessions only), `apps/api/test/integration/fixtures/` as needed
- the `test:integration` scripts named in T02/T05 only

**Steps:** implement PROOF D1–D6 and N1–N7 exactly; the API suite imports the domain fixture through the public workspace boundary or carries its own copy (no deep relative import across packages). Execution stays **NOT RUN** until the assigned authority; authoring is complete when the files compile (`tsc` of the package) and the NOT RUN lines are in the receipt.

**Stop:** no supported way to mint a fixture session without OAuth (stop and report the Better Auth internal-adapter option; do not add a test-only route to the product); a needed assertion requires production code to expose a test hook.

**Receipt:** diff; compile result; list of cases with NOT RUN.

## T08 | Current-state reconciliation | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** T01–T07.

**May write:** `packages/platform/authn/README.md`, `packages/domain/admin/README.md`, `packages/web/admin/README.md`, `packages/README.md` (inventory rows for `admin`, `admin-web`), `apps/api/README.md`, `apps/web/README.md`, `tools/db-migrations/README.md` (non-`public` schema note), this packet's State lines.

**Steps:** state the current behavior in place (routes, entry, grants shape, audit custody, refusals); remove nothing from other owners; no override text. Record the DEV Change and Stories request as dependencies, not facts.

**Test:** `git grep -n 'admin' -- ':!work/**'` shows no stale statement that Admin does not exist or that the web lint bans `@offscreen/admin/schemas`.

**Stop:** a contradiction with the ratified dossier (escalate to the planner; never edit the dossier from this card).
