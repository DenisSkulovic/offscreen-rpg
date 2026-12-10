# API integration: disposable full-stack verification

`@offscreen/api-integration` runs tests across real application/database/API/web/worker boundaries. It is a **verification harness**, not a feature owner or the default method to explore game architecture. Use [QA journeys](../../docs/product/gameplay/acceptance-scenarios.md) for scenarios and [technical execution](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/platform/execution-and-delivery.md) for the intended failure/ordering semantics.

**Start small:** [test-source map](test/README.md) routes one scenario to one test and explains real Nest/DB/worker side effects. For a pure React component, use web-local Vitest after W01; do not read or run this integration harness.

## Find the relevant verification

| Concern | Test entry | Coverage type |
| --- | --- | --- |
| Provider/cookie configuration | `auth-options` | Auth options composition |
| Validation and redaction | `auth-config` | Config validation, secret redaction |
| Disabled email routes | `auth-email-disabled` | Ephemeral listener and admission |
| API startup | `bootstrap` | Ephemeral HTTP, health, removed routes, error redaction |

Run from the repository root with `pnpm test:auth`. No live OAuth, SQL/reset or Storyteller execution. Only when necessary, run standalone `pnpm exec turbo run build --filter=@offscreen/api-integration^...` (the workspace dependencies) and then the package `test:integration` script; the tests run as `.ts` directly and the package has no build output. Keep narrow local Vitest guidance: for a pure React component use web-local Vitest.

The removed connected suite routes (stories, browser, SSE, Storyteller, private-route, shared DB helpers and focused runner) are **historical, not current proof**. The old maps are retained at [previous README](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f3b228d05951c823bab6bc1f717b13518e069b3/tools/api-integration/README.md) and [previous test map](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f3b228d05951c823bab6bc1f717b13518e069b3/tools/api-integration/test/README.md).

## Verification is not automatically harmless

Presence of a script does not authorize a DB reset, a live provider call or a launch of local processes. Database integration is separate: `pnpm test:db`, and this package's `test:native`, only with an explicitly assigned isolated disposable PostgreSQL instance and separate authorization; see [local integration tests](../../docs/runbooks/local-integration-tests.md). Follow the [verification rule](../../.agents/rules/verification.md) and record the exact test executed and its result rather than saying "integration passed" generically.
