# Foundation packages

Shared Node foundation workspaces under `packages/foundation/`. Each package keeps production code and offline tests in a consistent layout.

## Common source and test layout

```text
src/                 production code, each unit spec beside the file it proves
test/
  public/            checks of the built package
  integration/       component interaction suites
  fixtures/          test support and data
```

Only populated directories exist in a given package; omit empty buckets.

## Standard scripts

| Script | Role |
| --- | --- |
| `build` | Compile production TypeScript (`tsc`) |
| `typecheck` | Check production and typed test contracts |
| `test:unit` | Build (where required) and run offline suites |
| `test:integration` | Explicit integration execution where applicable |

## Test runner conventions

- **Vitest in TypeScript** runs the unit and integration tests, with the shared configuration of `@offscreen/config/vitest/server` ([integration testing](../../.agents/rules/integration-testing.md)). `@offscreen/temporal-payloads` and `@offscreen/config`'s own tests still use Node's runner.
- **Tests of a package's public surface** (`test/public/*.test.mjs`) stay on Node's runner: they import the built package as a consumer does.
- **Public compiled output paths** stay as they are today (including `@offscreen/db` publishing under `dist/src/`).

## Packages

| Package | Offline tests | Notes |
| --- | --- | --- |
| `@offscreen/cache` | Specs beside their files, `test/public/` | Specs compile to `build/`; `test/integration/` needs Redis for two files |
| `@offscreen/db` | Specs beside their files, `test/public/` | Fixture migrations under `test/fixtures/`; `test/integration/` needs PostgreSQL |
| `@offscreen/text-versioning` | Specs beside their files, `test/public/` | The store's `test/integration/` needs PostgreSQL |
| `@offscreen/object-storage` | Specs beside their files, `test/public/` | Public checks run against `dist/`; `test/integration/` needs an S3-compatible store |
| `@offscreen/observability` | Specs beside their files, `test/public/` | `test/integration/`: two files need PostgreSQL |
| `@offscreen/config` | — | Shared TS configs only |