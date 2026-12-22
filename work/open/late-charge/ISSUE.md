# COST-01 | a call's cost is recorded at once and reconciled later

**Type:** Feature
**State:** In progress
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** one for each step. Step 1's landed on `main` at `64637c9c3`; step 2's is cut from `main` when that step starts.
**Selected by:** owner, 2026-12-22

## Outcome

No step waits for a supplier's price and no story is frozen over money. Every possibly sent call has a cost in Usage when its reply ends, marked as reported or estimated, and an estimate is corrected later from the supplier's record. No participant or operator action is needed.

Owner decision, 2026-12-22: the price is never awaited after a call. The shape is the industry's usual one: reserve, meter, rate at once, reconcile later.

## Why

- Every call reads `GET /generation` before the turn continues. Over 16 successful calls of one run a call lasted about 10.2 s plus 1.39 s per 100 output tokens, so most of the fixed part was the wait for the price.
- A record not there in time held the call, the attempt and the story, and nothing read it again (run `owner-01-held`).
- Over the same 16 calls, uncached input × 0.15 + cached input × 0.075 + output × 0.60 USD per million equals the charged amount exactly.

## Design

### A call's cost

1. **Before the send**: the worst case is reserved, as today. A possibly sent call is never sent again.
2. **When the reply ends**, the cost is settled in the same transaction as the result, from the first source that exists:

