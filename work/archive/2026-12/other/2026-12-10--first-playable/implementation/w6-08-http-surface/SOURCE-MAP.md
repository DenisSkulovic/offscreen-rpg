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
| `apps/api/src/http/` | Does not exist | T02 creates the Problem Details filter ([stack server](../../../../../../../.agents/rules/stack-server.md#http-contracts-and-errors)) |
| `apps/api/package.json:23` | `node --test test/*.test.mjs` over `dist` | T07 adds `test:integration` |
| `packages/platform/authn/src/session.ts:21–45` | `getSession` with no cookie cache and no refresh; projects to `{actor, user}`, dropping `session.session.id` | Derive `ownerTag` before projecting (T01) |
| `packages/platform/authn/src/schemas.ts:4–10` | `currentUserSchema` strict `{id, name, email}` | Adds `ownerTag` |
| `packages/platform/authn/src/config.ts:22,37` | `BETTER_AUTH_SECRET` (at least 32 characters) parsed into `secret` | HKDF key derived once (T01) |
| `packages/platform/authn/src/auth.ts:36` | Better Auth rate limit 60 per 60 s, database storage | Unchanged; story routes add only the LWP stream caps |
| `packages/foundation/cache/src/client.ts:30–40` | Command timeout 100 ms, socket timeout 30 s | Subscriber uses `duplicate()` with long-lived options (T04) |
| `packages/domain/stories/src/index.ts` (target) | No member-scoped list read | `listMemberStories` (T03) |

## Planning questions (resolved at readiness)

- **G1 Hint emission points — resolved.** W6-06 composers and W6-07 `createActivities` declare `hints?: {storyChanged(storyId)}` with a no-op default; this Change supplies the implementation from the composition root. No serial amendment.
- **G2 `version` and `status_ordinal` — resolved.** Derived, no column. `version` is an opaque equality token (W6-08 T03); W6-09 orders by request sequence. `status_ordinal` is a comparison of the projected phase (T04).
- **G3 Route rate limits — deferred with a trigger.** Not a blocker for the development POC. Before external onboarding: `@nestjs/throttler` with Redis storage keyed by actor on the launch and mutation routes, values from validated configuration (owner value).
- **G4 Preview publisher ownership — resolved.** W6-08 owns the player hint publisher; the dev-channel preview publisher and `canDisclose` belong to [W6-10](../w6-10-workbench/ISSUE.md), which owns the designation.
