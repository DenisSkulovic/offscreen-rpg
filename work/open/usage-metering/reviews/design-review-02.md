# Design review 02 | USG-D02 Usage metering (re-review by impact)

**Verdict: Approved with conditions.**

| Item            | Value                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Role            | Independent design reviewer (read-only)                                                        |
| Date            | 2026-12-19                                                                                     |
| Repository      | /home/dskul/projects/offscreen-rpg                                                             |
| Baseline        | main a8bd45047                                                                                 |
| Branch          | design/usg-metering                                                                            |
| Candidate       | fa5e386c8                                                                                      |
| Previous review | design-review-01 of 65e6dfe04 (Changes requested)                                              |
| Proposal        | work/open/usage-metering/PROPOSAL.md (read in /home/dskul/projects/offscreen-rpg-usg-metering) |
| Scope           | Impact of the correction pass: R01-H01, R01-H02, M01, M02, M03, L01, and regressions from them |

I read the proposal text as it stood at fa5e386c8. I did not run `git diff 65e6dfe04 fa5e386c8`, so I cannot confirm the file I read is byte-identical to that SHA. The integrator must check this when committing. Runtime behavior is not exercised. The unchanged parts of the first review's analysis are not reopened.

Integrator check (2026-12-19): the worktree HEAD was `fa5e386c8` with no uncommitted changes when this verdict was delivered, so the reviewed file is the candidate's.

## Disposition of review 01 findings

| ID              | Disposition                   | Reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| USG-D02-R01-H01 | **Closed**                    | Step 0 reads `at = clock_timestamp()` once, after the lock is held. Opening time, calendar periods, current-window tests and window starts all use `at`, never `now()`. Attribution is stored in the append-only `usage_operation_window` (PK `(operation_id, limit_id)`, FK `(limit_id, starts_at)` to the window). Settlement follows the stored row, so the clock-comparison defect is gone. The matrix has the lock-order case (B begins first, waits, A opens the window, B joins it) and the Vilnius-midnight case. The Alternatives table records why the earlier rule was rejected. The old failure cannot recur: an admission that takes the lock later gets a later `at` and sees the earlier window. |
| USG-D02-R01-H02 | **Closed, with condition C1** | Story Play's route configuration now owns a required `supplier`. One function derives `(llm, supplier, modelId)` and the host, and both the API (admission) and the Worker (reservation) use it. The scripted triple is `('llm','e2e','e2e/scripted')`. Effect uniqueness is argued per supplier namespace. The matrix has the Story Play case and a parse failure when `supplier` is missing. The integration table covers both env schemas, `config.mjs` and `scripted-route.json`.                                                                                                                                                                                                                           |
| USG-D02-R01-M01 | Closed                        | The USG-9 text scopes the allocation-sum invariant to operations opened under metering. Legacy attempt-less closed operations have none. Residual: see L01 below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| USG-D02-R01-M02 | Closed                        | The Owned data and grants statement is added. Admin's `src/db/permissions.ts` protected-table list and trigger check are extended. The migration revokes delete on the new tables and update on `usage_operation_window`. The matrix has the startup permission-check failure case.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| USG-D02-R01-M03 | Closed                        | The product text now states that a recurring period starts at an admitted step even when it fails and costs nothing (line 51).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| USG-D02-R01-L01 | Closed                        | The integration table lists the `tools/db-migrations` registry and fixtures, Story Play `attempt/context.ts`, and the spec harness and usage-evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## New findings from the corrections

### USG-D02-R02-M01 | Medium | The claim that `supplier` "replaces" `billingNamespace` in `scripted-route.json`, with "Models: none", is unverified and probably wrong

- `billingNamespace` is a required field of Models' live-receipt binding and correlation (`packages/ai/models/src/execution/live-receipt.ts:14,98,213`).
- It also appears in `infra/development` config and tests, and in `apps/worker/test/agent-tracing-lifecycle.test.mjs`.
- `writerRoutesSchema` strips unknown keys, so `WRITER_ROUTES` itself never carries `billingNamespace`. Whether `scripted-route.json` is also parsed by the Models or Worker transport configuration was not established.
- If it is, removing the field breaks Models, so "Models: none" is not true. `supplier` is a different concept (who bills us) and does not replace `billingNamespace`.
- Correction at baseline: state that `supplier` is added alongside `billingNamespace`, or name exactly which consumer reads each. This blocks nothing at design level and is resolved by the Requirements baseline step. If a Models change is needed, it goes into the Models requirement set.

### USG-D02-R02-L01 | Low | Residual wording on the allocation-sum invariant

Line 128 still says `cap_microusd` equals the sum of allocations "checked at opening and by reconciliation", without the legacy-operation scoping that the USG-9 text now has. Align it.

### USG-D02-R02-L02 | Low | Test control of the admission time

`clock_timestamp()` cannot be set by tests. The midnight and lock-order cases need an injectable admission time or a time-controlled test database session. Note this in the construction plan. It is not a design defect.

### USG-D02-R02-L03 | Low | Migration mapping assumption for scripted rows

Step 3 maps all scripted attempts to supplier `e2e`. This holds only for local developer data created by the dev scripted route. The briefing already records the live assumption. Record this one too.

## Regression check

- Settlement now updates windows only through the recorded rows whose limit scope is a prefix of the allocation route. This is correct for multi-allocation operations: a window for a limit scoped to one route is not moved by another allocation's settlement.
- Retired limits' windows keep receiving settlements of already-attributed operations. This is consistent and needs no reconciliation exception.
- The one-keyed-update settlement path is bounded (≤ 32 rows per operation).
- Legacy closed operations that later receive a held-attempt resolution have no recorded windows and no windows exist at migration, so nothing is misattributed.
- The `deadline` and expiry checks keep using `now()`. That is not financial attribution, so there is no regression.

## Conditions

**C1: baseline text.** Resolve R02-M01 (and apply L01) when the requirement sets are written. The owner of `billingNamespace` must be named, and "Models: none" re-checked against `live-receipt.ts`.

**C2: construction acceptance.** Evidence from the existing plan, supplied by the USG-D02-02 developer:

- the lock-order and midnight cases pass;
- the reconciliation helper includes `usage_operation_window`;
- the USG-49 measurement is recorded.

No Critical or High finding remains in scope. Neither condition changes a permission, contract or transaction decision, and neither needs the owner. R02-M01 is a text correction in the component requirement sets, not a design-level uncertainty.

## Deferred advice

- Revisit the 32-limit and 8-allocation bounds after the USG-49 measurement.
- Week and month day-bucket sums (up to 31 rows) are acceptable. Re-evaluate if measured admission p95 is near budget.

## Next

The baseline approval is the owner's. A further design review is not needed unless the attribution mechanism or the supplier ownership changes materially.
