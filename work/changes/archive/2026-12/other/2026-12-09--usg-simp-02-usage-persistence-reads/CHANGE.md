# USG-SIMP-02 | Story Play reads Usage facts through Usage

**State:** Done at source scope (2026-12-09). Candidate `47ee8e3de`; independent built-result review ACCEPTED, no Critical or High, no corrective iteration ([review](REVIEW.md)); squash-joined to `main` at `e1753344e` ([archive ledger](../../README.md)).
**Kind:** implementation (removal of cross-package persistence reads, plus a test-fixture repair), compact direct route.
**Approval and owner:** ChatGPT commission of 2026-12-09 ("USG-SIMP-02 | Encapsulate Usage persistence reads", T01–T03), after USG-SIMP-01. Requirements: the owner-accepted [Usage requirement set](../../../../../../packages/commerce/usage/REQUIREMENTS.md) and Story Play requirements, unchanged.
**Integration:** `main`, standalone squash, from `f9758239e`, merged with `main` `cb095cf35` (ADM-02 and MONO-CTL-01 drift; one README conflict kept both texts). Branch `change/usg-simp-02-usage-persistence-reads`; worktree retired after the join.

## Outcome

Story Play no longer queries Usage tables in production. It reads the two facts it needs through the restricted `@offscreen/usage/composition` entrypoint. The five inherited `usage-binding` unit failures pass. Execution, financial, authorization, transaction and historical-compatibility behavior is unchanged.

**Usage (T01)**

