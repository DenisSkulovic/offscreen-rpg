# Foundation packages

Shared Node foundation workspaces under `packages/foundation/`. Each package keeps production code and offline tests in a consistent layout.

## Common source and test layout

```text
src/                 production only
test/
  unit/              deterministic offline suites
  integration/       component interaction suites
  typecheck/         compile-time contracts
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

- **Node built-in test runner** remains the default (`node --test`).
- **TypeScript** is the default for new ordinary unit/integration tests in compiled packages (for example `@offscreen/db`, `@offscreen/cache`).
- **Retain `.mjs` suites** that exercise compiled artifacts, hostile runtime inputs, or injected SDK clients. Do not blanket-convert existing `.mjs` files and do not introduce tsx, Vitest, or Jest for these foundations without an explicit decision.
- **Public compiled output paths** stay as they are today (including `@offscreen/db` publishing under `dist/src/`).

## Packages

| Package | Offline tests | Notes |
| --- | --- | --- |
| `@offscreen/cache` | Specs beside their files, `test/public/` | Specs compile to `build/`; `test/integration/` needs Redis for two files |
| `@offscreen/db` | Specs beside their files, `test/public/` | Fixture migrations under `test/fixtures/`; `test/integration/` needs PostgreSQL |
| `@offscreen/text-versioning` | Specs beside their files, `test/public/` | The store's `test/integration/` needs PostgreSQL |
| `@offscreen/object-storage` | Specs beside their files, `test/public/` | Public checks run against `dist/`; `test/integration/` needs an S3-compatible store |
| `@offscreen/observability` | `test/unit/` | `.mjs` against `dist/` |
| `@offscreen/config` | — | Shared TS configs only |