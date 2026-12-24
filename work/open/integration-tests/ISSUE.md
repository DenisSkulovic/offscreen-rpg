# TEST-01 | Integration tests that each catch something, on the conventional tools

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `maintenance/integration-vitest`, with one short branch for each group of units
**Selected by:** owner, 2026-12-24

## Outcome

Every integration case names a failure that only a real dependency can show. Server units run their unit and integration tests on Vitest in TypeScript, with coverage for each kind, on one shared disposable server.

## Requirements

- **Kind of change:** maintenance (perfective); a requirements change in `@offscreen/config` (CFG-17 to CFG-22) and `@offscreen/db` (DB-52 to DB-60).
- **Requirements built to:** the [integration testing standard](../../../.agents/rules/integration-testing.md) and the unchanged statements of every unit whose tests move.

## Owner decisions

- 2026-12-24: be ruthless and decisive with the existing tests; build what is industry standard and conventional.
- 2026-12-24, quality controls: these three changes are approved, and no other.
  1. `packages/foundation/config/package.json`: the entries `./vitest/server` and `./case-end`, and Vitest as an optional peer.
  2. `.dependency-cruiser.cjs`: the exception for `tools/api-integration`, which no longer exists, goes.
  3. The root `test:integration` script runs two packages at once instead of one.

## Scope

- **In scope:** the cut of cases that prove nothing of their own; the shared test database; the move to Vitest and TypeScript; the rewrite of cases that sleep, depend on order or prove several things; integration coverage.
- **Out of scope:** `infra/environments/release/` and `infra/verification/dev-environments/`; the infrastructure scripts themselves; coverage floors, limits and allowances.
- **Removed or replaced:** a provisioner in each of eleven units, Testcontainers, `tools/api-integration`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                |
| ------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior of the product changes; only its tests and their tools do                                                               |
| System        | Changed     | [Engineering environment](../../../docs/system/engineering-environment.md): how the kinds of test run, when the last unit has moved |
| Component     | Changed     | `@offscreen/config` CFG-17 to CFG-22; `@offscreen/db` DB-52 to DB-60                                                                |
| Related pages | Changed     | The integration testing standard, `docs/guides/testing.md`, the README of each moved unit                                           |

## Plan

1. Audit and cut, area by area. Built.
2. The shared test database. Built; `@offscreen/db` covers 92% of its lines in unit tests.
3. The shared Vitest configuration, with `billing` as the example. Built.
4. The other server units: built. Then the API, the Worker and the tools.
5. The cases to rewrite and the missing proofs the audit found.
6. The third approved change. Built.

## Verification plan

- **Acceptance criteria:** the lines integration reaches before and after a cut are compared, and a loss is explained; the same titles run before and after a move; in each moved unit a planted failure is seen.
- **Checks and verification points:** every suite on the merged tree, `pnpm check:structure` with the reviewed revision, `pnpm check:trace`, `pnpm docs:check`; then the pre-push hook.

## Footprint

Test files, fixtures, test scripts and `vitest.config.ts` of every server unit; `packages/foundation/db/src/test-database/`; `packages/foundation/config/{unit-test,vitest}/`; `scripts/repo-tools/test-kinds.check.mjs`. Production code changes only where a test shows a defect.

## Progress

- The cut is built: integration files fell from about 79,000 to about 44,600 lines, and no line of code lost its only test.
- Twelve PostgreSQL suites pass on one shared server, three at a time.
- `billing` runs on Vitest. The stubs' last checks did not run there at first; `atCaseEnd` (CFG-21, CFG-22) corrects that.
- Every server package and the two database tools run on Vitest, each with a planted failure seen. The API, the Worker, `temporal-payloads` and `tools/verification` are still on Node's runner.
- The root `test:integration` command runs two packages at once on one server: 47 tasks PASS in 2 min 20 s, without Web and the design system.
- NOT RUN: the browser journeys, `infra:verify` and the container tests of the local observability tools.
