# USG-D02-E1 | Usage metering construction

**State:** Done
Closed 2026-12-20: accepted by the owner and merged to `main`. Its migration, built and reviewed as `0025`, landed as `0028_usage_metering` after Billing's `0025` and Text persistence's `0026` and `0027`: the SQL is unchanged, and the snapshot, journal and schema baseline were regenerated on `main`. Remaining items live in maintained homes: Usage tidying and the light operation read in the [Usage README](../../../../../../packages/commerce/usage/README.md#known-gaps), the shutdown drain and the receipt mapping in the [Admin README](../../../../../../packages/domain/admin/README.md#known-gaps), the route-mismatch reason and the route-file message in the [Story Play README](../../../../../../packages/domain/story-play/README.md#known-gaps).

Builds the [baselined USG-D02 increment](../PROPOSAL.md): the `(not built)` statements of [Usage](../../../../../../packages/commerce/usage/REQUIREMENTS.md), [Story Play](../../../../../../packages/domain/story-play/REQUIREMENTS.md) SP-202 and SP-203, [Models](../../../../../../packages/ai/models/CONTRACT.md) MOD-38, [web admin](../../../../../../packages/web/admin/REQUIREMENTS.md) ADW-6 and the [Admin](../../../../../../packages/domain/admin/REQUIREMENTS.md) usage read and credential check, judged by their specification tests.

**Standing:** planned 2026-12-19; [plan review 01](../reviews/plan-review-01.md) approved USG-D02-01 with conditions and requested changes for 02 to 05; [re-review 02](../reviews/plan-review-02.md) approved the revision with four conditions, all applied (P02-H01 inspection read, P02-M01 recorded greps in 03, P02-M02 admission time beyond admission, P02-M03 changed signatures recorded by 02). Selected by the owner on 2026-12-20 (issues 02 to 05), with the instruction that no existing database is reset. USG-D02-01 is Done and lands on `main` with the baseline.

**Branch:** integration branch `implementation/usage-metering`, cut 2026-12-20 from `main` 95c26786b (the landed baseline, specification tests and this plan) and synchronized with `main` e69993282 the same day; worktree `../offscreen-rpg-usg-metering-int`. 02 to 05 merge into it with `--no-ff`; the integrator joins it to `main` at final acceptance. USG-D02-01 landed on `main` as 95c26786b.

**Done:** every `(not built)` mark of the increment is removed and its test passes at its level; every row of the [verification table](#verification-owners) passes or is NOT RUN with the reason and the owner's decision; `usage_total` and the old totals code are gone.

## Dependencies

- **Story Play renewal (SPR-E1): satisfied.** Merged to `main` in e6c836bb8, an ancestor of this baseline. 03's files below are derived from the renewed layout.
- **Entitlements retirement (`change/ent-retire-daily-steps`): satisfied.** Independently reviewed ([built-result review 01](../../../../../open/entitlements/reviews/built-result-review-01.md)) and merged to `main` in e69993282 with migration `0024_entitlements_retire_daily_steps`; merged into this branch on 2026-12-20 (c8d084700). It removed `countOperations` (USG-51). 02's migration takes the next number, `0025`, on this branch; Text Persistence (TP-E1) also generates its own `0025` on its branch, and whichever epic reaches `main` second regenerates its migration, snapshot, journal, schema baseline and registry identity test on top of `main` (agreed with the TP-E1 coordinator, 2026-12-20). Neither edits the other's generated files.

## Issues

| Issue                                                 | Outcome                                                                                                                             | Owns                                                                                                                                                                                                                                                                                                                  | Depends on                                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [USG-D02-01](usg-d02-01-specification-tests/ISSUE.md) | Every new or changed statement has a specification test that fails today for its statement's reason                                 | test files of Usage, Story Play, Models, web admin                                                                                                                                                                                                                                                                    | the baseline                                                                                     |
| [USG-D02-02](usg-d02-02-usage-metering-core/ISSUE.md) | Usage meters, limits, windows, allocations, reads and the migration are built; Usage's marks are removed                            | `packages/commerce/usage`; the metering migration, snapshot and journal in `packages/foundation/db`; `tools/db-migrations` registry, `schema-baseline.json`, `schema-registry-identity.test.ts`; `infra/development/admin-allowance-grants.sql`                                                                       | 01; Entitlements retirement on `main`                                                            |
| [USG-D02-03](usg-d02-03-route-and-supplier/ISSUE.md)  | Story Play declares and reserves the derived route; the Worker refuses a supplier mismatch; Models transports report their supplier | the files its issue lists from three recorded greps, including Story Play `inspection/steps.ts`, which moves from joining Usage's table to `readOperation`                                                                                                                                                            | T01 (supplier binding): 01 and the Entitlements retirement. T02 (allocation and reservation): 02 |
| [USG-D02-04](usg-d02-04-admin-usage-read/ISSUE.md)    | Admin reads any number of limits and paged spending; web admin renders them; Admin's start-up check covers the new tables           | `packages/domain/admin` (`accounts.ts`, `allowance.ts`, `schemas.ts`, `src/db/permissions.ts` and tests), `packages/web/admin`, `apps/web` control page                                                                                                                                                               | 02 (schema and grants land first; the permissions check tests against them)                      |
| [USG-D02-05](usg-d02-05-operator-scripts/ISSUE.md)    | Provisioning, recovery and admin end-to-end scripts use the new limit shape, allocations and the execution host                     | `infra/development/usage-operator.mjs` and its test, `reconcile-held-openrouter-generation.mjs`, `local-admin.e2e.mjs` (its Usage seeding already uses columns the schema no longer has, `task_namespace` and `lane_id`; 05 rewrites that seeding through Usage's public functions). `config.mjs` is read-only for 05 | 02                                                                                               |

03 T02, 04 and 05 run in parallel after 02; their paths are disjoint. 03 T01 may start as soon as the Entitlements retirement is on `main`, in parallel with 02.

## Construction decisions (tech lead)

- **Admission time and the clock seam.** Each public admission function reads `clock_timestamp()` once after the lock is held and passes it as `at` to Usage's internal admission step, which takes `at` as an ordinary parameter and reads no clock itself. Calendar-boundary and elapsed-window integration tests call that internal step from `src` with a chosen `at`, as Usage's tests already import from `src`. The lock-order case uses real time: one transaction holds the finance lock, a second opening waits, and the test asserts the second's admission time is not before the first's commit. No exported clock, no session setting, no global override: a database-side time setting would let any session shift windows.
- **Reconciliation.** One test helper recomputes every meter, meter day, elapsed window and `usage_operation_window` row from operations, allocations, attempts and recorded windows, and asserts equality. Every 02 integration file calls it after each scenario.
- **`scope_key`.** A stored generated column joining source, supplier and item with U+001F, an absent part as the empty string; CHECKs refuse U+001F in any part. If the migration generator cannot express the generated column, the migration SQL is hand-written and the issue records it.
- **Migration provider mapping.** Frozen in the migration SQL (live `openai` → `openrouter`, scripted `e2e-provider` → `scripted`); any other value stops the migration and lists the attempts. The coordinator runs one read-only `select mode, provider, count(*) from usage_attempt group by 1, 2` against their own local Compose database before 02 T01 and records it in 02's issue. If no local database exists, the mapping stays as frozen: the migration's stop on any unmapped value is the guard. No existing database is reset (owner, 2026-12-20): if an existing database fails a precondition (an open operation, a multi-route operation, an unmapped provider), the migration stops, and the coordinator reports the affected records and the recovery options to the owner. Only disposable synthetic test databases are recreated.

## Verification owners

| Statement or condition                                                                                                          | Owner                                     | Point                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------- |
| Every USG `(not built)` statement and matrix row of PROPOSAL.md                                                                 | 02, per subtask                           | Usage integration on a disposable PostgreSQL, 02 branch                     |
| Lock order and midnight (Vilnius day, week, month boundaries)                                                                   | 02 T02                                    | Usage integration                                                           |
| Reconciliation over every projection including `usage_operation_window`                                                         | 02 T02, used by every 02 integration file | Usage integration                                                           |
| R03-L01: item without source, reactivation versions and replay, 250-scope paging with null-bearing keys                         | 02 T03, T04                               | Usage integration                                                           |
| `scope_key` collision refusal (owner condition)                                                                                 | 01 writes it; 02 T01 makes it pass        | Usage integration                                                           |
| Migration: refuse on an open operation, on a multi-route operation, on an unmapped provider; meters equal the old `usage_total` | 02 T01, on a seeded pre-metering fixture  | db-migrations and Usage integration                                         |
| USG-56, USG-57 kept for allocations                                                                                             | 02 T02                                    | Usage integration (existing tests extended)                                 |
| USG-49 measured: 1 M operations, 64 limits, 8 allocations; plans and p95 recorded                                               | 02 T05                                    | disposable PostgreSQL; evidence in 02's issue                               |
| SP-202, SP-203, MOD-38; R03-M02 Models constants                                                                                | 03                                        | Story Play unit and integration, Models unit, Worker start test             |
| ADW-6, Admin usage read and permissions check                                                                                   | 04                                        | Admin and web admin tests                                                   |
| Scripts and admin e2e                                                                                                           | 05                                        | their tests; `test:admin:e2e` on the local stack or NOT RUN with reason     |
| Journey: a scripted `pnpm dev:play` story admits, settles and shows scoped limits and paged spending in Admin (provider-free)   | coordinator, at epic acceptance           | local Compose stack; NOT RUN only with its reason, for the owner's decision |
| `pnpm check:structure`                                                                                                          | each issue                                | before its handoff                                                          |

Each expected-failure mark names the issue that removes it; an unexpected pass is a failure to investigate, not a success.

- **`readPlatformLimits` (construction, 2026-12-20).** Provisioning needs the platform's limits before any account exists; without a platform read, `usage-operator.mjs` read them through an arbitrary account. Usage provides the read (USG-36, USG-53) rather than the consumer working around the provider; specification test in `spec-limits`. Built-result review 01 M01.
- **One commit for 02 to 05.** The commit hook builds every unit `tools/db-migrations` imports, so Usage's interface change could not be committed without its consumers; the issues were built in parallel worktrees and land as 7f47ccd8e (review 01 L07).
- **Provider query not run.** The owner authorized no inspection of an existing database; the mapping stays frozen and the migration's stop is the guard.

## Coexistence

None beyond the epic branch. 02 replaces `usage_total` and `totals.ts` in the same change; consumers compile against the new surface in 03 to 05 on the epic branch, which is not joined to `main` until all pass.

## Acceptance and remaining obligations

Recorded here as each issue joins. Nothing is accepted by the owner yet.

[Built-result review 01](../reviews/built-result-review-01.md): Approved with conditions (no Critical or High).

Acceptance evidence (2026-12-20, epic head 4304d15e7 plus 9c4549fe7, fresh worktree, disposable services, no provider call):

| Check                                                                                                                            | Result                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| USG-49 on 6f9be10d9                                                                                                              | met: largest phase p95 42.9 ms at 20.01 changes per second, reconciliation PASS |
| Scripted story journey, `apps/web` `test:e2e first-story` (Playwright, disposable PostgreSQL, Redis, Temporal 1.10.1, SeaweedFS) | 13 PASS, 2 skipped (existing `fixme`)                                           |
| `test:admin:e2e` on its own fresh Compose project                                                                                | 18 PASS, 1 FAIL (below)                                                         |
| Story Play integration after the main merge                                                                                      | 215 PASS, 0 fail, 2 todo                                                        |
| Pre-push on 4304d15e7                                                                                                            | 92/92 tasks                                                                     |

The first `test:admin:e2e` run (14 of 19) found two defects and stale test expectations, fixed in 9c4549fe7:

- **Admin refused the API's problem body.** `adminProblemSchema` is strict and had no `requestId`, which every API error body carries (API-42, since c5de21470), so every definite refusal showed "Not confirmed" (ADW-20). Pre-existing on `main`; web admin's tests now use the real body.
- **The rewritten e2e expected the old figures.** An open operation holds its whole cap (USG-10, USG-33) and one route meters five scopes (USG-65); the test expected the attempt reservation alone and one scope. `provision-live` has no digest prompt since ca1c9b7b8; the test waited for one.

**Open, pre-existing, not this epic's code:** "shutdown waits for the change in flight, then closes the Admin pool" fails. Traced: after SIGTERM `beforeApplicationShutdown` runs and `onApplicationShutdown` never starts within 15 s, so Nest is held in the HTTP server's close (Express on a Node HTTPS server with a 65 s keep-alive, `apps/api/src/app.ts:29`) by a connection still open; the Admin pool's connections sit idle, and a shutdown with no change in flight (the suite's last case) completes. On `main` the case could not reach this point: `drizzleOf` refused the transaction (fixed in USG-D02-04), so the write never blocked. It belongs to the API's drain (API-65): a maintenance change owned by `apps/api`, not commissioned here.

Follow-ups after acceptance, each its own maintenance change:

- Story Play inspection reads a whole operation per attempt for one figure; Usage offers a light read (review M03).
- Usage tidying when next touched: one route-key helper, `clockTime` beside admission, unexported file-local types (review M04).
- Admin's `retired` receipt case: `setLimit` returns `'set' | 'existing'` only (L01).
- `scope_key` with `COLLATE "C"`, and one owner of its encoding (L03); `calendar.ts` missing column and `limits.ts` null checks (L05); the route file error names a missing `supplier` (L06).

Owner decision reported, not built: a persisted `configuration_fault` reason for `route_mismatch` instead of `model_failure` plus a log line (review L02; a Story Play contract value and migration).
