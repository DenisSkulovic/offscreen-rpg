# AUTHN-REQ-01 | Authn requirements consolidation

**State:** Done (2026-12-09). Focused review REVISE of `5b5a11e65`; corrections at `5eb797352`; focused confirmation **ACCEPTED** at `5eb7973523d5281ad3e0756b928d25aa39606519`. Squash-joined to `main` at `3a5b85654` ([archive ledger](../../README.md)). Documentation only.
**Kind:** documentation and investigation. No source, dependency, migration or control change.
**Authority:** the requirements-first assignment (ChatGPT planner, 2026-12-09). Historical input: the archived AUTHN-D01 dossier (last present at `5cd5118b5~1`, `work/designs/archive/authn/`), its terminal disposition, and the [foundation closure obligations](../../../../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).
**Integration:** `main`, from `cb095cf35`. Branch `change/authn-req-01-requirements`.

## Outcome

Authn's contract lives in one requirement set in the [package README](../../../../../../packages/platform/authn/README.md#requirements). Implemented session incarnation is documented as current. The confirmed source deviations are recorded as known gaps, with their proof kept in the verification owner.

## Evidence

**Consumers of `@offscreen/authn`** (production):

- API: `server.ts` (`createAuth`, `readAuthConfig`), `AuthGuard` (`resolveSession`), `OwnerTagGuard` (`checkOwnerTag`, `OWNER_TAG_HEADER`), `auth-http.ts` (`toNodeHandler`), `launch-body-parser.ts` (`parseCookies`), and `Auth` types in five modules.
- `@offscreen/admin`: `readAdminAccounts`, `readAdminAccount`, `AuthDatabase`.
- `infra/development/admin-setup.mjs`: `findLocalAdminUserIdByEmail`.
- `apps/web/src/server/session.ts` and `@offscreen/authn-web`: `@offscreen/authn/schemas`.
- `tools/db-migrations`: `@offscreen/authn/db`.
- Test-only: `deriveOwnerTag`, `deriveOwnerTagKey` and `APIError` in about twenty API tests; `authOptions` in `tools/api-integration`.

**Footprint:**

- Source: 433 lines, including 115 generated (`db/tables.ts`).
- Tests: 221 lines.
- CLI config: 16 lines.
- API auth module: 245 lines. `@offscreen/authn-web` source: 414 lines.

**Dependencies:**

- `better-auth` 1.7.5 (catalog), `@better-auth/drizzle-adapter` 1.7.5, `auth` CLI 1.7.5, `drizzle-orm` (catalog), `zod` 4.6.5.
- The installed tree resolves `better-call` 1.4.0 twice, once under each Zod version.
- The migration baseline is `0000_initial.sql`, generated from the five Authn tables.

**Overlapping work:** only the open toolchain branches `DEV-05A-typescript-node` and `DEV-05B-typescript-web`, which edit the `tsconfig.json` of both Authn packages. No open Change owns Authn behavior.

**Installed SDK, inspected without execution:**

| Finding                                            | Evidence                                                                                                                                                           | Standing                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| No `transaction: true`                             | `src/auth.ts` `drizzleAdapter(db, { provider: 'pg', schema })`; the adapter honors `config.transaction`                                                            | Confirmed source gap; recorded since 2026-12-04                                                                                                |
| Sign-out reports success after a failed revocation | `better-auth/dist/api/routes/sign-out.mjs`: `deleteSession` in a `try`/`catch` that only logs, then `deleteSessionCookie`                                          | Confirmed current defect. The selected strict before-hook (AUTHN-D01 §5) was never built; the defect was reproduced in the 2026-12-03 specimen |
| Callers can widen OAuth scopes                     | `sign-in.mjs` body accepts `scopes`, `additionalParams`, `loginHint`, `additionalData`; core `social-providers/github.mjs` appends `scopes` to the configured ones | Confirmed current defect. No hook refuses them; the API mount passes the JSON body through                                                     |
| No provider deadline                               | `github.mjs` makes three calls with no `signal`                                                                                                                    | Confirmed; historical correction selected, not built                                                                                           |
| Raw unexpected errors on the console               | `better-call/dist/router.mjs:93` `console.error("# SERVER_ERROR: ", error)`; `onAPIError.throw` unset                                                              | Confirmed; historical privacy finding                                                                                                          |
| Callback URL header safety                         | The historical `validateHeaderValue` before-hook (AUTHN-D01 §6a.1) is absent                                                                                       | Historical selection, not built; reachability unproven                                                                                         |
| Session incarnation                                | `owner-tag.ts`, `resolveSession`, `OwnerTagGuard` and `OwnerQueryTagGuard`, `OwnerScope`                                                                           | Built; the docs said "not implemented". Corrected                                                                                              |
| `?owner=` in the event-stream URL                  | `request-logging.ts`: "Never the URL, query…"; no HTTP auto-instrumentation                                                                                        | Consistent with the contract for API telemetry. The "redacted from logs" claim was replaced with the precise one                               |

