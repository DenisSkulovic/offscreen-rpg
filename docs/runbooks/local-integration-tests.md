# Local integration tests

Provider-free verification. Choose an exact package, test source and resource owner. Ordinary unit tests do not require a database or Temporal server.

## Disposable database checks

Only an explicitly assigned isolated disposable PostgreSQL instance with separately authorized administrative access is eligible for the database component integration suite. Verify endpoint, postgres administrative role, instance custody and absence of another running suite before connecting. A test database name or loopback address alone is not ownership. Never use development, release, shared, remote customer, production or a peer's test resources. Do not print connection strings or credentials. Do not retry an unknown commit.

## PostgreSQL component

`pnpm --filter @offscreen/db test` compiles the tests into `build/` and runs the offline unit tests. Root `pnpm test:db` invokes the DB integration script (which compiles into `build/` itself) against an isolated instance given by `DB_TEST_ADMIN_URL` (superuser `postgres`). The fixture creates and drops randomized databases and roles it recorded itself, and runs serially (concurrency 1). Read the exact fixture and [DB package README](../../packages/foundation/db/README.md) before execution. No non-disposable target, no replay after unknown commit.

The [verification runner](../technical/platform/verification-programmes.md) has separately authorized owned resource programmes. Do not point them at an existing tenant or infer native PASS from unit tests.

## Identity checks

The current `@offscreen/api-integration` package script `test:integration` runs the `auth-options`, `auth-config`, `auth-email-disabled` and `bootstrap` `.ts` tests natively on Node 24; root `pnpm test:auth` builds that workspace closure first. These are not the old connected story/browser suites. Inspect actual fixtures before execution; no real OAuth exchange is demonstrated merely by passing them.

The API package has its own focused HTTP/auth and startup tests. The Web package has local Vitest tests. The Worker README distinguishes offline unit tests from its disposable native Temporal test. Use those narrower suites when sufficient.

## Retired integration entrypoints

Six root aliases (story, longform, staff bootstrap, focus, baseline and test-database reset) and three obsolete executables (focused integration, baseline, reset) are withdrawn. The integration package has no `test:stories` script. No live retry, seed, provider-grant, rehearsal or legacy activation. A new connected campaign/browser proof needs a selected implementation and exact owned fixtures.

Record HEAD, exact command, scope, result and cleanup. No test here authorizes provider calls or protected mutation.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/local-integration-tests.md).
