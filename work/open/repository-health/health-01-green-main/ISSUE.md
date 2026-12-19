# HEALTH-01 | `main` is green by definition, and a red change cannot merge

**Type:** Fix
**State:** Done
**Blocked:** no. The format, lint and dependency-rule part is MONO-FIX-INV.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 (whole epic)

## Outcome

- The process rules define **green**: every required CI workflow passes at the exact commit that lands on `main`. A local run is evidence for a branch, not a substitute.
- Code checks and Documentation checks pass on `main`.
- With D1, GitHub refuses a merge to `main` while a required check is red.

## Requirements

- **Kind of change:** requirements change to the process (the Definition of Done and merge rules), plus corrective maintenance of the failing checks.
- **Requirements built to:** the [engineering environment](../../../../docs/system/engineering-environment.md) engineering system; [WORKFLOW Definition of Done](../../../../WORKFLOW.md); [git lifecycle](../../../../.agents/rules/git-lifecycle.md) enforcement points; [verification points](../../../../.agents/rules/verification.md).
- **Open questions:**
  - D1, for the owner.
  - Whether a localized red test may stay open under `verification.md:100` once green is required. **Proposed:** only with a recorded, owner-approved waiver naming the check and its expiry.

## Scope

- **In scope:**
  - The definition of green in WORKFLOW, `git-lifecycle.md` and `verification.md`, replacing "CI is detection only".
  - Adding `test` scripts to `packages/domain/story-play` and `tools/verification`.
  - The unit-test, infrastructure-contract and identity failures in run 50477301672, and the 35 broken links reported by `docs:check`.
  - The required-checks list for D1.
- **Out of scope:** formatting, lint, `lint:deps` and typecheck failures (MONO-FIX-INV); the manifest linter (MONO-06).
- **Investigated source:** CI runs 50477301672 and 50477301677 at `e6c836bb8` ([state](../evidence/ci-and-work-state.md)).
- **Removed or replaced:** the "detection only" wording in `git-lifecycle.md:61`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                                                         |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Product       | Unchanged   | No product behavior changes                                                                                                                                                                                  |
| System        | Changed     | `engineering-environment.md` gains the merge gate statement                                                                                                                                                  |
| Component     | Changed     | Usage gains USG-60, a `./testing` entry, so Story Play's tests seed accounts without the operator entry (the `usage-administration-importers` rule). Other failures were judged against their existing sets. |
| Related pages | Changed     | WORKFLOW, `git-lifecycle.md`, `verification.md`, the Structure gate workflow comment                                                                                                                         |

## Plan

1. Write the definition of green and the gate into the system page and the three rules.
2. Add the two `test` scripts. Run each unit once, and record which Story Play cases fail. Failures are fixed against their statements, never by editing the specification tests.
3. Fix the infrastructure and identity contract failures, each against its unit set.
4. Repair the broken links, pointing each at the page that now owns the fact.
5. After MONO-FIX-INV lands, confirm `main` CI is green, then ask the owner for D1.

## Verification plan

- **Acceptance criteria:**
  - Code checks and Documentation checks succeed on the `main` commit that closes this issue.
  - Negative case: with D1 on, a pull request with a failing check cannot merge.
- **Checks:** `gh run list --branch main`; `pnpm check:structure`.
- **Not assigned here:** e2e and browser suites outside CI (HEALTH-04 reports their trace).

## Footprint

| Lines                                                          | Expected added                           | Expected removed | Actual added | Actual removed |
| -------------------------------------------------------------- | ---------------------------------------- | ---------------- | ------------ | -------------- |
| Source and configuration (incl. the new Usage testing entry)   | unknown until the failures are localized |                  | 63           | 24             |
| Tests                                                          | small                                    |                  | 78           | 51             |
| Quality controls (`code.yml`, `docs.yml`, `eslint.config.mjs`) |                                          |                  | 7            | 28             |
| Documentation and records                                      | ~60                                      | ~40              | 261          | 226            |

Documentation grew past the estimate: 35 link repairs and 8 prune-formatted records.

## Progress

Done. Landed on `main` as `1b17bf743`; branch protection applied.

Built on `change/health-01-green-main`. Review 01 (`bb93c88e2`): ACCEPT WITH FIXES: the tooling trailer, a stale "no branch protection" line, the lock held during CI, the structure workflow comment, a stale script name, the polling wording; all fixed. The issue closes only after D1 is applied with "do not allow bypassing", because the rules now state protection as fact.

