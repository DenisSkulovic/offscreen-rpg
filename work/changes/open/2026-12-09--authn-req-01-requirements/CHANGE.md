# AUTHN-REQ-01 | Authn requirements consolidation

**State:** documentation candidate, awaiting ChatGPT review; not joined.
**Kind:** documentation and investigation. No source, dependency, migration or control change.
**Authority:** the requirements-first assignment (ChatGPT planner, 2026-12-09). Historical input: the archived AUTHN-D01 dossier (last present at `5cd5118b5~1`, `work/designs/archive/authn/`), its terminal disposition, and the [foundation closure obligations](../../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).
**Integration:** `main`, from `cb095cf35`. Branch `change/authn-req-01-requirements`.

## Outcome

Authn's contract lives in one requirement set in the [package README](../../../../packages/platform/authn/README.md#requirements). Implemented session incarnation is documented as current. The confirmed source deviations are recorded as known gaps, with their proof kept in the verification owner.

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

## Decisions for the planner

1. **Sign-out.**
   - Build the selected strict before-hook on `/sign-out`: a private `getSession`, then `revokeSession` with the server-resolved token, requiring confirmed revocation or absence.
   - Or first establish whether a current Better Auth release fixes `signOut`.
   - The 1.7.29 source inspected on 2026-12-03 was still affected.
2. **OAuth request parameters.** Refuse `scopes`, `additionalParams`, `loginHint`, `idToken` and `additionalData` on `/sign-in/social`, in a native before-hook or by a strict body at the API mount. The historical 400 receipt came from the design's hook, not from the SDK.
3. **Provider deadline.** Choose between an upgrade, if a release adds native deadlines, and the historically selected 5 s `AbortSignal` patch to the installed GitHub provider. Patching a dependency needs explicit approval.
4. **Upgrade target.** 1.7.29 was the latest on 2026-12-03 and must be rechecked. An upgrade moves `better-auth`, `@better-auth/drizzle-adapter` and the `auth` CLI together. It may change generated tables, so it needs a migration review.
5. **Transaction dependency.** AUTHN-D01 recorded DB-D01's Drizzle transaction correction as a prerequisite for `transaction: true`. Confirm that it holds on the current `@offscreen/db` before enabling the setting.
6. **Event-stream URL outside the API.** Whether Next rewrites or the ingress log query strings is not established here. The infrastructure owner should confirm whether `?owner=` reaches those logs.
7. **Not verified at 1.7.5:** the SDK's special sign-in rate limit (3 per 10 s) and its telemetry default. The README states only the configured 60 per 60 s.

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

**Recommended next Change: AUTHN-SAFE-01.**

- Scope: one file, `src/auth.ts`, applying the configuration and the two before-hooks above on 1.7.5, with provider-free proof in `tools/api-integration`:
  - failed revocation answers 503 and keeps the session;
  - extra scopes are refused before any provider traffic;
  - a first-login rollback leaves no partial user;
  - an unexpected error produces no console output.
- Precede it with a short release check of current Better Auth (decisions 1, 3 and 4). If a release fixes sign-out and deadlines, fold the upgrade into the same Change instead.
- The provider-deadline patch stays out unless the planner approves a dependency patch.
- Expected size: about 40–60 source lines and about 120 test lines.
