# `@offscreen/authn`: sign-in and sessions

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Server-side authentication: one native Better Auth instance (GitHub sign-in, database-backed cookie sessions) over the `@offscreen/db` Drizzle client. The cross-package rules it serves are owned by [identity and access](../../../docs/system/identity-and-access.md) and the [API requirements](../../../apps/api/REQUIREMENTS.md#required-behavior).

## Source map

| Path                | Responsibility                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/auth.ts`       | `createAuth`, `authOptions`: the native Better Auth configuration, the sign-in and sign-out hooks, and the derived owner-tag key  |
| `src/config.ts`     | `readAuthConfig`: environment validation                                                                                          |
| `src/session.ts`    | `resolveSession`                                                                                                                  |
| `src/owner-tag.ts`  | Owner-tag key derivation, tag derivation and the caller check                                                                     |
| `src/schemas.ts`    | `currentUserSchema` and the owner-tag format                                                                                      |
| `src/db/queries.ts` | The three identity reads for administration, and expired-session pruning                                                          |
| `src/db/tables.ts`  | Generated table declarations: `pnpm --filter @offscreen/authn schema:generate` (offline, placeholder credentials)                 |
| `test/*.test.ts`    | Specification tests without a database (`test`)                                                                                   |
| `test/native/`      | Specification tests of the instance's own handler over a disposable PostgreSQL, with a GitHub stand-in on `fetch` (`test:native`) |

| Entry                      | Exports                                                          | Consumers                                                                                         |
| -------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@offscreen/authn`         | `createAuth`, `readAuthConfig`, `resolveSession`                 | API bootstrap and `AuthGuard`                                                                     |
|                            | `OWNER_TAG_HEADER`, `checkOwnerTag`                              | API `OwnerTagGuard`                                                                               |
|                            | `readUserSummariesForAdmin`, `readUserSummaryForAdmin`                          | `@offscreen/admin`                                                                                |
|                            | `findUserIdByEmailForAdminSetup`                                    | `infra/development/admin-setup.mjs`                                                               |
|                            | `toNodeHandler`, `parseCookies` from Better Auth                 | API HTTP host, which imports Better Auth only through this package (one SDK copy)                 |
|                            | `authOptions`, `deriveOwnerTag`, `deriveOwnerTagKey`, `APIError` | Tests and test fixtures only (API tests, `apps/web/e2e`, `infra/development/local-admin.e2e.mjs`) |
| `@offscreen/authn/schemas` | `currentUserSchema`, `CurrentUser`                               | API, the `apps/web` server session read, `@offscreen/authn-web`                                   |
| `@offscreen/authn/db`      | The five tables and relations                                    | `tools/db-migrations`                                                                             |

The API mounts exactly three native operations: `POST /api/auth/sign-in/social`, `GET /api/auth/callback/github` and `POST /api/auth/sign-out`. The browser client in `@offscreen/authn-web` is a separate runtime and keeps its own `better-auth` dependency.

## How it is built

Better Auth, its Drizzle adapter and CLI at 1.7.30:

- `authOptions` passes `transaction: true` to `drizzleAdapter`, so the native first sign-in creates the user and the account in one transaction over the patched Drizzle client.
- `session.disableSessionRefresh` makes every native read non-renewing, whatever the caller passes; the cookie cache is off.
- A `hooks.before` in `createAuth` refuses the caller fields `scopes`, `additionalParams`, `loginHint`, `idToken` and `additionalData`, and a redirect URL that Node would refuse as a `Location` header. That check matters because Better Call's Node adapter catches a refused header itself and answers a plain 500 with the error text, which never reaches the API boundary. The native origin check refuses an untrusted redirect URL.
- Sign-out: Better Auth's router runs its trusted-origin and CSRF check before the endpoint. The hook then reads the current session through native `getSession` and revokes it through native `revokeSession`, which deletes the row and reads it back. Anything but a confirmed revocation, or a confirmed absent session, answers 503 with no `Set-Cookie`; native `/sign-out` then clears the cookie only after confirmation. Nested SDK calls keep their own response headers, so a failed nested call clears nothing.
- `onAPIError.throw` and `logger.disabled`: typed SDK errors stay native responses, and any other failure rejects to the host. Nothing is printed.
- `databaseHooks`: account writes replace every GitHub token with `null` (nothing calls the GitHub API after sign-in), and each new session deletes expired sessions, ignoring a failure. The SDK itself prunes expired OAuth state (at most once a minute per instance) and idle rate-limit counters.
- `telemetry.enabled: false`, and `readAuthConfig` refuses a truthy `BETTER_AUTH_TELEMETRY`, which the SDK would otherwise honor over the configuration.
- Rate limiting is the native database limiter, keyed by `x-offscreen-client-ip` and the path.
- The provider deadline is an exact-version patch of `@better-auth/core@1.7.30` ([patches](../../../patches/README.md)), because no native option bounds the token exchange.
- `resolveSession` calls native `getSession` with `disableCookieCache` and `disableRefresh`, and maps the SDK's `FAILED_TO_GET_SESSION` error to `unavailable`.
- `ownerTag = "v1.player." + hex(HMAC-SHA-256(key, "v1|player|" + userId + "|" + sessionId))`, with the key derived from `BETTER_AUTH_SECRET` by HKDF.
- Provider-identity uniqueness is the generated `account_provider_identity_unique` index on `(providerId, accountId)`. Schema generation with the 1.7.30 CLI matches the declared tables except that index, which is kept.

## Development

```bash
pnpm --filter @offscreen/authn build
pnpm --filter @offscreen/authn test
# native: one disposable PostgreSQL superuser URL on loopback only
DB_TEST_ADMIN_URL=... pnpm --filter @offscreen/authn test:native
```

`test:native` creates the `game_migrate` and `game_runtime` roles and one uniquely named database, refuses an instance that already has those roles, and drops only what it created. The API's own handling (mount, 503, sanitized 500, draining) is tested in [`tools/api-integration`](../../../tools/api-integration/test/README.md).

## Known gaps

- **Paths outside the API.** API request logs and spans never record URLs, so the event-stream `?owner=` tag and the OAuth callback parameters do not reach API telemetry. Whether Next rewrites, the ingress or other telemetry record them is unproved; that proof belongs to the infrastructure owner.
- **AN-46** (analysis) is exercised only through the API's shutdown test in `tools/api-integration`.
