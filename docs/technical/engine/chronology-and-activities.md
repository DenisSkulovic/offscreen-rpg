# Deliberate execution, action time and Storyteller readiness

**Admitted permission and dual completion.** Fictional time moves forward only when an accepted activity or finite action is unheld and eligible. Permission is not wall time, player presence, or provider readiness. A selected action finishes in two independent lanes: mechanical execution must consume its admitted fictional span and commit effects exactly once, while required narration must pass validation against that execution before publication. Slow narration never earns extra fiction; early narration never surfaces results ahead of mechanics.

**Fork/launch invariant.** Provider latency never advances fictional time. A new branch reanchors any inherited unfinished **fictional** work from the selected scene's admitted clock/progress under fresh child execution identity; it never copies a parent's scheduler deadline, lease or wall-clock timestamp as story truth.

**Selected contract (this page).** This is the existing clock-enabled execution contract. The product target permits narrative without precise executable time and selective timing in future supported configurations; neither changes any current offer, eligibility, duration or settlement requirement. Fictional time advances only through an accepted execution that is not held. Permission, interval, hold, settlement and interruption are five distinct things. A selected action completes only when its execution is settled once and its required narration is validated; slow narration never adds fictional time, and early narration never exposes a result. Overlap is permitted only for a closed finite resolution. Decision deadlines are separate real-time windows that hold fiction. Product intent is in [Time and autonomy](../../product/gameplay/time-and-autonomy.md).

## Evidence boundary (legacy realization)

Inspected at `15a997c7`. The preapproved-withdrawal row was rechecked on `change/gm07-consented-withdrawal` after `e4141c39`, and `gm07-delegated-worker-path.test.mjs` was re-run at that time; it was not re-run for this page. The other tests named here were read and not re-run.

- Fictional-second arithmetic, pause, and completion clamp: `packages/game/test/tick-clock.test.mjs`.
- Fail-closed overlap when a world obligation intervenes, or when the resolution is not a finite action: `packages/game/test/immediate-offer.test.mjs`.
- Finite-action settlement, a failed check that consumes the duration without the transfer, and a wrong-holder interrupt that does not roll: `tools/api-integration/legacy-engine-tests/item-transfer-transition.test.mjs` (recorded at `packages/application/test/`).
- A due world obligation interrupts before effects and does not roll: `tools/api-integration/legacy-engine-tests/world-obligation-transition.test.mjs` (recorded at `packages/application/test/`).
- One preapproved withdrawal on a published two-choice invitation: `tools/api-integration/legacy-engine-tests/delegated-decision.test.mjs` and `tools/api-integration/legacy-engine-tests/gm07-delegated-worker-path.test.mjs` (recorded at `packages/application/test/`).
- Execution gate: `projectCampaignClock` in `packages/story-engine/src/campaign/clock.ts` advances only for a matching accepted activity or finite action while unheld. Any other eligibility, including `none`, is held, and a non-running clock earns nothing in `packages/game/src/time.ts`. No dedicated unit test of that function was found. New activity selection calls it with `none`, so idle wall time is not donated to the new job.
- Named API and worker cases exist for early preparation during pause, same-generation retry, and worker restart in `tools/api-integration/test/storyteller.integration.ts` and `apps/worker/test/eng06-worker-restart.live.test.ts`. Their assertions were not re-read and they were not re-run.

What stays outside this proof: group progression, any consented fallback beyond the one preapproved withdrawal, and the OBS04 transition witness. [OBS04 scoped terminal evidence decision](../../../work/changes/backlog/platform-operations/2026-11-15--obs04-finite-action-transition-evidence/DECISION-2026-11-20.md) records the precise missing historical before/after facts and typed interruption cause in source. That witness is **not implemented** and is not part of the behavior proven here. This file owns execution permission and its relationship to narration. Unit arithmetic is [ticks and tags](ticks-and-tags.md). Calendar projection is [calendars](calendars-and-world-time.md).

## Permission, interval, hold, settlement, interruption

These five words stay distinct. The status list above remains the evidence boundary.

