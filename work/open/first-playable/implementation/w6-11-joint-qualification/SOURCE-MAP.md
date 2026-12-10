# W6-11 | Source map

Verified 2026-12-06 on `implementation/wave-vi-first-playable` `84f88fd2e` (W6-07b and W6-05 joined; the rest of Wave VI and WVW-07/08/09 not yet present). Every row marked *planned* is a predecessor postcondition and is re-verified when the anchors are refreshed at dispatch.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `apps/web/package.json:5–13` | Scripts: `dev`, `build`, `typecheck`, `test` (Vitest); no `test:e2e` | T01 adds `test:e2e`; T07 adds `qualify:first-story` |
| Repository manifests | No `@playwright/test` or `@axe-core/playwright` anywhere | T01 adds both as `apps/web` devDependencies (custodian lockfile) |
| `apps/web/next.config.ts` | `output: 'standalone'`, `allowedDevOrigins: ['127.0.0.1']`, security headers on non-`/api` paths | None; `next start` on `127.0.0.1` |
| `apps/web/app/` | `(authenticated)`, `sign-in`, `healthz`, `layout.tsx`, `page.tsx` | *Planned:* W6-09 story routes, W6-10 `/dev/stories/[storyId]`, W6-10b archive routes |
| `packages/platform/authn/src/auth.ts:10–43` | `authOptions(db, config)`: GitHub is the only social provider; no plugins; DB sessions, cookie cache off | None. The T01 fixture builds a separate test-process instance from `authOptions` plus `testUtils()` |
| `better-auth` 1.7.5 (`pnpm-workspace.yaml:22`) | Ships `better-auth/plugins/test-utils` with `createUser`, `saveUser`, `login`, `getCookies({userId, domain})` | Used by the T01 session fixture only |
| `packages/ai/models/test/integration/durable/fixture-server.ts:26–44` | `TEMPORAL_CLI_SHA256` for CLI 1.10.1; isolation guard requiring only `lo` | T01 reuses the digest rule; the browser stack uses the egress guard when `unshare` is not possible |
| `packages/foundation/db/src/migrations/migrate.ts:188` | `applyMigrations` | T01 applies the full stream from empty |
| `packages/foundation/cache/src/config.ts` | `readRedisConfig` reads `REDIS_URL`; the cache integration suite uses `CACHE_TEST_REDIS_URL` | T01 maps `CACHE_TEST_REDIS_URL` to the stack's `REDIS_URL` |
| `apps/worker` | *Planned (W6-07 T06):* Zod env with `WORKER_ROLE`, `MODELS_TRANSPORT`; `scripted` refused in production | T01 starts the `story-play` role |
| W6-04 T07 `test/fixtures/**` | *Planned:* the disposable composition fixture role | T01 uses it as the runtime role |
| `apps/api` | *Planned (W6-08):* `/api` routes, `OwnerTagGuard`, SSE and polling; boots with `OFFSCREEN_DEPLOYMENT` and archive keys (W6-10b T03) | Started as a child process; no change |

## Gaps

- Browser binaries: `pnpm exec playwright install chromium` downloads Chromium once per machine and CI image. That is a tooling download, not a provider call; the custodian runs it, and the receipt records the version.
- If no transaction-timing instrumentation exists around `financeTransaction` when T06 runs, T06 samples `pg_locks` instead. It does not add instrumentation to Usage.
