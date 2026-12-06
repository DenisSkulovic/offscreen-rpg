# W6-08 | Source map

Verified 2026-12-06:
- `main` `9ec1a05f4`: apps, AuthN, cache.
- `implementation/domain-wave-v` `26a3e2d2f`: Stories.

Story Play, Storyteller built-ins and starter content are planned postconditions of WVW-07/08, W6-02, W6-03, W6-06 and W6-07. They are re-verified at dispatch.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `apps/api/src/app.ts:46` | `bodyParser: false` | Unchanged; the route parser is registered in `configure-http.ts` (T02) |
| `apps/api/src/bootstrap/configure-http.ts:34–47` | Unsafe-method Origin check (403 `invalid_origin`), `Cache-Control: no-store`, global `useBodyParser('json', {limit:'64kb'})` at L47 | Route-specific 256 KiB parser before L47 (T02) |
| `apps/api/src/config/env.schema.ts:18–40` | Only `API_HOST` and `API_PORT`; `refuseRetiredEnvVars`; reports field names only | T02 adds the story keys |
| `apps/api/src/app.module.ts:20–30` | `buildAppModule` imports the Auth, AuthOperations and Health modules | T05 and T06 add Stories and StoryPlay |
| `apps/api/src/modules/auth/auth.guard.ts:20–40` | Authenticates the cookie session only | `OwnerTagGuard` runs after it (T01) |
| `apps/api/src/modules/auth/identity.controller.ts:4–9` | `GET /me` returns `request.user` | Gains `ownerTag` through `currentUserSchema` |
| `apps/api/src/http/` | Does not exist | T02 creates the Problem Details filter ([stack server](../../../../../.agents/rules/stack-server.md#http-contracts-and-errors)) |
| `apps/api/package.json:23` | `node --test test/*.test.mjs` over `dist` | T07 adds `test:integration` |
| `packages/platform/authn/src/session.ts:21–45` | `getSession` with no cookie cache and no refresh; projects to `{actor, user}`, dropping `session.session.id` | Derive `ownerTag` before projecting (T01) |
| `packages/platform/authn/src/schemas.ts:4–10` | `currentUserSchema` strict `{id, name, email}` | Adds `ownerTag` |
| `packages/platform/authn/src/config.ts:22,37` | `BETTER_AUTH_SECRET` (at least 32 characters) parsed into `secret` | HKDF key derived once (T01) |
| `packages/platform/authn/src/auth.ts:36` | Better Auth rate limit 60 per 60 s, database storage | Unchanged; story routes add only the LWP stream caps |
| `packages/foundation/cache/src/client.ts:30–40` | Command timeout 100 ms, socket timeout 30 s | Subscriber uses `duplicate()` with long-lived options (T04) |
| `packages/domain/stories/src/index.ts` (target) | No member-scoped list read | `listMemberStories` (T03) |

## Gaps

Flagged for readiness review. They are not redesigned here.

- **G1 Hint emission points.** LWP requires a hint on each durable change. The W6-06 composers and the W6-07 `createActivities(deps)` declare no hint port. This Change adds a `hints?: HintPublisher` dependency to both after they join, as a serial amendment. The 15 s heartbeat re-read keeps the stream correct without hints.
- **G2 `version` and `status_ordinal`.** FSX `StoryView.version` and LWP's heartbeat `status_ordinal` are named but have no record or column in [shared contracts §4.1](../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play). T03 derives `version` as a digest of the projection, and T04 compares the projected phase. Neither adds a column. A readiness reviewer confirms this suffices.
- **G3 Route rate limits.** FSX §4.1 lists 429 for "bounded read or admission overload" but selects no limits. Only the LWP stream caps are planned. Better Auth's limit covers the auth routes only.
- **G4 Preview publisher ownership.** The W6-05 packet names W6-08 for "the Redis publisher and designation-aware `canDisclose`". Here the player hint publisher is W6-08's, and the dev-channel preview publisher and `canDisclose` move to [W6-10](../w6-10-workbench/CHANGE.md), which owns the designation they depend on.