- **Permission.** An accepted activity or finite action may advance only while unheld. Eligibility `none` is held. A background tab and an absent player do not create permission. [Permission to advance](#permission-to-advance).
- **Admitted interval.** The captured fictional-second span of that accepted work. A calendar label is not an interval.
- **Hold.** A decision, pause, or blocking failure stops the affected execution. Optional narration has no permission of its own.
- **Settlement.** One boundary commits its earned progress and its effects once.
- **Interruption.** A due obligation or a failed holder check stops later effects. Already committed progress stays.

Normal: an accepted 1,800-fictional-second action earns that span at the selected pace and settles once. Negative: closing the browser, changing a calendar label, or leaving the player absent does not start a new interval, and a second settlement does not grant the reward again. The finite-action settlement named in the status list is that forbidding case. It was not re-run for this note.

## Units and responsibility — current implementation

**Selected:** mechanical truth, cadence, quantities and deadlines are fictional seconds; a real-second scheduler step is only the wall wait and is never the unit of mechanical truth. **Legacy realization (below):** the numbers are illustrative fixtures, not defaults.

The scheduler advances in fixed real-second steps while model-proposed durations, canonical time, cadence and deadlines use fictional seconds. Pace states how many fictional seconds are earned per eligible real second. At 360 fictional seconds per real second, a 1,800-fictional-second action consumes thirty fictional minutes and five active real seconds. Doubling pace changes only the wall wait; the action still advances 1,800 fictional seconds and has the same rule boundaries. Thirty fictional minutes is appropriate for a careful search, not automatically a quick glance. Numerical examples are not universal defaults.

The scheduler heartbeat is not the unit of mechanical truth. Otherwise changing speed could make one work attempt represent different amounts of fictional labor. Keep check cadence, duration, quantities and world deadlines in the stable fictional-second coordinate. No mandatory database write, RNG draw or provider request per real second. Use meaningful boundary wakes and bounded ordered settlement. Defined calendar units have exact positive mappings; custom dates require a captured definition and epoch. Never recover executable units from prose.

## Permission to advance

Progression requires both an active accepted execution and absence of a blocking hold. An offer is permission to select; only acceptance grants execution. One solo actor has one advancing execution, which may be a finite short action or an activity under its own rule. Reuse the campaign clock and advancing-slot authority. Do not add a conversation clock alongside an activity clock. Only an accepted action owns duration; [Pace](../../product/gameplay/time-and-autonomy.md#pace) is the product rule that an unaccepted clock does not move.

### Contract dependencies

| This claim | Relation | Governing claim | Why a change triggers review |
| --- | --- | --- | --- |
| Permission to advance | constrained-by | [Pace](../../product/gameplay/time-and-autonomy.md#pace) | The execution gate must keep the product rule that only an accepted action owns duration and an unaccepted clock does not move |

An execution captures its identity, source offer and gameplay revision, admitted plan/rule version, start game second, remaining effort or target game second, pace/control revision, continuation authority and status. These are ownership requirements, not a separate table for every noun. An activity needs a meaningful next boundary and termination/accepted horizon; a finite action has an exact completion boundary. Work contribution is still earned by checks, not by a promised completion timestamp.

| Situation | Permitted time progression |
| --- | --- |
| Open decision or untouched activity menu; nothing accepted | None |
| No options and no active execution | None; show ended/blocked/current situation honestly |
| Accepted short action, wait or productive activity | Through its next valid boundary while unheld |
| Browser closed during accepted work | Same execution permission; stop at its limit, interruption or exhausted plan |
| Action finished; required narration still running/failed | None beyond the completion boundary |
| Optional report being generated | No permission of its own; another accepted activity may continue |
| Accepted chain ends or next entry is blocked | None until a permitted selection/continuation |
| Manual pause or controlling event | Stop the affected execution at the settled boundary |

Reads project only the accepted interval. Worker delays, missing wakes and old anchors cannot extend it beyond its target. At a terminal boundary, discard projected overshoot; at a transaction batch cap, retain eligible backlog and continue bounded settlement. Those are different conditions. Clear/reanchor idle intervals so starting new work tomorrow cannot inherit today's idle wall time. Quiet successor admission can preserve continuous elapsed time through an already accepted chain under existing ordered settlement; a scene or exhausted horizon cuts that permission.

Holding is an independent reason to stop accepted work; lack of an execution is the default absence of permission. Do not maintain an endless series of artificial idle holds to compensate for an always-running clock. Required preparation must still acquire its own durable intent-owned hold in the same transaction that requests it, including before a generation ID exists. Transfer ownership at admission and publication; never create a gap by clearing a decision hold and waiting for a worker to acquire another one.

## Every authored option declares time semantics

Public mechanical offers now carry explicit timing. Automatic/check actions expose their validated positive fictional duration; process/resume choices say `process`. Selecting a finite action creates a durable execution rather than a receipt: the execution owns clock eligibility until its target game second, after which mechanics settle and narration begins. This removes the earlier ambiguous missing-value and zero-time contracts without representing dialogue as contribution work.

Time and resolution are separate dimensions. An automatic outcome can take time; a skill check does not specify a duration; a contribution process has an estimated duration rather than a fixed completion guarantee. Admission validates time along with effects, prerequisites and current situation authority.

The private plan schema requires `fictionalDurationSeconds` for every automatic/check action; missing, zero, negative and over-bound values fail admission. Activity process rules remain a distinct progress dimension. The admitted duration is projected publicly and persisted with immutable start and target game seconds before any outcome is rolled or applied. Zero time is appropriate for application controls and specifically supported instantaneous rules; ordinary dialogue, looking around, eating and combat attempts cannot become free merely because their result is atomic. The Storyteller proposes duration within supported content/rule bounds. The application rejects missing or unsupported timing rather than silently inventing a default five seconds for every option. UI grouping/navigation is not an in-world action.

The public offer shows the admitted fictional duration or work estimate and a real-wait estimate at the selected pace, without exposing hidden outcomes. Admission captures accepted terms and recomputes estimates under current settings; a stale client cannot supply its own time price. Pace changes preserve earned rational progress, affect only remaining waiting and never rewrite fictional duration, historical receipts or check cadence. Fine fictional granularity permits fast conversations without rounding every short action to a fictional hour or requiring a full second of real waiting. Instant mode removes the real wait but still advances declared fiction and applies due rules.

Start/resume is an execution control whose target rule owns future time. It must not spend a second copy of the activity duration. Supported end/cancel behavior preserves earned time and any already committed costs; it cannot refund the clock. For the first finite atomic action, use a non-cancellable execution with manual pause support. General interruptible actions use activity boundary semantics; do not add a partial-refund/cancellation system to the first slice.

## A selected action has two independent completion requirements

1. **Execution:** its eligible duration is consumed, required rules are settled, and its receipt/effects are committed exactly once.
2. **Presentation:** required narration has passed validation against that execution and is ready to publish.

The next interactive passage publishes only when both are satisfied and its source is still valid. Early generation cannot expose results, choices, inventory, facts, canonical history or retrieval evidence before execution completes. Slow generation cannot add fictional time. Show remaining action time separately from preparation state; never extend a completed countdown to disguise a slow provider.

For overlapping work starting together with no pause or interruption, visible readiness is approximately `max(action wait, preparation latency)`, plus dispatch/publication overhead. Sequential work is approximately their sum. An action with unknown intervening results must use the sequential path; do not present overlap as universal or promise provider latency.

### Safe overlap for a bounded atomic action

Overlap is allowed only when the application can establish a closed finite resolution: supported fixed duration; stable source/targets; a deterministic or once-drawn result; no unresolved intervening mechanical boundary, occurrence, competing commitment, cancellation or world change that could alter that result. Long productive work, travel hazards and general combat do not qualify automatically. A supported isolated combat attempt might later qualify under its rules; this feature does not implement full D&D combat scheduling.

Under the story lock, admit the selected action, reserve its source/resources, draw any supported check once and persist a **pending resolution**: frozen result, start/end game seconds, proposed effects and exact projected end-state digest. This is not a settled receipt and does not change current possessions or facts. Start the accepted execution and separately enqueue a single bounded preparation task. No model work occurs in the transaction, no alternative branches are generated, and reopening/retry never redraws the action.

The task contract explicitly identifies pending evidence and the frozen projected state. Reusing the current consequence schema unchanged would be wrong: it promises already committed results. Generated output remains private and source-bound. At completion, the engine validates the reservation/fences, applies the pending result once and creates its authoritative receipt. Publication requires that receipt plus the exact preparation identity and matching resulting state. Expected clock advancement does not stale its own preparation; unrelated mechanical/authorization changes do. A numeric story passage revision alone cannot express this distinction.

No caller may count the pending resolution as inventory, historical fact, earned work or canonical source. Capture it in durable execution/task storage for crash recovery, and promote references to the settled receipt only after commit. Logs may include identities/status but never disclose pending outcomes. A stale result is blocked and available for explicit bounded recovery, never silently rewritten into the new situation.

The first implementation may deliver sequential finite actions first, then add this explicitly gated overlap phase. Do not claim the feature's latency behavior complete at the sequential milestone. If the short action shares due world rules, route through ordered settlement and start generation after the actual receipt; do not disable those rules merely to permit overlap. [Calendars and consequential world time](./calendars-and-world-time.md) supplies campaign-level boundaries for timed plots. A player's inability to cancel an atomic action does not prevent a due world event from interrupting it.

### Failure, pause and delivery

Known mechanical execution and narration remain separately recoverable. If optional early preparation fails or cannot obtain budget, the accepted mechanical action may finish its already authorized duration and result; it stops at that boundary awaiting required narration. It cannot start another action or spend beyond the operation envelope. If mechanical safety itself becomes uncertain, stop the execution immediately with its own blocker. Uncertain provider billing stops further dispatch, not an automatic second attempt. [Window accounting and admission](../platform/spending-and-entitlements.md#window-accounting-and-admission) keeps unknown metering reserved and blocks further paid admission until reconciliation.

Before accepting a short action requiring a new turn, check available execution/spend authority using the existing bounded admission owner; do not knowingly consume an irreversible command when a known missing mandatory dependency can be reported before acceptance. Admission is not a guarantee against later provider failure. After acceptance, narration failure does not reroll mechanics or refund earned time. Preparation delay before dispatch does not create permission beyond the admitted action.

Manual pause settles earned time and retains the remainder. An in-flight provider result may be saved privately; it cannot complete the remaining action or clear manual pause. Pause after mechanics already completed can still allow the factual result to become readable, without starting anything else. Retry repeats only missing preparation/publication for the same execution; paid retry stays subject to operation limits. Duplicate timer/provider/outbox deliveries are idempotent. The event that observes both readiness conditions invokes the same publication owner, so neither completion ordering loses a wake.

#### Contract dependencies

| This claim | Relation | Governing claim | Why a change triggers review |
| --- | --- | --- | --- |
| Failure, pause and delivery | constrained-by | [Window accounting and admission](../platform/spending-and-entitlements.md#window-accounting-and-admission) | If unknown metering may be released or retried, this section's stop on a second paid dispatch during an accepted action would admit another provider call |

## Decisions with deadlines

The initial solo POC keeps indefinite decisions. The architecture also permits a separately configured real response window with an exact authored default reference. Start the deadline at atomic publication of valid options; it is not shortened by their generation latency. Hold fictional time throughout the window. A player response and timeout compete under the same lock using database time and one sealed decision identity. A valid timeout selects the default once, then runs its normal duration/rules. Invalid/stale default or missing permission leaves an explained hold. A thirty-second decision timeout plus a five-second action spends five seconds of accepted action time, not thirty-five seconds of fiction.

This remains owned by the bounded-autonomy feature. Do not enable defaults in the current mechanical campaign by importing the legacy narrative rehearsal deadline behavior.

One published two-choice invitation is a separate expiry, and only when the story owner enabled `decline-harmless-invitation.v1` before that offer was published. The pure `admitDelegatedDecision` reducer still seals an in-memory arrival and does not take the story lock. The campaign path is the one that can act. Publication stores one `campaign_delegated_offer` and a `campaign.delegated-decision.v1` notice only when the offer has two terminal actions and exactly one passes `isDeclineHarmlessInvitation`. The deadline is twenty real minutes on the database clock. Waiting adds no fictional seconds. `advanceDelegatedWithdrawal` admits the withdrawal through `admitCampaignActionInTransaction` under the story lock. The ordinary action executor then settles that action's own duration. A disposable SQL run of the harmless-invitation fixture, with the provider disabled, observed one settled execution, one receipt, public kind `action-settled`, `game_second` increased by 5, and zero storyteller outbox rows. A player choice that commits first consumes the capture, and the withdrawal does not run. Pause keeps the saved remaining milliseconds. Revoke, a stale wake, and a second tick do not add an execution. This proof calls those worker functions in-process, and one local Temporal worker delivered the same `campaign.delegated-decision.v1` notice and settled that one withdrawal. It is not a cluster or hosted relay. Every other decision stays open. The general timed-default extension remains planned.

### Contract dependencies

| This claim | Relation | Governing claim | Why a change triggers review |
| --- | --- | --- | --- |
| Decisions with deadlines | constrained-by | [First playable scope](../../product/gameplay/time-and-autonomy.md#first-playable-scope) | A general timed fallback stays outside this one withdrawal. A change to the product absence rule has to be checked against this expiry |

## Worked traces and acceptance checklist

These traces are legacy-realization fixture evidence and the acceptance checklist for the selected contract above; none is a default. All numbers below are fixture values. Sequential finite action, controls, interrupted work, restart/replay, bounded overlap and due-world interruption have focused offline evidence. The one preapproved withdrawal has a disposable SQL test and one local Temporal delivery. A hosted or cluster relay was not run. The general timed-default extension remains planned under bounded autonomy. None authorizes live spend or establishes human rhythm quality.

| Trace | Accepted terms and timing | Required evidence |
| --- | --- | --- |
| Tavern conversation | Pace 60 fictional seconds/real second. Three exchanges take 60, 120 and 30 fictional seconds | World advances by 210 fictional seconds; reading and generation latency add zero; each action has one receipt |
| Careful search, early prose | 1,800 fictional seconds at 360 fictional seconds/real second; preparation ready at real second 2 | At second 2 no result/effect is current; execution ends and next choices publish at second 5 |
| Same search, late prose | Same action; preparation ready at second 30 | Action ends at second 5; world remains at +1,800 while awaiting prose through second 30 |
| Generation failure/restart | Same accepted action and pending outcome; retry or worker redelivery | One random result and mechanical receipt; time neither repeats nor grows while blocked |
| Interrupted repair + conversation | Repair suspends at game second 10 with 3 points; dialogue spends 2 + 3 fictional seconds | World reaches game second 15, repair still has 3 points; explicit resume continues work there |
| Empty plan / untouched menu | Leave for a day before choosing; finish a finite wait with no successor | No idle advancement before/after the accepted interval and no extra event exposure |
| Quiet accepted plan | Wait then work, with an explicit horizon | Eligible accepted successor continues offline; terminal horizon/scene stops overshoot |
| Pause and speed change | Pause during an action, wait, resume at twice the rate | Same fictional duration/result; preserved earned fraction; early prose cannot unpause |
| Due interruption | A world rule becomes due before action completion | Ordered boundary stops incompatible execution; no premature reserved result or hidden lost event |
| Default-response extension | Published 30-second response window, authorized five-second default | Held deliberation; single selected command on expiry; ordinary five-second execution follows |
| Preapproved withdrawal | Published two-choice invitation, twenty real minutes, explicit withdrawal consent | Disposable SQL plus one local Temporal delivery: one settled withdrawal whose own duration is five fictional seconds, zero storyteller notices. A hosted relay was not run |
| Microbe / abstract entity | Explicit finite sensing/connection interval in content-defined units | Same clock/authority contract without a tavern, wallet or human calendar |

Trace artifacts need offer/execution/receipt/generation IDs, accepted terms, fictional-second interval, pace revision, time eligibility/hold transitions, pending versus committed result, publication state, and provider allocations. The structured QA catalogue should gain these cases as **planned** during implementation, then become available only when Chamber controls can reproduce them. Never relabel existing zero-time fixtures as evidence for timed decisions.