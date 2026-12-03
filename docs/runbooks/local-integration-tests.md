# Local integration tests

Provider-free verification. Choose an exact package, test source and resource owner. Ordinary unit tests do not require a database or Temporal server.

## Disposable database checks

Only an explicitly assigned disposable database is eligible for destructive integration checks. Verify endpoint, database, role, ownership and absence of another running suite before connecting. A test database name alone is not ownership. Never use a shared tenant, release data, remote customer database or a peer's test resource. Do not print connection strings or credentials.

## PostgreSQL component

`pnpm --filter @offscreen/db test` builds and runs offline unit tests. `pnpm test:db` builds the DB package and invokes its integration script, which uses the disposable `offscreen_db_test` database via `DATABASE_TEST_URL`. It creates/drops fixture objects and runs with concurrency 1. Read the exact fixture and [DB package README](../../packages/foundation/db/README.md) before execution. No automatic reset of a non-disposable target, no retries after unknown commit.

The [verification runner](../technical/platform/verification-programmes.md) has separately authorized owned resource programmes. Do not point them at an existing tenant or infer native PASS from unit tests.

## Identity checks

The current `@offscreen/api-integration` package script `test:integration` selects compiled `auth-options`, `auth-config`, `auth-email-disabled` and `bootstrap` tests; root `pnpm test:auth` builds that workspace closure first. These are not the old connected story/browser suites. Inspect actual fixtures before execution; no real OAuth exchange is demonstrated merely by passing them.

The API package has its own focused HTTP/auth and startup tests. The Web package has local Vitest tests. The Worker README distinguishes offline unit tests from its disposable native Temporal test. Use those narrower suites when sufficient.

## Retired integration entrypoints

The old story, longform and focused integration commands may still appear in root scripts or tooling but no longer establish a current game test lane. The integration package has no `test:stories` script. Do not execute legacy reset, seed, provider-grant or live rehearsal commands to make these paths work. A new connected campaign/browser proof needs a selected implementation and exact owned fixtures.

Record HEAD, exact command, scope, result and cleanup. No test here authorizes provider calls or protected mutation.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/local-integration-tests.md).
