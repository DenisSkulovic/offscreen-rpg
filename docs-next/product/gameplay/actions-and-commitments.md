# Actions and commitments | intention to continuation

**How does a player choice become durable story fact—and what may continue without another model call?** The selected flow has four steps: the player is **offered** an intention, the application **admits** a valid choice as work, the work yields a **committed outcome**, and only then does **narration** report it. Each step has one owner and none can be skipped: prose cannot admit work, and an offer cannot commit an outcome. Prepared local routines and a dormant Storyteller are selected behavior for that flow (see [Prepared local life](#prepared-local-life-while-the-storyteller-is-dormant)); this page does not claim they are delivered.

Accepted fictional commitments belong to story state, not to a particular worker lease. When a published scene is forked, already-earned progress and unresolved admitted plans, offers, and obligations at that scene remain meaningful in the child, while new execution identities are created for the child. Parent provider attempts, jobs, and external side effects are never copied as fictional state. Exact fork and history rules live in [Committed history and independent forks](continuity.md#committed-history-and-independent-forks).

**Owns:** how player intentions become accepted work, durable activity history, and what may continue without fresh inference.  
**Companions:** [rules](rules.md), [time and autonomy](time-and-autonomy.md), [concepts](../foundations/concepts.md).  
**Technical:** [solo gameplay](../../technical/engine/authority-and-transitions.md), [rules and activities](../../technical/engine/mechanics-and-capabilities.md#prepared-local-opportunities).

```mermaid
flowchart LR
  Offer[Offer / intention menu] --> Decision[Player decision]
  Decision --> Admission[Admission as work]
  Admission --> Commit[Committed outcome]
  Commit --> Report[Narration / report]
  Offer -.->|no clock| Time[Time advances only after admission]
  Admission --> Time
```

| Step | Meaning | Must not |
| --- | --- | --- |
| Offer | Permission to choose among authored intentions | Advance fictional time or write outcomes |
| Admission | Application accepts valid intention into work | Be performed by narration alone |
| Committed outcome | Recorded result the game will honor | Be granted again on retry or reload |
| Report | Prose, summary, or notification of what was already committed | Change or substitute for the commit |

## Stable meanings

An **offer** is permission to choose. It is not accepted work. A **player decision** selects one authored intention. It does not write the outcome. **Admission** is the application's acceptance of a valid intention into work. Narration does not admit an effect. For clock-enabled play, **work time** is the fictional duration of admitted work; when the clock may advance, and how pace settles intervals, are owned by [Time and autonomy](time-and-autonomy.md)—especially [Pace](time-and-autonomy.md#pace). A **committed effect** is a result the application has recorded. A later sentence cannot grant it again or take it back. A **retry** repeats a player choice only when the previous attempt did not commit. A reload is not a retry.

**Opportunity versus permission.** An offer, a reusable activity menu, or a prepared opportunity is an *opportunity*: it names what the player may choose. Permission to advance time or change the world exists only for an admitted choice, one admitted interval at a time. Having been offered an action once never authorizes the same or a later action, and no work runs without an admitted interval. A **committed outcome** is distinct from a **report** of it: the commit is the recorded result; narration, a summary, or a notification only reports what was committed, and a late or missing report does not change the result.

**Normal example.** The player accepts a walk, leaves, and the walk finishes at its admitted duration; the report describes a journey the game already recorded.

**Adverse example.** A sentence that says the character was paid does not move the clock or grant the coins. **An offered activity does not advance time**—only admitted work does, as [Pace](time-and-autonomy.md#pace) requires.

These meanings add no new action or consent right.

## One generic progression flow

Walking, noticing a tower, making an agreement, spending an afternoon, and meeting a stranger can all become moments in the same chronology. The product does not require a dedicated software system for each verb. No chapters, literary boundaries, or fixed turn durations are implied.

The Storyteller prepares a **turn**; the player receives narration and, when interaction is needed, a **decision point**. Multiple turns can share a scene. In clock-enabled play, selected actions consume declared fictional time; reading and model processing do not. The future narrative-only clockless target does not alter existing mechanical admission.

## From intention to continuation

The sequence is **offered intention → admission → committed outcome → narration**. The Storyteller receives the current situation, relevant memories, character capabilities, campaign settings, and a bounded selection of canonical material—not an entire setting dump. It offers contextual intentions and can prepare reusable local activities. An offer, including a reusable activity menu, is permission to choose. It does not advance fictional time. For clock-enabled play, time moves when the player accepts an action, an activity, or an eligible entry in an accepted plan, as [Pace](time-and-autonomy.md#pace) requires—not when an intention merely appears on screen.

Supported rules adjudicate a selected attempt and commit checks and effects; narration follows only when accepted policy calls for it. Timed activities resolve at meaningful game-time boundaries, not through one unconstrained prose prediction.

Player input expresses an **intention**; it does not directly supply resulting world changes. Neither repeated clicks nor reloading may produce free rerolls, duplicate actions, or endless regeneration of suggestions.

**Adverse examples.** A restart or repeated click **must not apply the same outcome twice** when the first attempt already committed. A planned arrival is not a completed journey; changing course may invalidate a prepared encounter on the abandoned route.

## Activity history and resumption

**Activity history** is durable game history for admitted work—not a disposable timer slot or a single summary line after the player looks away. Each commitment has an **exact identity** in story state: resumption continues **the same commitment**, not a fresh duplicate with the same label.

Lifecycle changes append **typed, ordered events**: start, pause, switch, resume, block, interrupt, complete, abandon, and rule-defined failure. Command handling is **idempotent**: duplicate submissions must not duplicate effects or events. Players can **inspect completion** and prior phases after work leaves the active view; the record stays legible.

**Earned progress** already committed before an interruption, pause, or switch remains unless explicit player intent or a rule the package actually supports says otherwise. **Interruption** may block further ticks while retaining what was already committed. Starting different work should suspend conflicting activity rather than erase earned progress. Abandonment, decay, or lost progress require explicit supported abandonment or world rules—never generic lifecycle invention.

**Later resumption** must preserve earned progress, **recheck current prerequisites**, and **reacquire named capacity** where the pinned rules require it. Applicability and capacity rules live in [rules](rules.md#resumption-hidden-rolls-and-private-fact-transitions); this section owns the commitment-facing lifecycle contract. The current runtime retains work across interruptions but does not yet enforce every capacity and lifecycle rule named here; [persistence and known limits](../../technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits) records those gaps as observed limits, not as waived product requirements.

Roll semantics, redaction, and the public roll log remain in [Visible rolls and activity history](rules.md#visible-rolls-and-activity-history).

**Normal example.** The player pauses a long repair, plays through a scene, and later resumes the same admitted repair with prior progress intact after prerequisites still hold.

**Adverse example.** Resuming work **must not start a different commitment** with the same displayed label, discarding earned progress or bypassing capacity the rules require. A duplicate submit on resume must not apply settlement twice.

Unfinished commitments are durable life: see also [rules](rules.md#selected-dd-subset) for how long-running work earns rule-defined progress at tick boundaries.

## Prepared local life while the Storyteller is dormant

Selected product behavior for quiet situations, not delivery: [Prepared local opportunities](../../technical/engine/mechanics-and-capabilities.md#prepared-local-opportunities) records the bounded solo realization and the limits that remain later work.

**What is prepared.** On establishing a relevant situation, the Storyteller can prepare a bounded set of opportunities (fish, tavern, rumors, rest). It authors the available intentions for that situation. The game validates supported rules, targets, outcomes, eligibility, and wake conditions. The engine may filter or reject an authored choice whose conditions fail. It never substitutes its own choice or expands the menu: owning an apple does not add “Eat apple.”

**What the player can do without inference.** Within a still-authorized quiet situation, the player may discover, select, repeat, or switch among the still-valid prepared activities with no further model call. Each new interactive scene establishes its choices explicitly; earlier local activities do not reappear merely because an encounter resolved.

**What may result.** A known activity can end quietly, produce bounded mechanical results, continue accepted work, or request narration under configured policies. Wakes are bounded and deduplicated, not model polling. **No event is also a valid result.** Routine chitchat does not promise fresh bespoke dialogue, and repeated rumor gathering cannot manufacture unlimited novel lore for free.

## Storyteller-directed pace

The game must support both rapid narration→choice sequences and hours-long accepted activities while the player is elsewhere. An activity that was only offered does not continue in the player's absence. They are not a compulsory alternating cycle. Scene resolution does not automatically return to activities; activity completion does not automatically request a scene.

How long admitted work runs, how partial progress accrues, and when intervals boundary-settle belong to [Time and autonomy](time-and-autonomy.md). Clock-enabled brief dialogue, observation, and combat actions still have explicit time costs under that owner; menu navigation consumes no fictional time.

## What the game remembers (commitment view)

At the commitment layer, three ideas stay distinct:

- **History:** what actually happened to admitted work and committed outcomes.
- **Current situation:** whereabouts, conditions, relationships, capabilities, and what the player may still choose among.
- **Pending continuation:** what might happen next and under what circumstances.

An authored start assembles only content actually present: an abstract consciousness does not acquire a humanoid body, inventory, map, or job merely because another start uses them. Starting a campaign makes an independent pinned copy of campaign-owned material.

**Exact committed history**, versioned publication, and fork boundaries are owned by [Continuity](continuity.md#committed-history-and-independent-forks)—this section states only how commitments participate in memory, not how records are stored.

## Judgment, chance and possessions

Whether an action succeeds and whether an interesting encounter occurs are **different questions**. Not every mundane action needs a roll. When a roll determines something, its result constrains the story rather than being ignored or rerolled. Die faces, advantage, redaction, and no-reroll rules are in [rules](rules.md#visible-rolls-and-activity-history).

**Possessions and exchanges**—significant object identity, quantities that matter for choices, bargains, and settlement without duplicate grants on retry—are owned by [Possessions and exchanges](possessions-and-exchanges.md). Here: only **committed, application-validated effects** may change holdings; descriptive prose does not.

**Adverse example.** An impossible action cannot become possible through a lucky roll. A narrative bargain does not move coins until admitted mechanics commit the transfer.

## Keeping inference affordable

Prepare a short stretch after an intention is selected rather than generating every possible future. Waiting, publishing a valid scheduled update, and applying an agreed change do not require another model call. If generation is unavailable or budget exhausted, use only still-valid prepared content or a supported fallback—**do not invent progress or silently exceed the budget**. Affordability is a product constraint on what the game may promise, not a chosen controller: this page selects no budget mechanism, model routing, or cost meter.

## Open / deferred product policy

Agency between offered decisions (free-intent paths, changing course mid-activity, GM07-style delegated decisions) remains explicitly unsettled where not accepted elsewhere. Free-form intention admission stays deferred future design ([historical free-intent study](https://github.com/DenisSkulovic/offscreen-rpg/blob/34e2b4fd8d9d9967e13311da3a938460b1a02244/work/designs/open/free-intent/free-intent-future.md)); predictive preparation must not become causal world change without an accepted fence ([historical prediction-fence study](https://github.com/DenisSkulovic/offscreen-rpg/blob/34e2b4fd8d9d9967e13311da3a938460b1a02244/work/designs/open/prediction-fences/prediction-dependency-fences.md)). Do not treat program drafts as silent acceptance.