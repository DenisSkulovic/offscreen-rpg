# TEST-01 | Integration tests that each catch something, on the conventional tools

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `maintenance/integration-vitest`, with one short branch for each group of units
**Selected by:** owner, 2026-12-24

## Outcome

Every integration case names a failure that only a real dependency can show. Server units run their unit and integration tests on Vitest in TypeScript, with coverage for each kind, on one shared disposable server.

## Requirements

- **Kind of change:** maintenance (perfective); a requirements change in `@offscreen/config` (CFG-17 to CFG-23) and `@offscreen/db` (DB-52 to DB-60).
- **Requirements built to:** the [integration testing standard](../../../.agents/rules/integration-testing.md) and the unchanged statements of every unit whose tests move.

## Owner decisions

- 2026-12-24: be ruthless and decisive with the existing tests; build what is industry standard and conventional.
- 2026-12-24, quality controls: these three changes are approved, and no other.
  1. `packages/foundation/config/package.json`: the entries `./vitest/server` and `./case-end`, and Vitest as an optional peer.
  2. `.dependency-cruiser.cjs`: the exception for `tools/api-integration`, which no longer exists, goes.
  3. The root `test:integration` script runs two packages at once instead of one.
- 2026-12-24, after the first landing: the comment in `.github/workflows/code.yml` that said the suites run one at a time is corrected; nothing else in that file.
- 2026-12-24, left to this issue's judgment after checking: `tools/verification` goes with the root command `pnpm verify`, and so does the CI step that allowed user namespaces. Nothing calls the command, `pnpm infra:verify` runs the same two suites, and the one suite that needed the namespaces runs without them.

## Scope

- **In scope:** the cut of cases that prove nothing of their own; the shared test database; the move to Vitest and TypeScript; the rewrite of cases that sleep, depend on order or prove several things; integration coverage.
- **Out of scope:** `infra/environments/release/` and `infra/verification/dev-environments/`; the infrastructure scripts themselves; coverage floors, limits and allowances.
- **Removed or replaced:** a provisioner in each of eleven units, Testcontainers, `tools/api-integration`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                |
| ------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior of the product changes; only its tests and their tools do                                                               |
| System        | Changed     | [Engineering environment](../../../docs/system/engineering-environment.md): how the kinds of test run, when the last unit has moved |
| Component     | Changed     | `@offscreen/config` CFG-17 to CFG-23; `@offscreen/db` DB-52 to DB-60                                                                |
| Related pages | Changed     | The integration testing standard, `docs/guides/testing.md`, the README of each moved unit                                           |

## Plan

1. Audit and cut, area by area. Built.
2. The shared test database. Built; `@offscreen/db` covers 92% of its lines in unit tests.
3. The shared Vitest configuration, with `billing` as the example. Built.
4. The other server units, the API, the Worker and the database tools. Built.
5. The cases to rewrite and the missing proofs the audit found. Built, except about 70 cases that are only untidy.
6. The third approved change. Built.

## Verification plan

- **Acceptance criteria:** the lines integration reaches before and after a cut are compared, and a loss is explained; the same titles run before and after a move; in each moved unit a planted failure is seen.
- **Checks and verification points:** every suite on the merged tree, `pnpm check:structure` with the reviewed revision, `pnpm check:trace`, `pnpm docs:check`; then the pre-push hook.

## Footprint

Test files, fixtures, test scripts and `vitest.config.ts` of every server unit; `packages/foundation/db/src/test-database/`; `packages/foundation/config/{unit-test,vitest}/`; `scripts/repo-tools/test-kinds.check.mjs`. Production code changes only where a test shows a defect.

## Progress

- **Built:** the cut, the shared test database, the Vitest configuration, every server package, the API, the Worker and the two database tools, then the missing proofs and the rewrites. Integration files fell from 226 with about 79,000 lines to 181 with about 45,400.
- **Proofs added:** rival webhook processors, freezes against a waiting authorization, the runtime login's denied list, rival first sign-ins, two runs of one image job, a grant that expires inside a change, a lost Worker, late workspace writes, the spoiler bound, a publication racing an adoption, the shared rate limit on Redis, and the API's stop and crash. No product defect was found.
- **Two timeouts on GitHub** (run 51625629991): the API's process case and the 8 MiB body took over 10 s. Both were redesigned; the limit stands.
- **Staying on Node's runner:** `@offscreen/config`'s own tests, which test that runner, and the `.mjs` tests of `infra/` and `scripts/`, whose subjects are `.mjs` scripts themselves.
- **Python:** the monitor's 246 cases run with `pnpm test:integration:root`; before, no CI job ran them.
- **Independent review** of the foundation and a sample of the deletions, 2026-12-24, at `5933b2bb1e`: one High finding, the only proof that the runtime role cannot change a built-in release had been deleted. It is back, with the autumn clock change of USG-5, the story race of two different requests, two refusals of the structure gate and the branches of the coverage check. A focused case now fails the run (CFG-23).
- **Checks on the merged tree:** `pnpm test:integration` 47 tasks PASS; `pnpm test:integration:root` PASS, with one case repeated alone after a Docker command timed out; Web and design system integration PASS; browser journeys 35 of 35; `pnpm test:e2e:root` PASS; `infra:verify` source suite PASS.
- **Leads:** kept in the [repository health epic](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/work/open/repository-health/EPIC.md).
