# USG-D02-03 | Story Play spends within its route's allocation and the Worker refuses a supplier its transport does not bill through

**Type:** Feature
**State:** Done
**Blocked:** no
**Parent:** [USG-D02-E1](../EPIC.md)
**Target branch:** `implementation/usage-metering`
**Branch:** `change/usg-d02-03-route-and-supplier`, worktree `../offscreen-rpg-usg-d02-03`, from the epic branch c8d084700
**Selected by:** owner, 2026-12-20 (epic USG-D02-E1, issues 02 to 05)

## Outcome

SP-202, SP-203 and MOD-38 pass their specification tests from USG-D02-01 with their marks removed; every `WRITER_ROUTES` parser and fixture carries `supplier`; a scripted story admits one allocation for its derived route and reserves under it.

## Requirements

- **Kind of change:** requirements change, baselined 2026-12-19.
- **Requirements built to:** [Story Play](../../../../../../../packages/domain/story-play/REQUIREMENTS.md) SP-202, SP-203 and SP-140 (inspection, unchanged); [Models](../../../../../../../packages/ai/models/CONTRACT.md) MOD-38; [Usage](../../../../../../../packages/commerce/usage/REQUIREMENTS.md) USG-9, USG-16 and USG-35 as consumed; the [design](../../PROPOSAL.md).
- **Open questions:** none.

## Scope

Recorded greps at 924ddec02 (excluding `node_modules` and `dist`):

- **G1** `WRITER_ROUTES|writerRoutesSchema` over `apps`, `infra`, `packages`: `apps/api/src/config/env.schema.ts`; `apps/web/e2e/support/{harness.unit.mjs, producer-env.ts, workbench-profile.ts}`; `apps/worker/src/config/env.schema.ts`, `apps/worker/src/roles/story-play.ts`, `apps/worker/test/{agent-tracing-lifecycle.test.mjs, start.test.mjs}`; `infra/development/config.mjs`, `local-admin.e2e.mjs`; Story Play `src/schemas/{index.ts, writer-routes.ts}`.
- **G2** route fields `providerId|billingNamespace` over `apps`, `infra/development`, Models and Story Play: G1's Worker tests, `infra/development/{activate-live.mjs, launcher.test.mjs, provision-cli.test.mjs, scripted-route.json, reconcile-held-openrouter-generation.mjs, local-admin.e2e.mjs}`, Story Play `compose.ts`, `writer-routes.ts`, and Models' own execution modules and tests. Models' `providerId` is the execution host it already owns; the supplier is a transport constant (MOD-38), so those Models files are out of scope.
- **G3** importers of `@offscreen/usage` in Story Play `src`: `attempt/{begin.ts, close.ts, recovery-calls.ts}`, `commands/{admit.ts, run.ts}`, `db/tables/progression.ts`, `inspection/steps.ts`, `model-call/{settle.ts, store.ts, transitions.ts}`, `publication/publish-step.ts`, `reads/story.ts`.

**Owns:** Models `execution/transport.ts` and its tests; Story Play `schemas/writer-routes.ts`, `compose.ts`, `commands/admit.ts`, `model-call/transitions.ts`, `inspection/steps.ts`, the spec harness (`test/spec/attempt-driver.ts`, `harness.ts`) and its integration tests; every G1 file except `local-admin.e2e.mjs` (USG-D02-05); from G2 `activate-live.mjs`, `launcher.test.mjs`, `provision-cli.test.mjs`, `scripted-route.json`.

- **`inspection/steps.ts`** reads each attempt's expense today by joining `usage_operation.settled_microusd`, which 02 removes. It reads it through Usage's `readOperation` (USG-35) instead, one read per attempt, acceptable because inspection is development-only (SP-140); it no longer reads Usage's tables.
- **Other G3 importers** are checked against 02's recorded list of changed public signatures; one whose import changed is changed here, the rest only recompile. `db/tables/progression.ts` keeps its foreign key to `usage_operation.id` (02 T01 keeps the table and its id).
- **Out of scope:** Usage source (02), Admin (04), scripts (05).
- **Removed or replaced:** the route literal `llm/openai/openai/gpt-4o-mini` in the spec harness; the Story Play join on Usage's table.

## Subtasks

| Subtask                        | Outcome                                                                                                                                                                                                                                | Starts                                                              | Stop when                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| T01 Supplier binding           | `Transport.supplier` constants; `supplier` required in `WRITER_ROUTES`; the derivation function; the Worker start-up check; every G1 and owned G2 fixture carries `supplier`                                                           | after the Entitlements retirement is on `main`, in parallel with 02 | a fixture's supplier cannot be decided from its transport                                    |
| T02 Allocation and reservation | Admission declares the derived allocation; reservation uses the same function; `route_mismatch` ends the step unsent as a configuration fault; inspection reads via `readOperation`; the harness gains a differing-Worker-route option | after 02                                                            | Usage's surface lacks something SP-202 or SP-203 needs: the fix goes to Usage, not around it |

T01 and 02 both merge into the epic branch with disjoint paths; whichever lands second rebases.

## Verification plan

- **Acceptance criteria:** SP-202, SP-203, MOD-38 tests pass with marks removed; a route without `supplier` fails to parse in the API and the Worker; the Worker refuses to start on a mismatch; an existing inspection test still shows each attempt's expense.
- **Checks:** Models, Story Play (unit, spec, integration on a disposable PostgreSQL), Worker and infra development tests, `pnpm check:structure`.
- **Not assigned here:** the browser journey (epic acceptance).

## Construction record (2026-12-20)

T01 built as c6b64042d on `change/usg-d02-03-route-and-supplier`; T01 and T02 land inside the combined commit 7f47ccd8e on `change/usg-d02-02-usage-metering-core` (see [02](../usg-d02-02-usage-metering-core/ISSUE.md#construction-record-2026-12-20)). This branch and worktree retire when that commit joins the epic.

- `Transport.supplier` is a constant of the transport kind; `usageRouteOf` and `checkTransportSuppliers` live in Story Play's `schemas/writer-routes.ts`; the Worker refuses to start on a mismatch.
- A `route_mismatch` reservation ends the step `failed` with the existing reason `model_failure`, unsent, and logs a configuration fault (Story Play's only fault channel today). A distinct persisted reason would be a new Story Play contract value and migration; not built, reported to the owner.
- `readAttempt` throws on a missing operation instead of defaulting to `live` (a pre-existing fail-open; the foreign key makes the path unreachable).
- An operator's private live route file without `"supplier": "openrouter"` now fails validation (SP-202).

| Check                                             | Result                                                   |
| ------------------------------------------------- | -------------------------------------------------------- |
| Models unit (MOD-38)                              | 172 PASS                                                 |
| Story Play unit                                   | 44 PASS                                                  |
| Story Play integration, own disposable PostgreSQL | 215 PASS, 2 todo (other issues), 0 fail                  |
| Worker                                            | 57 PASS, 1 todo (WRK-59)                                 |
| API (combined tree)                               | 116 PASS, 0 fail; API-68 an expected failure (not built) |
| Durable (Temporal) suite, browser journey         | NOT RUN (epic acceptance)                                |
