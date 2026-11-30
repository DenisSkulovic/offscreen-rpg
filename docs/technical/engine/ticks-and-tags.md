# Fictional-time and tag contracts

**Selected contract.** Fictional time is an exact fictional-second coordinate with explicit units. A fixed real-second scheduler step only paces how many eligible fictional seconds are earned; a calendar only labels the result. A tag is guidance or an annotation of an implemented rule. Neither a tag, a timer, nor a wait duration settles world truth, moves the clock, or grants progress. A pace change settles earned progress at the old rate first and never awards or removes fictional progress.

**Legacy realization.** Status: the fictional-second coordinate, exact arithmetic, and campaign-owned application clock are implemented. Activity receipts preserve monotonic game time across A → B → A. A scheduler step is one real second; it is not persisted or exposed as fictional authority. Tag correction remains pending. Creative settings still contain hard-coded `emphasis` and `surprises` enums and underspecified tags. Renaming those fields or moving those enums into a catalogue would not satisfy the tag contract.

**Source-reading route.** Earned-fiction arithmetic lives in `packages/game/src/time.ts` (`earnedGameSeconds`). The campaign projects one advancing clock from accepted execution in `packages/story-engine/src/campaign/clock.ts` (`projectCampaignClock`). Pace and hold controls settle before retargeting in `packages/story-engine/src/campaign/controls.ts`. Permission to advance fiction stays in [Permission to advance](chronology-and-activities.md#permission-to-advance). Calendar labels stay in [Calendars label accepted time](calendars-and-world-time.md#calendars-label-accepted-time).

**Negative (must remain false).** A tag, timer, read, or elapsed real interval independently grants progress or settles an outcome.

## What the arithmetic does not do

The fictional-second coordinate, the real-second scheduler, and the optional calendar stay three separate contracts. This page does not add overflow behavior or a new calendrical rule. A tag name does not move the clock. Paused or ineligible real seconds still contribute no fiction. A second settlement still must not grant the same reward again. Permission stays in [Permission to advance](chronology-and-activities.md#permission-to-advance). Calendar labels stay in [Calendars label accepted time](calendars-and-world-time.md#calendars-label-accepted-time).

## Fixed real-second scheduling and fictional time

The [product requirement](../../product/gameplay/time-and-autonomy.md) fixes one scheduler step to one real second. Speed is fictional seconds advanced per eligible real second, not a configurable scheduler period.

Keep canonical elapsed game time, admitted durations, cadence, and deadlines in a stable fictional coordinate with explicit units. In-game seconds are available without a calendar; choose exact subsecond representation for microscopic cases before implementation. The Storyteller proposes fictional effort or duration under the world and rule context, never real wait or tick count. Code validates the proposal and derives waiting from speed.

For remaining fictional duration D and speed S fictional seconds per tick, estimated active real seconds are D/S; a whole-tick display can use ceil(D/S). Rounding a display must not add fictional effort or push settlement through an earlier event. At a speed change, settle earned fictional progress at the old rate, preserve its fractional remainder, then derive the remaining wait at the new rate. Store fictional targets, not immutable real-tick completion targets. An example thirty-minute action at 360 fictional seconds per tick takes five real seconds; at 180 it takes ten, with the same fictional deadline and check boundaries.

Accepted-execution permission, pause, decision, and generation holds, no idle catch-up, exactly-once consequences, and early or late narration rules remain unchanged. Paused or ineligible real seconds contribute no fiction. A one-second scheduler step does not require a database write, RNG draw, model request, or background job every second; ordered boundary scheduling may batch elapsed time. Whole fictional seconds are the minimum admitted duration for the current POC; exact rational earned progress prevents speed changes from losing partial progress. Instant mode preserves the same fictional boundaries while removing wall waiting.

Keep three separate contracts:

- **Fiction:** elapsed game seconds, due game seconds, action duration, check cadence, and interruption boundaries.
- **Scheduling:** fictional seconds per fixed real second, real timestamp anchors, pause and hold state, and retained fractional fictional-second progress. Milliseconds are legitimate only for the player's wall wait.
- **Calendar and duration interpretation:** optional content-owned fixed units or date rules and an epoch. Custom months are not a fixed multiplier. Without a definition, display elapsed fictional seconds or content-defined units. Never infer an hour from species, prose, or an action name. [Calendars and world time](calendars-and-world-time.md) owns conversion; consequential seasons and deadlines are separate admitted world obligations.

Progression additionally requires accepted execution. No active commitment means no projection from elapsed wall time, even with an empty hold list. One-second countdown refreshes may display progress but grant no additional checks or time. See the committed-time contract for boundary caps and preparation latency.

Settle earned progress at the old rate before changing pace. Preserve the fractional remainder explicitly; repeated pause, resume, or speed changes must neither discard it nor earn it twice. Process due checks in deterministic order, stopping at the first interruption. A batch-size cap limits work per transaction, not the duration of fiction. Real response allowances remain real deadlines, separate from simulation targets.

This pre-POC codebase supports one current clock contract. Obsolete tick-named schemas and compatibility decoders are removed rather than carried forward; development databases may be reset. The fixed real-second scheduler remains distinct from the canonical fictional-second coordinate and optional calendar presentation.

**Observed implementation (not proof of product scope).** `earnedGameSeconds` in `packages/game/src/time.ts` implements the earned-progress arithmetic; `nextBoundaryGameSecond` in `packages/game/src/activities.ts` computes the next due boundary. Neither is authority over permission, which stays in [Permission to advance](chronology-and-activities.md#permission-to-advance). `projectCampaignClock` in `packages/story-engine/src/campaign/clock.ts` earns fiction only when the caller identifies a matching accepted activity or finite action and the clock is not held; otherwise state is `'held'` and `earnedGameSeconds` returns the stored progress unchanged. Activity controls in `packages/story-engine/src/campaign/controls.ts` call `settleActivity` before pace or pause changes and return conflict when catch-up still owes a batch (`catching-up`).

Supported mechanical formats are the current strict schemas in `packages/game/src/activities.ts` and `immediate-actions.ts`; version fields fence malformed or stale local data, not maintained backward compatibility. The next clock and identity slice replaces disposable prototype formats rather than maintaining older versions.

Pace data is `{kind: 'rate', fictionalSeconds, realSeconds}` or `{kind: 'instant'}`. Persist earned whole game seconds plus a reduced rational remainder (decimal integer strings), independently of the resolved-boundary cursor. Integer arithmetic preserves that remainder across any supported rate changes. If a control encounters a backlog beyond one batch, commit that batch, continue catch-up, and return a conflict or refresh instead of acknowledging an unapplied control. No speed change can discard that backlog or grant completion effects ahead of it. Only an actual interruption discards earned progress beyond its boundary. Real scheduler wakes may be capped for platform timer limits without capping fictional duration.

### Existing narrative rehearsal adapter (legacy narrative-only path)

Transferred from the former product adapter section (PD02 frozen transfer); current product scope is [First playable scope](../../product/gameplay/time-and-autonomy.md#first-playable-scope). The technical owner retains the dated adapter evidence.

- The legacy narrative-only rehearsal maps a proposed interval to **twenty real seconds** and leaves immediate conversation at **zero** duration.
- Source: `packages/story-engine/src/storyteller/runtime.ts` (`options.realDurationMs ?? (() => 20000)`) and `packages/story-engine/src/storyteller/saved-generation-publish.ts` (`options.realDurationMs ?? (() => 20_000)`). Both default the injected `realDurationMs` callback to 20,000 ms. A composition can inject a shorter wait (tests do). The callback establishes only that the adapter and its injection point exist; it is not evidence that the default is applied for every runtime path.
- It is a wall-clock wait for the narrative rehearsal. It is **not** canonical time, is **not** converted into fictional seconds, and is **not** added to the mechanical campaign clock. A committed-time feature must not stack this timer on top of the mechanical clock, and a mechanical campaign must not inherit its default (see also [Decisions with deadlines](chronology-and-activities.md#decisions-with-deadlines)).
- It is an isolated existing adapter, not the target time policy for mechanical campaigns.

## Tag definitions and applications

A tag definition has a namespaced identity, revision, display label, description, supported target scopes, and explicit semantics. A tag application identifies its target and captures the definition revision plus any validated value. Definitions and applications are separate: the meaning of a tag is not the identity of the entity carrying it.

Supported scopes are architectural target kinds, such as storyteller, character, location, and activity. They are not a closed list of story themes. The POC editor may initially expose storyteller scope while the contract keeps scope explicit. A saved preset carries definition snapshots and applications; changing a catalogue later cannot alter an existing campaign.

There are two authority classes:

- **Narrative guidance:** meaning, task applicability, and optional values supplied to the relevant storyteller task. It can express tone, interests, rhythm, or preferences. Custom definitions are allowed within input budgets. The name or description does not mutate world state.
- **Mechanical annotation:** a reference to an implemented, versioned rule with a validated parameter schema and declared applicable targets. Unsupported references are rejected. A custom narrative tag cannot promote itself into this class or acquire tool permissions.

Parameter shape belongs to a definition, not to global fields such as `surprises`. A definition may be valueless, textual, numeric, or a declared choice. Numeric ranges, units, and choices must be explicitly defined where applicable. Do not implement every possible parameter editor merely to claim extensibility; unsupported shapes remain unavailable rather than being coerced into strings.

Catalogue and private custom definitions use the same application contract. Editing a definition creates a revision; revising catalogue content privately creates a private definition. Store the full accepted snapshot. Reject duplicate applications, unsupported scopes, malformed parameters, and declared incompatibilities. Conflict groups belong to definitions. Arbitrary semantic contradictions in free text cannot be proven absent by a validator.

Preset defaults and explicit campaign overrides must have a stated merge rule: overrides replace matching definition applications, removals suppress inherited applications, and unrelated applications coexist. Applying a preset shows the resulting effective configuration before saving. It does not replace clocks, permissions, or established facts implicitly.

## Context compilation and authority

Compile only definitions applicable to the task and target. Preserve their identity, revision, and meaning in the captured task context. Application invariants, supported rules, and authoritative state outrank narrative preferences. Tags never select executable functions by their names. Tool availability remains application-owned.

A preference for fewer disruptions is guidance to the DM. It is not automatically an encounter probability. A mechanical probability policy is separate, explicit content with an implemented rule. This distinction must appear in the editor; a text preference cannot be labelled as a working encounter-frequency control.

## Acceptance traces

These are design requirements and examples, not implemented behavior or automated proof.

- **Human routine:** authored calendar presentation may call an interval five hours; its plan and receipts use exact fictional seconds.
- **Microbe:** short environmental cycles use the same fictional-second contract with no mandatory calendar or wallet.
- **Distributed consciousness:** long or parallel fictional processes do not imply a human time scale or one model call per scheduler step.
- **Mid-story tone change:** revised narrative applications affect newly admitted task context without changing committed facts, pending rolls, or captured tasks.
- **Custom tag:** its scoped meaning reaches the intended task; unknown mechanical semantics cannot change effects.

The fictional-time slice changes persistence, admission, arithmetic, context, and UI coherently. Pure arithmetic checks do not certify the connected application flow. The tag acceptance traces remain design requirements, not implemented behavior.