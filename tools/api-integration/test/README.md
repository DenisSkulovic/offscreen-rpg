# Current API integration tests

**First look:** two provider-free tests that run through the compiled package, and one native suite of the API's authentication handling against a disposable PostgreSQL. What the authn instance itself guarantees is tested in [its package](../../../packages/platform/authn/README.md). None is a connected Next/Temporal/Chromium suite. For pure React state use the web-local Vitest runner.
**Start:** [integration safety guide](../README.md); run `pnpm test:auth` from the root.

## Existing tests

| Need to prove | Test source | What it establishes |
| --- | --- | --- |
| Disabled email routes | `auth-email-disabled.test.ts` | Ephemeral listener and admission |
| API startup | `bootstrap.test.ts` | Ephemeral HTTP, health, removed routes, error redaction |
| Story journey | `story-journey.integration.ts` | Over a running stack with a scripted route: start, replayed start, passage 1, choose, passage 2 (`API_ORIGIN`, `API_COOKIE`, `API_OWNER_TAG`, `STARTER_PIN`; not run by `test`) |
| Native authentication | `auth-native.integration.ts` (`test:native`) | Real API, Better Auth and PostgreSQL with a GitHub stand-in on `fetch`: sign-in and sign-out through the mount, 503 for an unavailable identity store, the sanitized raw-mount boundary, and shutdown waiting for a stalled callback with a disconnected client |

Helpers live beside them.

## Side effects

- No live OAuth, no Storyteller execution and no paid provider. Only `test:native` uses SQL: it needs one disposable PostgreSQL superuser URL in `DB_TEST_ADMIN_URL`, creates the exact `game_migrate` and `game_runtime` roles and one uniquely named database there, refuses an instance that already has those roles, and drops only what that run created, also after a partial setup (`AUTH_NATIVE_FAILPOINT=after-database` proves that path).
- Tests start ephemeral loopback listeners only; do not run them against shared or hosted resources.
- Standalone dependency build only when necessary: `pnpm exec turbo run build --filter=@offscreen/api-integration^...`, then the package `test:integration` script (native `.ts` tests, no package build).

Maintain this map only when test entrypoints or safety behavior change.