- **Green defined:** `engineering-environment.md` (`main` stays green), WORKFLOW Definition of Done, `git-lifecycle.md` (land only a green commit through a `land/` branch; required checks replace "detection only"), `verification.md` (a red required check blocks; the localized-red waiver is removed). The open question is settled without a waiver: an obsolete expectation is reconciled, an unbuilt statement is an expected failure.
- **Workflows:** Code checks and Documentation checks run on every push. With path filters, a required check never reports on a commit outside its paths, and the push would wait forever.
- **Lint and format** (taken from MONO-FIX-INV, because CI cannot be green without them): duplicate imports in three web packages, the stale `settleAttempt` restriction path, an unused import, an unsafe assertion replaced by `@ts-expect-error`, one `interface`, seven unformatted files.
- **Dependency rules:** Story Play's spec harness imported the operator entry `@offscreen/usage/administration`; it now uses the new `@offscreen/usage/testing` (USG-60, test-only by `testing-subpath-test-only`). The durable harness cycle is gone: durable tests import `durable-harness.ts` directly.
- **Test scripts:** Story Play's `test:spec*` renamed to the repository's `test`, `test:integration`, `test:durable` (40 unit tests now in `pnpm test`); `tools/verification` gains `test` (36).
- **Failures fixed:** `bootstrap.test.ts` compared the whole configuration where API-5/API-6 concern only host and port (now titled with its IDs); the Web error-page tests sent real beacons to `localhost:3000` (the test setup now stubs `sendBeacon`).
- **Links:** 35 broken links repointed to the pages that own the facts now; two statements of policy were corrected to the code (API body limit 64 KiB on every route since `35ffdcca0` removed the start-route parser; Stories start polling 2 s doubling to 15 s).

- **CI run on `cb1e52b53`** (Code checks red) found what local runs had hidden:
  - `pnpm dev:play activate-live` validated the route through Story Play's removed `execution` entry. A stale `dist` file kept the test green locally, because `tsc --incremental` never deletes the output of a removed source. It now validates through `@offscreen/story-play/schemas` `writerRoutesSchema`, the schema the Worker applies; its tests prove acceptance and refusal.
  - The prune (`9eace9e55`) left 8 Markdown files unformatted. They are formatted, and `work:prune` now formats what it writes (new WK-8). It recognizes a padded ledger header by its cells.
  - Web and Stories Web tests timed out on the runner (a 395 ms test took over 5 s). The cause was oversubscription: Turbo's default of ten test tasks at once, each spawning a worker per core, on a four-core runner. CI's unit-test step now runs one task per core (`--concurrency=100%`); no test timeout was raised.
- **Observed flake:** `apps/api/test/host-tls.test.mjs` once reported "certificate is not yet valid" under a loaded local run (the certificate starts at the current second). It passed 3/3 on rerun. Not changed; watched in CI.

Local evidence on the branch: format, lint (56/56), typecheck, `lint:deps` (0 violations), `turbo run test` (all workspaces), infrastructure contracts (211 + 53 pass, rest todo), `test:auth` 4/4, remark 0 warnings. `test:db` NOT RUN locally (needs CI's disposable Postgres).

**Required checks for D1:** `code`, `infrastructure`, `database`, `design-system-browser`, `identity` (Code checks), `docs` (Documentation checks), `structure` (Structure gate).

## Verification record

- **Green on the landed commit:** Code checks, Documentation checks and Structure gate all succeeded on `1b17bf743`, first on `land/health-01-green-main` and then on `main`. The reviewed tree `9f5ce55ad` was green before it.
- **D1 applied 2026-12-19:**
  - `main` requires `code`, `infrastructure`, `database`, `design-system-browser`, `identity`, `docs` and `structure`;
  - admins are included (`enforce_admins`);
  - force pushes and deletion are refused.
- **Negative case:** PASS. This closure commit, pushed straight to `main` before its checks ran, was refused: `GH006: Protected branch update failed … 7 of 7 required status checks are expected`.
- **Reviews:**
  - 01 (`bb93c88e2`): ACCEPT WITH FIXES;
  - confirmation (`e7cc047ab`): ACCEPT;
  - control check (`9f5ce55ad`, test concurrency): ACCEPT.
- **NOT RUN locally:** `test:db` (needs CI's disposable Postgres). CI ran it green.

## Closure

- **Specifications reconciled:**
  - `engineering-environment.md` (`main` stays green; the "no branch protection" line is removed);
  - WORKFLOW Definition of Done;
  - `git-lifecycle.md` (the landing step; required checks);
  - `verification.md` (a red required check blocks);
  - Usage USG-60;
  - work WK-8.
- **Removed:**
  - the "detection only" rule and the localized-red-test waiver;
  - the CI path filters;
  - Story Play's private `test:spec*` script names;
  - the stale `provisionDurable` re-export (the cause of the import cycle);
  - the dev live-route dependency on Story Play's removed `execution` entry.
- **Merges:** `1b17bf743` (squash of `change/health-01-green-main`). Worktrees and branches retired, remote branches deleted.
- **Remaining:**
  - CI takes ~9 min, and now gates every landing. That is [HEALTH-06](../health-06-fast-checks/ISSUE.md), which also takes stale build output.
  - The `host-tls` certificate flake is watched.