- `readOperationIdentity(db | tx, operationId)` in `src/db/queries.ts`. One explicit-column read of the operation and its lane on the caller's executor: transport, route id and version, price digest, actor, account, purpose, expiry, the invocation id and whether the operation was admitted under a retired mission permission. Undefined for a missing operation. The invocation id is undefined when the stored binding does not parse, so callers that need it refuse; route and actor reads do not depend on it. No row, raw binding JSON, policy snapshot or other financial state leaves Usage. It is metadata, not clearance, authorization or permission to dispatch.
- `findUsageLane(tx, route)` moved unchanged from Story Play into `src/composition/admission.ts`: the same issuer and billing-namespace lookup and found or `lane_missing` result. Discovery only; admission re-checks eligibility.
- `operationBindingSchema` in `src/schemas.ts` states the persisted operation-binding contract (`{ executionInvocationId: uuid }`). It replaces the identical inline copies in `admissionOf` and settlement's `invocationOf`, and validates the new read. Two inline copies remain in `operations.ts`, in `releaseReservedAttempt` and `closeIn` (review L01).
- Exported only from `@offscreen/usage/composition`, with the `OperationIdentity`, `LaneResult` and `LaneTransport` types (the last is needed for Story Play's declaration emit). Importer restrictions unchanged.

**Story Play (T02): the six read sites**

| Site                               | Before                                                                 | After                                                                                                                                                                                                                             |
| ---------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commands/story-execution-mode.ts` | Local `readOperationIdentity` over `usage_operation` and `usage_lane`  | Deleted. `writing/attempts/bind.ts` and `writing/attempts/execution-state.ts` import Usage's. `readStoryExecutionMode` and `routeIdentityMatchesPolicy` stay. The `as ExecutionMode` cast is gone                                 |
| `commands/continue-opening.ts`     | Join of `story_play_attempt` with `usage_operation.live_permission_id` | Reads the initialization's `usage_operation_id` from Story Play, then `readOperationIdentity` on the same transaction. A missing attempt, missing operation or mission-admitted operation still blocks with `funding_unavailable` |
| `publication/publish-attempt.ts`   | `usage_operation.actor_id`                                             | `readOperationIdentity(...).actorId`; executor check, participant verification and clearance transaction unchanged                                                                                                                |
| `writing/attempts/close.ts`        | Actor, account, purpose and raw binding with an `as` cast              | Typed identity. A missing operation or missing invocation id throws, so the close rolls back                                                                                                                                      |
| `writing/steps/reserve.ts`         | Raw binding and expiry with an `as` cast                               | Typed invocation id and expiry. A missing operation or invocation id refuses `operation_missing`; the minimum deadline, quote, binding, run and lock order are unchanged                                                          |
| `writing/usage.ts`                 | Local `findUsageLane` and `LaneResult`                                 | Deleted; `commands/funding.ts` imports Usage's                                                                                                                                                                                    |

No Story Play production file imports `@offscreen/usage/db`. The remaining importers are `tools/db-migrations` (schema registry and its identity test).

**Fixtures (T03):** the `usage-binding` fake answers `selectDistinctOn` with its `select` chain; the ordinary world has no story-policy rows. The real `discoverMonetaryPolicy` and authority checks still run. The test imports `findUsageLane` from Usage. No other fake needed changes: they answer by table name.

**Removed:** Story Play's `readOperationIdentity`, `findUsageLane` and `LaneResult`; six `@offscreen/usage/db` imports; three `executionBinding as { executionInvocationId: string }` / `as ExecutionMode` assertions; two of the four inline binding schemas in Usage.

**Footprint** (TypeScript lines; against `f9758239e`): production Usage `src` 8,238 → 8,331 (+101 / −8), Story Play `src` 24,377 → 24,309 (+32 / −100), net +25. Tests Usage 14,684 → 14,743, Story Play 36,792 → 36,816 (+98 / −15 in total). The growth is the typed Usage read and its documentation, which replaces Story Play's knowledge of Usage's columns and binding JSON.

**Structure:** no new violation. Close and reserve gain one complexity point each, for the fail-closed invocation-id check the old casts skipped. Opening admission gains two, for reading the attempt before Usage.

## Proof

All rows below were run on the tree merged with `cb095cf35`; the later `main` drift (ENT-REQ-01: Entitlements requirement docs and change indexes) touches no code, so they were not rerun. These are focused runs, not complete Story Play or application qualification. Native runs used an owned, loopback PostgreSQL 18.7 container started for this Change, with synthetic fixtures only.

| Check                                                | Result                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck of Usage and everything that depends on it | PASS 32/32                                                                                                                                                                                                                                                                                                        |
| Usage unit                                           | PASS 96/96 (ADM-02 added one)                                                                                                                                                                                                                                                                                     |
| Story Play unit                                      | PASS 412/412, including the five formerly failing `usage-binding` cases (main's own drift removed one `prepared` test, 413 → 412)                                                                                                                                                                                 |
| Usage native, whole suite                            | PASS 132/132, including the USG-SIMP-01 digest, authority, clearance and incident witnesses, ADM-02's cases and the new witness below                                                                                                                                                                             |
| New Usage witness (`historical-mission`)             | PASS: the identity read returns the stored metadata and invocation id; a missing operation is undefined; a mission-bound operation is flagged; a malformed stored binding gives no invocation id but keeps the actor; the lane lookup finds the fixture lane and refuses an unknown namespace with `lane_missing` |
| Story Play native, focused                           | PASS 103/103: `admission`, `attempt-control`, `command-admission`, `step-custody`, `publication`, `story-execution-mode`, `live-sponsorship-only-launch` (live identities), `inspection-expense`                                                                                                                  |
| New Story Play witness (`command-admission`)         | PASS: an initialization funded under a retired mission permission does not advance; it blocks with `funding_unavailable` and writes nothing. With the mission check disabled, it fails                                                                                                                            |
| `check:structure`                                    | PASS                                                                                                                                                                                                                                                                                                              |
| `lint:deps`                                          | PASS: 40 inherited warnings, none in changed files                                                                                                                                                                                                                                                                |
| Other Story Play native suites, Admin and API suites | NOT RUN                                                                                                                                                                                                                                                                                                           |

## Collisions

- Unjoined lint branches `dev-07f-batch-2-control-flow` (`close.ts`, `reserve.ts`, `writing/usage.ts`), `dev-07f-batch-3-explicit-flow` (`writing/usage.ts`) and `DEV-07E-04-green-scoped-production-lint` (`continue-opening.ts`) make small edits near the replaced lines. None removed a consumer. Whoever joins them reconciles against this Change and must not restore the Story Play Usage-table reads or the USG-SIMP-01 removals.
- The Story Play generation-step redesign (SPG-D01) is a design candidate with no source on main; RH08-05 and `eng-quality-continuation` do not touch these files.

## Held

- **L01** (review): two inline copies of the operation-binding schema remain in `operations.ts` (`releaseReservedAttempt`, `closeIn`); minor duplication, no work in this Change.
- **L02** (review): the transport assertion is confined to Usage's query owner and backed by the lane `transport` CHECK; no correction.
- **M01** (review), and USG-SIMP-01 M02: Story Play unit fakes still answer other Usage SQL by its text; only the fixtures this Change needed were touched.
- The 1,000-row `listAttempts` bound (USG-SIMP-01 M01) is unchanged.
- **Collision obligation.** The lint branches above and the Story Play generation-step design (SPG-D01) must use `readOperationIdentity` and `findUsageLane` from `@offscreen/usage/composition`, and must not restore direct Usage-table access in Story Play.
