# Foundation packages

Shared Node foundation workspaces under `packages/foundation/`. Each package keeps production code, offline tests and (where present) qualification tooling in a consistent layout.

## Common source and test layout

```text
src/                 production only
test/
  unit/              deterministic offline suites
  integration/       component interaction suites
  typecheck/         compile-time contracts
  fixtures/          test support and data
verification/        specialized qualification tooling
```

Only populated directories exist in a given package; omit empty buckets.

## Standard scripts

| Script | Role |
| --- | --- |
| `build` | Compile production TypeScript (`tsc`) |
| `typecheck` | Check production and typed test contracts |
| `test` | Build (where required) and run offline suites |
| `test:integration` | Explicit integration execution where applicable |
| `qualify` | Guarded native qualification where applicable |

## Test runner conventions

- **Node built-in test runner** remains the default (`node --test`).
- **TypeScript** is the default for new ordinary unit/integration tests in compiled packages (for example `@offscreen/db`, `@offscreen/cache`).
- **Retain `.mjs` suites** that exercise compiled artifacts, hostile runtime inputs, injected SDK clients, or qualification tooling. Do not blanket-convert existing `.mjs` files and do not introduce tsx, Vitest, or Jest for these foundations without an explicit decision.
- **Public compiled output paths** stay as they are today (including `@offscreen/db` publishing under `dist/src/`).

## Packages

| Package | Offline tests | Notes |
| --- | --- | --- |
| `@offscreen/cache` | `test/unit/`, `test/distributed/` | Production tests compile to `build/cache-tests/` |
| `@offscreen/db` | `test/unit/`, `test/integration/`, `test/typecheck/` | Fixture migrations under `test/fixtures/` |
| `@offscreen/document-versioning` | `test/unit/`, `test/integration/`, `test/fixtures/` | Legacy verification under `verification/` |
| `@offscreen/object-storage` | `test/unit/`, `test/fixtures/` | `.mjs` against `dist/` |
| `@offscreen/runtime-logging` | `test/unit/`, `test/typecheck/` | `.mjs` against `dist/` |
| `@offscreen/observability` | `test/unit/` | `.mjs` against `dist/` |
| `@offscreen/temporal-runtime` | `test/unit/`, `test/integration/`, `verification/` | Native SDK guards on integration |
| `@offscreen/config` | — | Shared TS configs only |