| What is known                                                                                                                   | Cost                                                           | Basis                                                  | Looked up later          |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------ | ------------------------ |
| Status 400, 401, 402, 403, 404, 413, 422 or 429                                                                                 | zero                                                           | `reported`; `estimated` when the refusal carries an id | only with an id          |
| `usage.cost` that is positive, a decimal Usage accepts and at most the reservation (zero only when the route's prices are zero) | that amount                                                    | `reported`                                             | no                       |
| Otherwise, token counts present                                                                                                 | tokens × the route's price list, cached input at its own price | `estimated`                                            | yes, when there is an id |
| Anything else possibly sent: broken off, timed out, another status, no usage block, a dead process                              | the whole reservation                                          | `estimated`                                            | yes, when there is an id |

- The reservation is the price of what was sent: the smaller of the input ceiling and the wire's byte length (a token is never shorter than a byte) plus the output cap (MOD-39).
- Order of authority: a reported cost replaces an estimate; an estimate never replaces anything and may only add a missing effect id; a second, different reported cost changes nothing and is logged.
- A call left authorized when its execution ended is settled at its reservation by the resolution recovery already runs once the engine says the execution ended, and by erasure for the attempts it closes. There is no timed sweep.
- Two different ids in one reply: the reservation, estimated, with a warning. The reply itself is used.
- A valid reply is accepted and continues the turn whatever its basis. A reply that is not valid fails the step, and its cost is still settled.
- The call's span carries the cost alone. Its basis, measurements and price list are in Usage.

### The price list

The route's `unitPrices` gains `cachedInputMicrousdPerMillionTokens`; absent means the input price. Each estimated entry stores the prices and the metered quantities (input, cached input, output) it was rated with, so it can be rated again. No participant price is added: the allowance counts cost.

### Reconciliation (step 2)

- The estimated rows are the queue: `usage_attempt.reconcile_after`, with a partial index. A bounded pass (the MEX-48 pattern) reads the record once per due row. The next read is at twice the time since the attempt ended, and reading stops at 24 h.
- A record with the same id, model and host and a valid cost is accepted, whether cancelled, non-terminal or without token counts; bring-your-own-key is refused. It appends a **correction**, and account and platform totals move to it, up or down, in the operation's admission day and recorded windows (USG-6, USG-64). A correction above the reservation is booked in full.
- After the last read the estimate stands: `reconcile_after` is null. A record for another model or host also ends it, with a warning.
- A reported cost is not looked up. Drift is the job of the later daily comparison.
- Operators see, per account, the estimated amount still expected to change.

### Story Play

- `held` disappears: as an attempt state, in the story view and the start status, in the retry refusal `outcome_uncertain`, and on both screens. Every ended execution gives a published passage or a failed attempt with its retry.
- An unknown tool effect fails the attempt at once. Its row stays `unknown`, because nothing replays it, and the retry continues in the same workspace (SP-43). The resume of SP-112, which cannot work (the execution reference holds the Temporal run id, so a restarted run is turned away by `begin`), is deleted, not fixed.
- **Erasure defect (confirmed from code, needs its own failing test):** `progress/erase-story.ts` marks every non-running, non-final attempt `failed` without closing its Usage operation, and recovery only examines non-final attempts, so an admitted or held attempt's whole cap stays held. Erasure closes those operations in the same finance transaction.

## What disappears

| Disappears                                                                                                                                                                          | Replaced by                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The record read inside `invoke` and its waits                                                                                                                                       | One read per due row, in the reconciliation pass                                                                                                        |
| Holding on a stream and record contradiction; flags `unknown_outcome`, `overrun`, `effect_conflict`, `amount_conflict`; the table `usage_flag`; `acknowledgeFlag`; `resolveAttempt` | A correction, or an estimate, plus a warning                                                                                                            |
| Settlement kind `unknown`                                                                                                                                                           | `recordEffect` for the early id; an estimate at the end                                                                                                 |
| Model-call state `held`                                                                                                                                                             | Settlement at the reservation by the existing resolution, under a fitting name                                                                          |
| Story attempt state `held`, `HoldReason`, the resume of a held attempt                                                                                                              | Failed, with retry                                                                                                                                      |
| Publication waiting `pending` for a charge                                                                                                                                          | Nothing: every call is settled before a seal, and recovery settles an open one before it publishes. The retry for a busy or unacknowledged commit stays |
| `infra/development/reconcile-held-openrouter-generation.mjs`, the held-attempt parts of `usage-operator.mjs`, `lookupOpenRouterGeneration`                                          | Reconciliation                                                                                                                                          |
| Image holds that never resolve                                                                                                                                                      | A fal job is settled at its quote, `estimated`, final: fal reports no per-request price                                                                 |

Reservation before sending, one send per authorization, and the allowance as the only gate stay.

## Data

| Table                                                                      | Target shape                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usage_attempt`                                                            | States unchanged. New `cost_basis` (`reported`, `estimated`; set exactly when settled) and `reconcile_after` (null: nothing more expected), with a partial index. `cost_usd`, `cost_microusd`, `measurements` hold the current values |
| `usage_settlement`                                                         | The append-only cost ledger, without `kind` (step 3): `attempt_id`, `seq` (1 is the charge, later rows are corrections), `cost_usd`, `delta_microusd`, `basis`, `effect_id`, `measurements`, `price_list`, `reporter`, `recorded_at`  |
| `usage_flag`                                                               | Dropped (step 3)                                                                                                                                                                                                                      |
| `usage_meter`, `usage_meter_day`, `usage_limit_window`, `usage_allocation` | Unchanged shape                                                                                                                                                                                                                       |
| `model_call`, `story_attempt`                                              | State checks without `held` (steps 3 and 4)                                                                                                                                                                                           |

**Migrations**, one per step, after `0037`. Step 1 adds `cost_basis`, `price_list` and `reconcile_after`: settled attempts become `reported`; authorized attempts with an `unknown` report stay authorized and are settled at their reservation by recovery's resolution, which also takes `held` model calls; `effect_conflict` and `amount_conflict` flags stay as history until step 3 drops the table. A `held` story attempt that carries a proposal is mapped to `sealed`; the others to `running`, so recovery ends them (step 4). Development data is disposable.

A failed image job with an exact zero cost stays zero. The scripted provider can send a cost, omit it, and answer a later record.

## `usage.cost` in the pinned provider package

Source of `@openrouter/ai-sdk-provider` 3.1.0, `dist/index.js`, chat model: with `usage: { include: true }` (set in `step-invoker.ts`) it sends `include_usage`; each stream chunk's `usage.cost` is copied to `openrouterUsage.cost` (line 4668) and emitted on the finish part as `providerMetadata.openrouter.usage`. `costFromMetadata(step.providerMetadata)` reads it. The MOD-23 specification case (a record that differs from the stream's cost is `contradictory`) runs that whole path over a synthetic stream.

- The value is a JavaScript number; its shortest text is exact to 15 significant digits, more than these amounts have. This changes MOD-26.
- **Unproven until a real call:** that OpenRouter puts `usage.cost` in the final chunk for this route (the 16 live calls never contradicted the record, but did not record whether the cost was there); that a 4xx refusal is not billed; that the record of a broken-off generation carries its cost. The first live run after step 1 records the basis of every call and answers the first.

## Allocation

| Responsibility                                                                           | Owning unit                                | Covering clause                                                                    | Rejected placements                                                                                                 |
| ---------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The cost and counts a reply reports; rating counts at a price list; one read of a record | Models                                     | Owns "the supplier's evidence of what the step cost"; MOD-39 already prices a wire | model-execution: would copy the supplier's protocol. Usage: derives no cost (USG-29) and calls no provider (USG-45) |
| The cost ledger, its basis and finality, corrections and the totals                      | Usage                                      | Owns "settling its exact cost, the expense ledger, meters" (amended)               | model-execution: a second authority over money                                                                      |
| Which figure a call is settled at, image jobs included                                   | model-execution                            | Owns "settlement from the supplier's evidence"                                     | Usage: does not know calls, quotes or suppliers                                                                     |
| The reconciliation pass, and settling a call its execution left behind                   | model-execution                            | Owns "replay and recovery of that call from its records"; MEX-48 precedent         | Story Play: every consumer of funded calls needs it. A new package or worker role: a second owner of call recovery  |
| The route's price list                                                                   | Story Play, in the writer routes, as today | SP-202                                                                             | Pricing: commercial offers only. Usage: applies no item rule                                                        |
| When the passes run                                                                      | Story Play's recovery schedule             | SP-110, as SP-221 does for disposals                                               | A second schedule: duplicates it                                                                                    |
| Closing the operations of an erased story                                                | Story Play                                 | SP-130, SP-131                                                                     | model-execution and Usage: do not know erasure                                                                      |
| Comparing totals with the supplier's daily activity                                      | A later issue, not designed here           | none yet                                                                           | This issue: needs a management key and an operator report                                                           |

## Alternatives rejected

- **Wait up to 60 s, then read again from recovery** (this issue's first design): every call still pays the wait, and a slow record still ends a step.
- **Keep the reservation held until the price is known:** holds pile up against the allowance and the operation's cap (24,116 of 200,000 per call) and need states to wait in.

## Affected statements

- **System,** `financial-integrity.md`: lines 21, 61, 63, 66 and 67, Purpose ("known or held until known"), the settlement bullets (exact supplier amount; financially clear; an unknown expense stays held), recovery of uncertain expense, "A financial flag", invariants Unknown is never zero, Counted once, Expense is independent, and the overrun limit. `durability-and-recovery.md`: "Unknown outcomes are read" and the rule against converting an unknown outcome without reconciliation (line 38). `observability-and-operability.md`: "hold reason".
- **Product:** `charges-and-spending.md` Uncertain stays uncertain and Failed attempts count; `operator-accounts-and-spending.md` "what is still uncertain"; `reading-and-choosing.md` the Charge uncertain state; `architecture/runtime/continuing-a-story.md` the held row; `docs/architecture` README.md:26, concepts/cost-control.md, concepts/durable-execution.md:13, building-blocks.md:102. Participant text about uncertain charges goes; the uncertain submission after a lost connection stays (reading-and-choosing.md:52, story-creation.md:31).
- **Usage:** Owns and Purpose; USG-21 to USG-28; USG-30 to USG-32 retired; the Needs clarification on fal (answered); USG-33 to USG-35, USG-37 to USG-42, USG-43, USG-52 to USG-56, USG-58, USG-60; the Not required bullet on recovery scripts (line 132).
- **Models:** MOD-18, MOD-20 to MOD-26, MOD-31, MOD-33, MOD-36, MOD-39, MOD-41, Part A's MOD-42 and MOD-43 (retired).
- **Model execution:** Owns; MEX-5, MEX-12 to MEX-19 (18 and 19 retired), MEX-21 to MEX-23, MEX-25, MEX-27, MEX-36, MEX-40, MEX-43, MEX-45, MEX-53, MEX-54.
- **Images:** none. PIX-11's evidence is unchanged; what is settled from it is model-execution's.
- **Story Play:** SP-18, SP-37, SP-42 (retired), SP-45, SP-57, SP-60, SP-68 (retired), SP-80, SP-82, SP-89, SP-90, SP-110, SP-112, SP-115, SP-130, SP-131, SP-144, SP-172, SP-202, SP-204, SP-215, SP-223, SP-224, SP-227 (`costUnknownCalls` becomes a count of estimated calls).
- **Others:** SWB-11; ADW-6; WRK-50, WRK-64; web story-play SPW-19, SPW-26, SPW-44, SPW-48; web stories STW-22; the API refusal `outcome_uncertain`; Admin's "resolves a flag" wording.

## Proposed statements

Written into the units only after the boundary review.

- **Usage.** A settlement records an exact amount with its basis (`reported`, `estimated`), its quantities and, when rated, its price list; an estimate that may still be corrected is not final. A correction of a settled attempt appends an entry and moves every total by the difference; entries are never rewritten. Usage accepts an estimate without an effect identity. An effect identity already recorded elsewhere is not stored again and is reported to the caller as a warning; nothing is held. `recordEffect` notes an authorized attempt's effect identity, which then proves a send (USG-21). Clear and deliverable mean no attempt is reserved or authorized.
- **Models.** `invoke` returns the result, effect ids, the provider's counts including cached input, the reported cost and, for a refusal, its status; it reads no record. `rate(prices, counts)` gives an exact decimal amount. `readCharge(effect, model, host)` makes one bounded read and answers the cost, not yet, or another identity.
- **Model execution.** The end of a reply settles its cost by the table above in the transaction that stores the result; no call is held. A replay of a call left authorized settles it at its reservation and reports it failed. Recovery's resolution and erasure settle the calls an ended execution left authorized; there is no timed sweep. An estimate with an effect id is queued and reconciled within the bounds above; after them it stands.
- **Story Play.** No attempt is held: an ended execution without a seal fails the attempt once unapplied tool effects are removed. Its recovery schedule runs the reconciliation beside attempt recovery, within its own budget. Erasure closes the operation of every attempt it fails.

## Landable steps

1. **No wait, no freeze over money.** Usage takes the basis, price list, `reconcile_after` and a cost without an id; no call reads a record; model-execution settles at once on every path, in replay and in recovery; the route gains the cached price.
2. **Reconcile.** Corrections in Usage, the pass, the operator's estimated amount; the manual command goes.
3. **No holds.** Usage flags, operator resolution, the image holds and the `held` call state go.
4. **No held stories.** Story Play, API and web drop `held` and the resume.

Landing step 1: stop the old Worker before applying migration 0038; it settles without a cost basis, which the new check refuses.

Landing step 2: stop every process that settles a call (Worker, API, operator commands) before applying migration 0043; code from before it writes a settlement record without its basis, which the new check refuses, so every charge would be rejected.

Landing step 3: stop every process that settles a call or reads Usage (Worker, API, Admin, operator commands) before applying migration 0044; code from before it writes the settlement kind and reads `usage_flag`, which are gone. The migration turns `held` model calls into `authorized` ones, which the next recovery pass settles at their reservation. Recovery passes over a final story attempt, so the migration itself settles the calls still open under one, at their reservation. An image job that had already failed with its hold kept is not reached by any recovery: its reservation stays. Only scripted jobs can be in that state, since fal was never live.

Landing step 4: stop the Worker and the API before applying migration 0045; code from before it writes the `held` state, which the new check refuses. The migration makes a held attempt `sealed` when it carries a proposal and `running` otherwise; the next recovery pass publishes the first and fails the second.

The erasure defect is independent and can land first. Later, its own issue: a daily comparison of our totals with `GET /api/v1/activity` (last 30 completed UTC days, by model and endpoint; needs a management key we do not have) that reports drift to an operator and never blocks a story.

## Verification plan

- **Acceptance criteria:** a reply with a cost settles it with no record read; one without settles a rated estimate that a later record corrects in both directions; a broken-off call settles its reservation and never freezes the story; a record that never appears leaves a standing estimate; corrected totals equal the ledger; an erased story holds nothing; no case sends twice.
- **Checks:** each unit's specification tests, `pnpm check:structure`, the migrations on a disposable database. No live call without authorization.

## Requirements

Changed statements are listed under "Affected statements" and "Proposed statements".

## Scope

In: recording, estimating and reconciling a model call's cost, and removing the holds over money. Out: the daily comparison with the provider's totals.

## Specification impact

A requirements change: see "Affected statements".

## Plan

The four steps under "Landable steps", each requirement, failing test, then code.

## Footprint

Usage, Models, model-execution, Story Play, API, web, worker, the migration history and their documents.

## Progress

Step 1 is on `main`. A model call settles at once on every path (send, replay, recovery, erasure), from the supplier's stated cost or an estimate; no step reads the provider's record; a complete reply is accepted whatever it states of its cost; the span states the cost evidence; the scripted writer can omit a cost.

Step 2 is built: Usage keeps and applies corrections, and Story Play's recovery pass reads each due record once and corrects, postpones or ends it. The command that settled a held generation by hand is gone. Admin shows, for each account and mode, how much of the spending is an estimate that may still change; its local login may read the columns this needs, so `pnpm dev:admin setup` must be run again after landing, before the Admin API starts.

Step 3 is built. Usage has no flags, operator resolution or settlement kinds: what was a flag is a warning the caller logs, and a known zero is a cost of zero. A call has no `held` state; a settlement Usage refuses leaves it authorized for recovery. An image job costs what the provider states, or its quote for good.

Step 4 is built. An attempt whose model call or tool effect stays unknown settles its open calls and fails, and may be retried; recovery settles an ended execution's open calls before it publishes or fails the attempt.

An attempt's end report counts the calls whose cost is an estimate (`costEstimatedCalls`, SP-227).

The earlier "read longer" commits stay on `change/LATECHARGE-01-late-price` and are not landed.
