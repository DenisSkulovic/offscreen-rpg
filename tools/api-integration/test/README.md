# Current API integration tests

**First look:** four provider-free tests that run through the compiled package. They are not connected Nest/PostgreSQL/Next/Temporal/Chromium suites. For pure React state use the web-local Vitest runner.
**Start:** [integration safety guide](../README.md); run `pnpm test:auth` from the root.

## Existing tests

| Need to prove | Test source | What it establishes |
| --- | --- | --- |
| Provider and cookie configuration | `auth-options.test.ts` | Better Auth options composition; no real GitHub exchange |
| Validation and redaction | `auth-config.test.ts` | Config validation and secret redaction |
| Disabled email routes | `auth-email-disabled.test.ts` | Ephemeral listener and admission |
| API startup | `bootstrap.test.ts` | Ephemeral HTTP, health, removed routes, error redaction |

Helpers live beside them.

## Side effects

- No live OAuth, no SQL or reset, no Storyteller execution and no paid provider.
- Tests start ephemeral loopback listeners only; do not run them against shared or hosted resources.
- Standalone dependency build only when necessary: `pnpm exec turbo run build --filter=@offscreen/api-integration^...`, then the package `test:integration` script (native `.ts` tests, no package build).

## Historical

The removed connected suite routes (story, browser, private-route, SSE, Storyteller and focused runner) are historical, not current proof. The previous maps are retained at [previous README](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f3b228d05951c823bab6bc1f717b13518e069b3/tools/api-integration/README.md) and [previous test map](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f3b228d05951c823bab6bc1f717b13518e069b3/tools/api-integration/test/README.md).

Maintain this map only when test entrypoints or safety behavior change.
