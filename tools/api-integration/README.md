# API integration: disposable full-stack verification

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

`@offscreen/api-integration` runs tests across real application/database/API/web/worker boundaries. It is a **verification harness**, not a feature owner or the default way to explore the architecture. Use the [acceptance scenarios](../../docs/product/README.md) for scenarios.

**Start small:** [test-source map](test/README.md) routes one scenario to one test and explains real Nest/DB/worker side effects. For a pure React component, use web-local Vitest; do not read or run this integration harness.

## Find the relevant verification

| Concern | Test entry | Coverage type |
| --- | --- | --- |
| Disabled email routes | `auth-email-disabled` | Ephemeral listener and admission |
| API startup | `bootstrap` | Ephemeral HTTP, health, removed routes, error redaction |
| API host | [`apps/api/test/host`](../../apps/api/test/host), run by the same script | The real process, its listener, TLS pair and local Admin files |

Run from the repository root with `pnpm test:integration --filter=@offscreen/api-integration`. No live OAuth, SQL/reset or Storyteller execution. Only when necessary, run standalone `pnpm exec turbo run build --filter=@offscreen/api-integration^...` (the workspace dependencies) and then the package `test:integration` script; the tests run as `.ts` directly and the package has no build output. Keep narrow local Vitest guidance: for a pure React component use web-local Vitest.

## Verification is not automatically harmless

Presence of a script does not authorize a DB reset, a live provider call or a launch of local processes. Database integration is separate: `pnpm test:integration --filter=@offscreen/db`, and this package's native authentication suite, only with an explicitly assigned isolated disposable PostgreSQL instance and separate authorization; see [check and test a change](../../docs/guides/testing.md). Follow the [verification rule](../../.agents/rules/verification.md) and record the exact test executed and its result rather than saying "integration passed" generically.