## Documentation changed

- `packages/platform/authn/README.md`:
  - a requirement set (Purpose, Required behavior, Invariants, Bounds, Not required);
  - the source layout and the full public interface, including the three Admin reads and the owner-tag exports;
  - the browser workspace named correctly as `@offscreen/authn-web`;
  - known gaps.
- `docs/technical/platform/identities-and-access.md`: the session projection includes `ownerTag`; the sign-out obligation; session incarnation is now current, under heading `#session-incarnation-tag`.
- `docs/technical/platform/http-api-and-client-contracts.md`: `/api/me` includes `ownerTag`; session incarnation is now current, under heading `#session-incarnation`; the SSE query-field statement is made precise.
- `docs/technical/platform/verification-programmes.md`: the AuthN source-correction obligation names the confirmed sign-out and OAuth-parameter defects.
- W6-08 `CHANGE.md` and `TASKS.md`: anchor fragments follow the renamed headings, and nothing else changes.

## Review

**Focused review (ChatGPT), 2026-12-09: REVISE** of `5b5a11e65e9e4d885d77de2cfc643bf9905e782c` against main `cb095cf359141744449c1108365df05ad4f7f2e2`. "The requirements consolidation is substantially sound." Corrections applied in one pass:

| Finding               | Correction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H01 Atomicity         | User and provider-account provisioning is atomic; session issuance follows it. A provisioned identity may outlive a failed session issuance, and a later sign-in recovers it. Failed or uncertain provisioning never yields authenticated success. No promise is made about abandoned sign-ins or lost responses.                                                                                                                                                                                                                             |
| M01 Provider deadline | Restored the selected 5 s per-provider-call policy until an equivalent native mechanism is established.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M02 Privacy           | Exposure is now required end to end. Application credentials are distinguished from the transient OAuth `code` and `state` parameters. The API's URL exclusion is stated as proven; proof for Next, the ingress and other telemetry is moved to the infrastructure owner.                                                                                                                                                                                                                                                                     |
| M03 Classification    | Signatures, the table count, the one-SDK-copy mechanism and the tag derivation moved to the README's source notes; their guarantees stay as requirements. Cardinality is now "one provider identity maps to at most one local user". Sign-out withholds success and keeps the credential on failure or uncertainty, with no promise that the row survived. Rate limits are 60/60 s configured and 3/10 s native for sign-in, standing confirmed in the installed limiter. Private development exposure is separated from public registration. |
| M04 HTTP contract     | Removed the route inventory and the obsolete "no story, play, library or developer route" statement; the inventory is the API README's. Stated the header rule with the explicit SSE exception. Tag properties (cross-replica stability, rotation) are owned by identity and access; fencing and no automatic replay by the HTTP contract; the README points to both.                                                                                                                                                                         |

**Focused confirmation (ChatGPT), 2026-12-09: ACCEPT** of `5eb7973523d5281ad3e0756b928d25aa39606519` (observed main `8c9a375f6`). All five findings resolved; no further requirements review. Closure clarifications: the README's session-read sentence now states proceed, 401, 503 and sanitized 500, and the verification owner's upgrade target reads 1.7.30.

## Planner decisions for AUTHN-SAFE-01

Recorded from the review. ChatGPT verified Better Auth, its Drizzle adapter and CLI 1.7.30 (published 2026-12-07) and inspected its tagged source.

- **Target:** move directly to 1.7.30, aligning server, browser, adapter and CLI.
- **SDK mechanisms, all native:**
  - native `transaction: true`;
  - a `hooks.before` restricting OAuth parameters and enforcing redirect-header safety;
  - native session lookup and `revokeSession`, which reads back the deletion, before the normal native sign-out;
  - `disableSessionRefresh` for the fixed seven days.
- **Error handling:** `onAPIError.throw`, together with a demonstrated sanitized host error boundary.
- **Telemetry:** verified and disabled through supported configuration.
- **Provider deadline:** actual 5 s settlement per provider call. A minimal exact-version dependency patch is the preferred fallback; patch authorization is still pending.
- **Excluded:** a global `fetch` patch, a custom OAuth provider, an authentication framework and a second session store.
- **Drizzle:** keep 0.45.2 and its existing native transaction patch.
- **Zod:** move Authn's own `zod` to 4.6.7, already in the lockfile; no workspace-wide Zod upgrade.
- **SDK copies:** verify Better Auth and Better Call resolution along the actual server execution path, including `APIError` recognition; no forced global deduplication across unrelated runtimes.
- **Telemetry, at acceptance:** disable explicitly. If the SDK lets an environment variable override the disabled setting, refuse that configuration before constructing the SDK; never mutate the process environment.
- **Lockfile:** settle actual ownership before any dependency edit.
- **Schema:** preserve generated constraints, persisted identities, existing sessions and immutable migration history; any schema change needs explicit review.
- **Construction:** not started; provider-deadline patch authorization is pending.
- **Database prerequisite:** already on main (`patches/drizzle-orm@0.45.2.patch`, `patchedDependencies`, `packages/foundation/db/test/unit/native-transaction.test.ts`). No new database correction.

