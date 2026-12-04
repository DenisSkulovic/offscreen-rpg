# @offscreen/authn

Server-side authentication for the product: one native Better Auth instance (GitHub sign-in, database-backed cookie sessions) over the `@offscreen/db` Drizzle client.

| Entry | Contents |
| --- | --- |
| `@offscreen/authn` | `createAuth(db, config)`, `readAuthConfig(env)`, `resolveSession(auth, headers)` and their types |
| `@offscreen/authn/schemas` | Browser-safe `currentUserSchema` / `CurrentUser` (`{ id, name, email }`) |
| `@offscreen/authn/db` | Drizzle declarations of the five auth tables and relations; the single schema source for `tools/db-migrations` |

`src/db/tables.ts` is generated: `pnpm --filter @offscreen/authn schema:generate` (offline, placeholder credentials). The API mounts three native operations and guards `GET /api/me`; permissions belong to later authorization work. Workers never hold an auth instance.

```bash
pnpm --filter @offscreen/authn build
pnpm --filter @offscreen/authn test
```
