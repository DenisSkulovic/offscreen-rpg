# Funded model execution | design proposal

**State:** Baselined

**Standing:** Approved by the owner on 2026-12-20 at `00bf52b76`, with the epic plan, MEX-01 now, and MEX-02 to MEX-04 as prerequisites land ([epic](implementation/EPIC.md)). [Review 01](reviews/design-review-01.md) of revision 1 (2c13c3b50) was APPROVED WITH CONDITIONS; revision 2 closes them in place (dispositions in the review record).

**Revision:** E1, revision 2. Work ids: `MEX-D01` (this design), `MEX-E1` (its epic), `MEX-01`..`MEX-04` (issues). Statement prefix `MEX`.

**Baseline read:** `origin/main` e69993282 (the local primary checkout is one commit behind). Overlapping work read at: Text Persistence `change/tp-05-cutover-migration` 2bdb4a218 (store surface confirmed by its lead at 474af70c3, unchanged by TP-03 review), Usage metering `change/usg-d02-02-usage-metering-core` 7f47ccd8e (signatures confirmed by its lead).

**Kind of change:** a requirements change at component level, plus a persisted-contract change. No product behavior changes. Contract boundaries move: the guarded model call, its durable record and its recovery move from Story Play into a new package. The change also fixes two defects against unchanged system requirements, findings A and C below; finding B is already fixed on the Usage metering branch and is only verified here.

## Problem

Story Play owns the whole per-call financial transaction sequence. That sequence is record → serialize → reserve → authorize → send → evidence → settle → replay/recover. Story Play also owns its table `story_model_call` and its recovery. None of it is about stories except four things:

- the lock it takes (`lockStoryRoot`);
- the text scope (`storyId`);
- the logical identity (`attemptId`, `ordinal`);
- one SP-69 side effect (`recordNotInvoked`).

