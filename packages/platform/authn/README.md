# @offscreen/authn

Server-side authentication for the product: one native Better Auth instance (GitHub sign-in, database-backed cookie sessions) over the `@offscreen/db` Drizzle client.

| Entry | Contents |
| --- | --- |
| `@offscreen/authn` | `createAuth(db, config)`, `readAuthConfig(env)`, `resolveSession(auth, headers)` and their types; `APIError`, `parseCookies` and `toNodeHandler` of Better Auth for HTTP hosts |
| `@offscreen/authn/schemas` | Browser-safe `currentUserSchema` / `CurrentUser` (`{ id, name, email }`) |
| `@offscreen/authn/db` | Drizzle declarations of the five auth tables and relations; the single schema source for `tools/db-migrations` |

`src/db/tables.ts` is generated: `pnpm --filter @offscreen/authn schema:generate` (offline, placeholder credentials). The API mounts three native operations and guards `GET /api/me`; permissions belong to later authorization work. Workers never hold an auth instance.

**One copy of Better Auth.** A server host imports Better Auth only from `@offscreen/authn` and has no `better-auth` dependency of its own. `better-auth` has optional peers such as `@opentelemetry/api`, so a second dependency can make pnpm install a second copy, and `resolveSession` does not recognize an `APIError` from another copy: a known storage failure would no longer be reported as unavailable. Export what a host needs from here instead. The browser client in `@offscreen/web-authn` is a separate runtime and keeps its own dependency.

```bash
pnpm --filter @offscreen/authn build
pnpm --filter @offscreen/authn test
```

## Open obligations (2026-12-04)

- **Source correction:** `src/auth.ts` does not yet set the selected Better Auth `transaction: true`; fix before external activation.
- Better Auth stays at 1.7.5: upgrade to 1.7.29, provider deadline and `onAPIError.throw` are open. Native transaction, revocation, provider-settlement and OAuth proof are NOT RUN. Tracked in [foundation closure obligations](../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).
