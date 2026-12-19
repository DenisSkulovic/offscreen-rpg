# Plan review 01 | USG-D02-E1 Usage metering construction

**Verdict: Changes requested.** USG-D02-01 is Approved with conditions (M04). USG-D02-02 to 05 are not ready until the High findings are corrected; re-review by impact on the corrected Owns, the 02 subtask list and the verification table.

| Item          | Value                                                                             |
| ------------- | --------------------------------------------------------------------------------- |
| Role          | Independent plan reviewer (read-only, rigor level 3)                              |
| Date          | 2026-12-19                                                                        |
| Branch / HEAD | `design/usg-metering` at 9eac680a2 (as assigned; git was not run by the reviewer) |
| Baseline      | PROPOSAL.md approved at 22a039d87; requirements at d22bd1c63                      |
| Plan          | `implementation/EPIC.md`, `usg-d02-01-specification-tests/ISSUE.md`               |

## Limits

- Evidence is from reading files; no git, tests or typecheck were run.
- NOT REVIEWED: a line-by-line comparison of each requirement set with the proposal; Admin source beyond its Usage callers; web admin beyond grep; the file list of `change/ent-retire-daily-steps`.

## Findings

### P01-H01 | High | 03's Owns omits paths that break when `supplier` becomes required

`writerRoutesSchema` is parsed in `apps/api/src/config/env.schema.ts:6,73` and `apps/worker/src/config/env.schema.ts:9,81`; the scripted e2e route is a literal at `apps/web/e2e/support/producer-env.ts:87`; `infra/development/launcher.test.mjs`, `provision-cli.test.mjs`, `scripted-model.mjs`, `activate-live.mjs`, `apps/worker/test/start.test.mjs`, `apps/worker/test/agent-tracing-lifecycle.test.mjs` and Models fixtures such as `packages/ai/models/test/fixtures/provider.ts` carry or forward routes. The proposal's integration table says both env schemas parse `supplier`; the epic dropped that. Consequence: the scripted journey and infra and Worker tests fail to parse. Correction: 03 owns every `WRITER_ROUTES` fixture and parser, found by a grep recorded in its issue.

### P01-H02 | High | USG-D02-02 has no issue record, no subtasks and an unsized load

02 replaces most of Usage's source (2,737 source and 2,957 test lines) and adds a migration, registry change, grants, clock seam, reconciliation helper and the USG-49 measurement. Not splitting by file is right, but a developer cannot take this as one task without inventing the order. Correction: write 02's issue with subtasks split by outcome (schema and migration; meters, allocations and the admission path with reconciliation and the clock seam; limits and windows; reads and `scope_key`; grants, exports and USG-49), serial in one worktree, each with stop conditions. Name that SPR-01's `attemptClearance` and replay-only `reserveAttempt({ expect: 'existing' })` (USG-56, USG-57) are on `main` and must be kept and extended for allocations.

### P01-H03 | High | The Entitlements retirement is still a live dependency whose reach is unstated

`packages/commerce/entitlements/src/features.ts:4,119` calls `countOperations`; `packages/domain/story-play/src/commands/admit.ts:69-85` calls `checkQuota` for `daily_steps`, with further consumers in Story Play, the API and two web packages. The epic says only that the branch "removes USG-51 and edits Usage". If it is not joined when 02 starts, 02 keeps `countOperations` (which reads `opened_day`) or silently absorbs the change; if it edits `admit.ts`, it collides with 03. Correction: record the branch's diff stat in 02's issue, pick wait or absorb, and state that 03 starts only after it lands.

### P01-H04 | High | Verification has no owners below the epic

- Lock order and midnight: the seam's shape is left to the developer ("cannot be set", then a test-only override); a consequential choice left open is a finding. The tech lead decides it in 02's issue, and it exists before admission code is written.
- Reconciliation: which tests call the helper is not stated; it must recompute meters, meter days, windows and `usage_operation_window` after each scenario.
- `scope_key`: a test, but no owner subtask.
- Migration: the provider query runs against "the developer database" with no owner, timing or fallback; a seeded pre-metering fixture is needed for refuse-on-open, refuse-on-multi-route, refuse-on-unmapped and meters-equal-old-totals.
- Journey: no owner, point or stack precondition.
- `pnpm check:structure` named only for 01.

Correction: a verification-owner table (statement or condition, owner, point) covering the matrix rows, the C2 conditions, `scope_key`, the migration, USG-49 and the journey.

### P01-M01 | Medium | Story Play renewal is already on `main`

The renewed layout is in source and SPR-01 records the merge e6c836bb8; the epic still makes 03 wait for SPR-E1. Correction: confirm and mark it satisfied; re-derive 03's files from today's layout.

### P01-M02 | Medium | Owns entries name the wrong files

- `attempt/context.ts:38` reads only `mode` from `usage_operation`; it needs no change.
- The `reserveAttempt` caller is `model-call/transitions.ts:28` (it spreads `input.route`); list it, and `model-call/settle.ts`, `store.ts`, `publication/publish-step.ts`, `attempt/close.ts`, `attempt/recovery-calls.ts`, `attempt/begin.ts`, `inspection/steps.ts`, or state that each only recompiles.
- Check Models `execute-generation.ts:110` (`StepOperationPorts.reserveAttempt(attempt: AttemptRef)`) carries the route.
- `infra/development/local-admin.e2e.mjs:704-872` inserts raw `usage_operation` and `usage_attempt` rows with columns the schema no longer has; assign it or record its disposition.
- `tools/db-migrations/package.json`: check whether the registry change needs a dependency edit.
- Admin's `src/db/permissions.ts` check (04) depends on 02's grants and schema: name the order.

### P01-M03 | Medium | 03, 04 and 05 are disjoint only after the fixes

They can run in parallel once 03's list is corrected and 05 treats `config.mjs` as read-only. Suggestion: 03's supplier binding (Models constant, derive function, Worker check) does not need the new Usage surface and can start before 02; only admission and reservation need it.

### P01-M04 | Medium | Conditions on merging 01's expected failures to `main`

Each expected-failure mark names the issue that removes it; the coordinator checks each test fails for its statement's reason. State why USG-10 and USG-46 have no new test (statement unchanged in substance or covered elsewhere), and report the database suites as NOT RUN when no disposable PostgreSQL ran them.

### P01-L01 | Low

- Update the epic's Standing when this review is recorded.
- Check that Drizzle and the migration generator can express the generated `scope_key`; hand-write the SQL if not, and record it.
- The migration subtask changes `schema-baseline.json` and `schema-registry-identity.test.ts` with it.
- A developer database holding pre-renewal operations stops the migration; the answer is to reset the development stack, as SPR-E1 states.

## Review conditions carried forward

To be owned in 02: lock-order and midnight cases; reconciliation including `usage_operation_window`; USG-49 measured and recorded; R03-M01 mapping frozen in the migration SQL; R03-M02 Models constants with a matrix row; R03-L01 cases for item-without-source, reactivation versions and replay, and 250-scope paging with null-bearing keys.