So nothing outside a story can make a funded call, although the guarantees involved are system requirements, not story requirements: [financial integrity: dispatch and settlement](../../../docs/system/financial-integrity.md#required-behavior) and [data integrity](../../../docs/system/data-integrity.md#invariants). Source: `packages/domain/story-play/src/model-call/` (637 lines), `attempt/model-step.ts` (130), the model-call half of `attempt/recovery-calls.ts` (~70), and `quoteOf`/`providerRouting` in `compose.ts` (~45).

## Requirements that bind the design

- **System:** dispatch is authorized individually and at most once. The committed authorization is the revocation cutoff. Unknown is never zero. A known charge is recorded once, matched by the supplier's identity. A result is delivered only after the operation is clear. Liabilities survive erasure. Every external effect has a stable identity recorded before it happens.
- **Story Play (moved to MEX, restated generically):** SP-58, SP-59, SP-65, SP-66, SP-67, SP-68, SP-115, SP-172, SP-173, SP-201.
- **Story Play (kept, consuming MEX):** SP-60, SP-64, SP-69, SP-112, SP-131, SP-174, SP-175 and SP-176 (lock order: finance first, then story root).
- **Usage:**
  - USG-14/15: binding.
  - USG-16..21: reserve, authorize and release.
  - USG-24: an `unknown` report may carry the effect id.
  - USG-26/27: identity uniqueness and idempotent settlement.
  - USG-34: clearance.
- **Models:** MOD-36 (`possiblySent`, evidence independent of output validity) and MOD-37; `onEffectId` is never awaited.
- **Text Versioning (TP-E1 baseline):** the caller holds its scope lock; a composite `(scope_id, id)` key; erased content is never readable.

## The target in one page

**New package `@offscreen/model-execution`** at `packages/ai/model-execution`.

- **Depends on:** `@offscreen/models/execution`, `@offscreen/usage/composition` and `/db`, `@offscreen/text-versioning/store` and `/db`, `@offscreen/db`, and `@offscreen/agents/turn` (types and the step port only).
- **Must not import** Stories, Story Play or any domain package. Agents stays pure: it never imports this package.

**It owns:**

- the `model_call` table: durable logical call identity, deadline, input/result text references, reservation key, physical Usage attempt, state and evidence;
- `runModelCall`: the per-call transaction sequence, unchanged in substance;
- recovery of open calls from Usage's records;
- the delivery check (SP-66);
- early provider-identity capture;
- `generateStep`, the adapter from an Agents step request to a funded call. It has two consumers: Story Play's model step (which today maps the request and parses the observation itself, `attempt/model-step.ts` and `step-result.ts`) and the demonstration. The dependency points from this package to Agents' types, never the reverse.

**It does not own:** admission of the task, the operation, its allocations, membership, cancellation policy, what a result means, tool effects or workspaces.

**Identity.**

- A logical call is `(operation_id, ordinal)`, where the operation is the Usage operation the domain admitted.
- Story Play already has exactly one operation per attempt (`story_attempt_operation_id_idx` is unique, with a foreign key to `usage_operation`). An attempt's calls are therefore found through `story_attempt.operation_id = model_call.operation_id`, by relational references in both directions. No `attempt_id` or `story_id` column is needed, and no polymorphic owner id.
- A physical attempt is a Usage attempt. Its key is `reservation_key`, and `usage_attempt_id` is a foreign key to `usage_attempt.id`, null until reserved. A proven release resets the row under a new key with suffix `n+1`.

**Scope.** The caller names the text scope and supplies the lock that serializes its writers and erasers, as the store's caller contract already requires:

- Story Play: scope = story id, lock = `lockStoryRoot`.
- A standalone execution: its own scope id, and a lock on that id; it then owns that scope's erasure.

Story Play's call texts must stay in the story scope: `eraseStory` erases `eraseScope(storyId)`, which is what makes SP-130/SP-204 and privacy erasure reach model inputs and results.

**Scope binding (review H 3.1).** The scope is fixed by the first call of an operation. `record` (under `scope.lock`) refuses, by throwing, when the operation already has a call in another scope, and every later step requires `row.scope_id = input.scope.id` before doing anything. A caller passing the wrong scope therefore fails before it locks, writes or reads anything.

The demonstration uses the operation id as its scope and a transaction-level advisory lock on it. Neither creates a fake story. Input and result texts are bound to the row's scope by composite foreign keys to `stored_text(scope_id, id)`.

**Caller hooks.** These are explicit parameters, not a framework:

```ts
runModelCall(deps: { db, invoker, clock }, input: {
  operationId, execution, ordinal,          // identity and the bound execution
  scope: { id, lock(tx): Promise<void> },   // text scope and its writer lock
  admit(tx): Promise<boolean>,              // domain re-check inside the dispatch transaction (finding A); read-only, no Usage calls
  route, inputText, deadline, request, quote,
}): Promise<ModelCallResult>
```

`ModelCallResult` keeps its four kinds: `accepted`, `failed`, `released` and `held`. A `failed` result caused by cancellation carries the unused proposals, so Story Play records them as not invoked (SP-69). The generic package never writes `story_tool_call`.

## Lifecycle (unchanged order; transaction boundaries named)

| #   | Step                                                                                                        | Transaction        | Locks                                            | New                                               |
| --- | ----------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------ | ------------------------------------------------- |
| 1   | Record the input text and fix the deadline, or load the existing row                                        | T0 (plain)         | `scope.lock`                                     | `operation_id`, `scope_id`                        |
| 2   | Serialize the request twice; the bytes must be identical                                                    | none               | none                                             | none                                              |
| 3   | Reserve the quote, or verify the replayed reservation                                                       | T1 (finance)       | finance, `scope.lock`                            | stores `usage_attempt_id`                         |
| 4   | Release before sending if cancelled or past the deadline                                                    | finance            | finance                                          | none                                              |
| 5   | **Authorize the one send**                                                                                  | T2 (finance)       | finance, then `scope.lock`, then **`admit(tx)`** | **A: a refusal releases in the same transaction** |
| 6   | Send with the one-use permit bound to the wire's sha256                                                     | **no transaction** | none                                             | **C: `onEffectId` is reported**                   |
| 7   | Report the evidence, check clearance, then accept or settle the row                                         | B (finance)        | finance, `scope.lock`                            | none                                              |
| 8   | On replay, return the accepted result after the clearance and erasure check, or recover; never send blindly | finance            | finance                                          | none                                              |

**Finding A (dispatch revocation cutoff).** It is reproduced from the source. `cancelRequested` (`attempt/cancellation.ts`) reads membership and cancellation in its own transaction, called from the turn's `refresh()` before the call. `authorize()` (`model-call/transitions.ts`) then calls `authorizeAttempt` with neither the story lock nor a re-check. A revocation or erasure committed in between still gets its send. Fix:

- T2 takes `scope.lock` after the finance lock, then calls `admit(tx)`. Story Play's `admit` is `attempt.state = 'running'`, no cancel request, and `mayPlay(actor, story)`, read under the story root lock.
- `false` releases the reservation in the same transaction and returns `failed: cancelled`.
- **The `admit` contract (MEX statement):** it runs inside the finance transaction after `scope.lock`, so it must be read-only, bounded, and make no Usage call; it returns false when its subject no longer exists. Story Play's returns false for a missing story (`lockStoryRoot` returns undefined) or attempt.

Membership changes serialize on the story root, so a revocation committed first is seen, and a revocation committing after T2 is after the cutoff ([financial integrity](../../../docs/system/financial-integrity.md#required-behavior)). The lock order stays finance, then story (SP-176).

**Finding B (financial mode read).** It was confirmed on main (`attempt/context.ts` treats anything but `scripted` as `live`). The Usage metering lead fixed it on `change/usg-d02-02-usage-metering-core` on 2026-12-20: `readAttempt` throws on a missing operation and uses `operation.mode` with no fallback. MEX does not change it again. No spec test is added: the database already makes both bad inputs unconstructible (`story_attempt.operation_id` has a foreign key to `usage_operation`, and `usage_operation_mode_check` admits only the two modes), and the throw only replaces the unsound `live` default. If MEX-03 touches `readAttempt`, it keeps the throw with no default mode.

**Finding C (early provider identity).** It is confirmed: `send()` passes no `onEffectId`. The design uses the existing Usage evidence mechanism (USG-24 and USG-26), with no new Usage operation:

- On the first id, a fire-and-forget finance transaction reports `settleAttempt(attempt, { kind: 'unknown', effectId })`. The stream is never blocked, because Models never awaits it.
- Settlement B awaits that report's promise (`allSettled`, no timer), then reports the final outcome. Both take the finance lock, so they serialize. The order does not matter: the early report holds the whole reservation as unknown, a later `charged` resolves it (USG-24), and an `unknown` after `charged` changes nothing (USG-27).
- A second, different id goes through the same path. USG-26 flags `effect_conflict` and the call stays held (SP-68).
- If the early report fails, it is logged without content and dropped. The final settlement still carries every id the evidence has, so the result is never worse than today.

**Invariant (stated and tested):** once an effect id is reported, `releaseAttempt` with `notSent` is refused (Usage `showsSend`), which is right: an id proves a send. A crash after the early report leaves the attempt `unknown_outcome` with its id recorded, which reconciliation can use.

What it does not do: before the provider sends an id, or before the report commits, a crash still leaves an `authorized` attempt with no identity. That attempt stays unknown and keeps its exposure, as today. Early capture narrows the window; it does not close it.

**Finding D (late results and erasure).** TP-03's protections move unchanged. Settlement B always reports to Usage and settles the row. The result text is stored through `putTexts`; in an erased scope it is stored already erased, so the row is `accepted` with unreadable content. The delivery check (step 8) joins `stored_text` on `(scope_id, id)` with `erased_at is null`. Financial settlement survives erasure. Continuation does not.

## Schema (`model_call`, owned by `@offscreen/model-execution/db`)

| Column             | Type                 | Constraint                                                                       |
| ------------------ | -------------------- | -------------------------------------------------------------------------------- |
| `id`               | uuid                 | primary key                                                                      |
| `operation_id`     | uuid not null        | foreign key to `usage_operation(id)`, restrict                                   |
| `ordinal`          | integer not null     | `>= 1`; `unique (operation_id, ordinal)`                                         |
| `scope_id`         | uuid not null        | foreign key to `text_scope(id)`                                                  |
| `deadline`         | timestamptz not null | none                                                                             |
| `input_text_id`    | uuid not null        | `(scope_id, input_text_id)` foreign key to `stored_text(scope_id, id)`           |
| `reservation_key`  | text not null        | `unique (operation_id, reservation_key)`                                         |
| `usage_attempt_id` | uuid                 | foreign key to `usage_attempt(id)`                                               |
| `state`            | text not null        | `in ('recorded','reserved','authorized','held','accepted','settled','released')` |
| `result_text_id`   | uuid                 | `(scope_id, result_text_id)` foreign key to `stored_text(scope_id, id)`          |
| `result_digest`    | text                 | hex64 or null                                                                    |
| `evidence`         | jsonb                | none                                                                             |
| `created_at`       | timestamptz          | default `now()`                                                                  |

The state list was free text (`char_length` 1..64) and becomes a closed check. New reservation keys are `model-call/<call id>/<n>`. Existing keys keep their `story-play/<attempt>/<ordinal>/<n>` form, because Usage holds them.

Story Play keeps no call table. `inspection/steps.ts` and `recovery-calls.ts` read calls through `model_call` joined on `story_attempt.operation_id`; only reads go through the exported table. Writes happen only inside the package, which exports for recovery `resolveOpenCalls(db, { operationId, execution, scope })` (open `authorized`/`held` rows resolved from Usage's record under the finance lock and `scope.lock`, sending nothing; SP-115) and `everyCallAccepted(db, operationId)`. Story Play's `allCallsKnown` keeps its tool-effect half and calls these.

## Migration (one, after TP-E1's 0026 and USG-D02's 0025 land; numbered next)

1. Create `model_call`.
2. Check the preconditions, inside the migration, with `RAISE` and no mutation on failure:
   - every `story_model_call.attempt_id` has a `story_attempt` with an `operation_id`;
   - every non-null `physical_attempt_key` is a uuid of a `usage_attempt` in that same operation;
   - every state is in the closed list;
   - every input/result text exists in `stored_text` under the row's `story_id` (erased rows included: an erased text is still a row) and that `story_id` is a `text_scope`;
   - `(operation_id, reservation_key)` is unique across the copied rows, and every `reservation_key` ends in `/<n>` with `n >= 1`.
3. Copy every row: `id`, `operation_id`, `ordinal`, `story_id` → `scope_id`, `deadline`, `input_text_id`, `reservation_key`, `physical_attempt_key::uuid` → `usage_attempt_id`, `state`, result columns, `evidence` and `created_at`, unchanged.
4. Assert the copied row count equals the old one, then drop `story_model_call`.

Usage rows are not touched, so outstanding liabilities (authorized and held attempts) and their keys are preserved by identity. Erased content keeps its `stored_text` state. The proof is a real-PostgreSQL test on a synthetic database: seed every state, an erased story and an outstanding held call, migrate, compare row by row, and check that each failed precondition leaves the old table intact. No existing database is inspected or migrated: that is not authorized.

## Models: quote and routing (MEX-01, independent)

- **`quoteMicrousd({ inputPerMillion, outputPerMillion, maxInputTokens?, maxOutputTokens })`** returns `(wire) => bigint`. It moves `quoteOf`'s ceiling arithmetic verbatim, including the byte-length input bound when no token ceiling is given.
- **`openRouterRouting({ providerId, maxPrice? })`** builds the OpenRouter `provider` object (`only`, no fallbacks, `require_parameters`, `data_collection: deny`, `zdr`, and an optional `max_price`).

Story Play keeps choosing the route, the mode, whether `max_price` applies (live only), and its work limits. There is no catalogue and no dynamic routing.

## How Story Play changes

- **Deleted:** `model-call/` (5 files) and the `storyModelCall` table; `step-result.ts` moves.
- **Shrinks:** `attempt/model-step.ts` to activity and preview reports, the ordinal, `stopped`/`crash`, and SP-69's `recordNotInvoked`; `recovery-calls.ts` keeps only the tool-effect half; `compose.ts` loses `quoteOf` and the body of `providerRouting`.
- **Changed:** `attempt/context.ts` (finding B), `inspection/steps.ts`, `tools/db-migrations` registry, the dependency-cruiser rule `usage-composition-importers` (it adds `ai/model-execution`), and the ESLint rule that only `settle.ts` imports `settleAttempt` (it moves to the new package's settle file).
- **Story Play keeps:** admission, operation opening, allocations, route choice, the `admit` re-check, cancellation, tool runtime, workspaces, publication and every view.

## Demonstration (MEX-04)

`packages/ai/model-execution/test/integration/standalone-agent.integration.ts` is an integration spec test, run with the package's integration suite against a disposable database; no separate demo script. It:

1. opens a scripted Usage operation through the Usage testing fixture and binds the execution;
2. runs `runTurn(definition, task, { generateStep: generateStep(deps, input), invokeTool: local echo tool, now, isCancelled })`;
3. asserts one reservation, one authorization, one settlement, the committed answer, and that a replay returns the same answer with no second send and no second charge.

It imports no Stories or Story Play package.

## Verification (spec tests, each named for the statement it proves)

New in model-execution, against real PostgreSQL:

- standalone agent;
- replay without a send;
- concurrent duplicates obtain one permit;
- proven-unsent release then retry;
- unknown outcome holds without a resend;
- `admit` false refuses before the send (A);
- early identity reported, conflicting ids held, report failure tolerated (C);
- invalid or erased output still settles (D);
- a scope mismatch (a second scope for one operation, or a row in another scope) throws before any lock, write or read;
- an early-reported id makes a `notSent` release refuse;
- an early report racing the final settlement gives the USG-26/27 result in either commit order.

The existing Story Play spec tests for SP-58/59/65/66/67/68/115 transfer to MEX statements and do not change in substance. Story Play keeps one integration test proving it runs through MEX, one revocation-before-authorize test (A), and one erasure-before-authorize test (A). The migration test is described above. Redundant implementation tests are removed only where a MEX test proves the same statement.

## Requirements changes (written before construction)

- **New** `packages/ai/model-execution/REQUIREMENTS.md`: MEX-1..~20, restating SP-58/59/65/66/67/68/115/172(call part)/173(call part)/201 generically, plus A's `admit` contract, C's early identity, the scope contract and the record schema.
- **Story Play:** those SP statements are replaced by one consumption statement each. SP-64 gains "re-checked inside the dispatch authorization".
- **Models:** quote and routing statements.
- **Usage:** none. The dependency-cruiser allow-list changes in the lint configuration only. Usage's README names its second composition consumer.
- **`packages/ai/README.md`:** its composition boundary sentence ("Story Play … is the only path") is rewritten.

## Alternatives considered

- **Keep it in Story Play.** Rejected: there is no reuse, and system guarantees stay owned by a domain package.
- **Put it in Models.** Rejected: Models would gain database, Usage and text persistence, and the Worker's transport-only users would inherit them.
- **Put it in Usage.** Rejected by the owner: Usage stays modality-neutral.
- **Use a polymorphic `owner_kind`/`owner_id` column.** Rejected: there is no foreign key. The operation already links both consumers relationally.
- **Keep `attempt_id` on the generic row.** Rejected: it would make the generic table depend on `story_attempt`.

## Subsequent extraction candidates (recorded, not built)

- `workspace/tool-calls.ts` and `workspace/tool-runtime.ts`: durable tool-effect identity (`story_tool_call`, keyed `(attempt_id, effect_key)`, with states applied/not_invoked/unknown). Generic except for its keying and the workspace-revision proof of non-application (SP-112). It could later key by `operation_id` beside `model_call`.
- `attempt/recovery.ts` and `run.ts`: the classification of an execution that ended (SP-110..113). Generic in shape, but it decides story outcomes; keep it until a second durable agent consumer exists.

## Repository footprint (proposed, estimated)

| Unit                                 | Change                                                                                  | Source   | Tests       | Documentation         |
| ------------------------------------ | --------------------------------------------------------------------------------------- | -------- | ----------- | --------------------- |
| `packages/ai/model-execution/` (new) | package, table, lifecycle, recovery, adapter                                            | +~700    | +~600       | README, REQUIREMENTS  |
| `packages/domain/story-play/`        | `model-call/` deleted; model-step, recovery-calls, compose and context shrink or change | −~800    | −~300 moved | REQUIREMENTS edits    |
| `packages/ai/models/`                | quote and routing                                                                       | +~50     | +~60        | CONTRACT/REQUIREMENTS |
| `packages/foundation/db/migrations`  | one migration plus snapshot (generated)                                                 | +~80 SQL | none        | none                  |
| `tools/db-migrations`                | registry and identity test, schema baseline (generated)                                 | ~10      | ~20         | none                  |
| lint configuration                   | dependency-cruiser and ESLint rule paths                                                | ~10      | none        | none                  |

Baseline source lines (`src/**/*.ts` at e69993282): Story Play 9,340; Models 3,384; Agents 2,686; Usage 2,602; Text Versioning 336. The expected result is Story Play about −750 and the affected set about flat. The gain is ownership, not line count: one owner per guarantee, story concerns reduced to four explicit hooks, and a second real consumer.

## Delivery

| Issue  | Scope                                                                                                     | Can start                                                     | Joins                                                       |
| ------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| MEX-01 | Models quote and routing; Story Play compose uses them                                                    | now (main)                                                    | alone, to main                                              |
| MEX-02 | model-execution package: requirements, table, lifecycle (A and C hooks), recovery, adapter and spec tests | after TP-E1 lands its store on main (stored_text, text_scope) | with 03 and 04 (Knip: an unconsumed package fails the gate) |
| MEX-03 | Story Play cutover, migration, inspection, A's `admit`, lint rules                                        | after MEX-02, TP-E1 and USG-D02-02 on main                    | with 02 and 04                                              |
| MEX-04 | the standalone demonstration                                                                              | with MEX-02                                                   | with 02 and 03                                              |

Coordination: TP-E1 and USG-D02-E1 both edit `model-call/settle.ts`, `transitions.ts`, `types.ts`, `context.ts`, `compose.ts` and `inspection/steps.ts`. MEX-03 starts from main after both have landed, so it moves their final code instead of racing it. The migration is gated: it takes its number only when both 0025 (Usage) and TP's cutover migration are on main. MEX-02 needs `stored_text` and `text_scope`, so it is built on a branch cut from the TP integration branch (rebased onto main once TP lands); it touches none of their files.