## AUTHN-SAFE-01 preparation (read-only)

These facts come from public registry metadata (`npm view`) and the installed tree. Nothing was installed or changed.

- **Patched Drizzle.** The installed Authn adapter and `@offscreen/db` both resolve `drizzle-orm@0.45.2_patch_hash=134537ae…`. The `@better-auth/drizzle-adapter` 1.7.30 peer range is `drizzle-orm ^0.45.2 || >=1.0.0-rc.1 <2.0.0`, so the patched copy stays eligible. The patch is keyed to the exact version, so it carries over only while Drizzle stays at 0.45.2.
- **Zod.**
  - `better-auth`, `@better-auth/core` and `auth` 1.7.30 require `zod ^4.6.6`, while Authn and nine other workspace packages pin `zod` 4.6.5.
  - Unless Authn's pin moves to 4.6.6 or later, the SDK resolves its own Zod copy; the lockfile already holds 4.6.7.
  - The one-SDK-copy invariant needs a single `better-call` resolution, since 1.4.0 already resolves twice, once per Zod version. AUTHN-SAFE-01 should verify this.
- **Better Call.** `better-auth` 1.7.30 pins `better-call` 1.4.6, and `@better-auth/core` takes `~1.4.5`. Today's copy is 1.4.0.
- **Telemetry.**
  - 1.7.30 still depends on `@better-auth/telemetry`.
  - At 1.7.5, telemetry is off unless enabled, but `BETTER_AUTH_TELEMETRY=true` in the environment enables it even when the configuration says `enabled: false` (it is an OR).
  - Recheck this at 1.7.30. Configuration alone may not be enough.
- **Schema compatibility:** NOT RUN. It needs the 1.7.30 CLI in a worktree: generate with `schema:generate` and diff against `src/db/tables.ts` and `0000_initial.sql`.
- **Lockfile ownership:**
  - No open Change on main owns `pnpm-lock.yaml` or `pnpm-workspace.yaml`. The remote branches whose lockfile still differs from their merge base are all joined or archived.
  - The open DEV-05A and DEV-05B branches touch only `tsconfig.json`.
  - The one unpublished local branch that changes the lockfile is `change/repo-tools-cleanup` (2026-12-08). Its standing is unknown, and its owner should confirm whether it is still live.

## Remaining open

- **Provider-deadline patch:** authorization is pending, owned by the planner or owner.
- **Paths outside the API:** proof that the event-stream URL and the OAuth callback URL are not recorded outside the API, owned by infrastructure.
- **Exposure decisions:** public registration and public exposure, owned by the owner.

## Mechanism assessment

**Retain:**

- `authOptions` and `createAuth` (native configuration, with no wrapper), `readAuthConfig`, `resolveSession`;
- `owner-tag.ts` (49 lines), `currentUserSchema`;
- the Admin reads (real consumers, explicit ids only);
- the generated `db/tables.ts`;
- the three Better Auth re-exports, which keep one SDK copy.

**Modify (the corrective Change):** `src/auth.ts` (52 lines):

- `drizzleAdapter(..., { transaction: true })`, subject to decision 5;
- `onAPIError: { throw: true }`, so unexpected errors reach the API's existing safe error boundary instead of `console.error`;
- `hooks.before` for `/sign-in/social`, refusing caller OAuth parameters and header-unsafe callback URLs;
- `hooks.before` for `/sign-out`, enforcing strict revocation;
- `session.disableSessionRefresh: true`, available in 1.7.5 `routes/session.mjs`, in place of the unused `updateAge`. The fixed 7-day policy then becomes explicit instead of depending on every read passing `disableRefresh`.

**Remove candidates (small, optional):**

- `updateAge` (above).
- The duplicated tag regex in `schemas.ts` and `owner-tag.ts`. It could be one pattern exported from the browser-safe `schemas.ts`.
- `deriveOwnerTag` and `deriveOwnerTagKey` are exported from the barrel only for tests. Keeping them is cheap; a Knip lead only.

**Missing required mechanisms:** strict sign-out, OAuth parameter refusal, the provider deadline and atomic provisioning, all listed in the README known gaps.

**Recommended next Change: AUTHN-SAFE-01**, on Better Auth 1.7.30 as the planner decided above.

- **Scope:**
  - the 1.7.30 alignment, across the catalog, the adapter and CLI pins and the matching Zod;
  - a schema-generation diff;
  - `src/auth.ts` configuration and hooks.
- **Proof:** provider-free, in `tools/api-integration`:
  - a failed or uncertain revocation withholds success and keeps the cookie;
  - extra scopes and parameters are refused before any provider traffic;
  - a failure during provisioning leaves no partial user;
  - an unexpected error prints nothing to the console;
  - telemetry stays off.
- **Provider deadline:** waits on patch authorization.
