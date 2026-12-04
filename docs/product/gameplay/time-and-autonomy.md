# Time and autonomy

**When does fictional time move, what may continue while you are away, and what never advances without your acceptance?** This article is the single timing owner: admitted fictional duration, pace as presentation of accepted work, real-time response deadlines, ordered settlement at boundaries, pause and resume, and the narrow observed repeat and fallback cases. [Gameplay rules](rules.md#campaign-configuration) owns which campaigns admit precise clock participation; [Actions and commitments](actions-and-commitments.md) owns intention, admission, and activity lifecycle; [Space and movement](space-and-movement.md) owns location truth and admitted transitions—route estimates here, not geometry.

Precise **clock participation** and **pace** are independent dimensions. A story may run with rich chronology and no precise executable clock; that is a legitimate intended experience, not a degraded mode. When clock-enabled rules apply, they stay exact: only accepted permission advances fiction, page and model latency are not fictional time, each admitted action carries a declared duration, boundaries settle in order with the same costs and dice, productive progress stays separate from elapsed duration, cadence remains meaningful, rate changes preserve partial progress, and arrival or reward waits for real completion. Immediate resolution does not relax those rules—it still commits the full admitted fictional span and its ordered consequences. Optional precise time in the product target is an aim for future supported configurations; it does not waive any current clock-enabled admission requirement, and present APIs do not introduce clockless or selective-timing variants through documentation alone.

```mermaid
flowchart TB
  subgraph permission [Permission to advance]
    Accept[Accepted action, activity, or plan entry]
  end
  subgraph clocks [Separate contracts]
    Fiction[Fictional-second position]
    Player[Real-time response deadline]
    Wall[Presentation pace]
  end
  Accept --> Fiction
  Fiction --> Settle[Ordered boundary settlement]
  Wall -.->|maps wait only| Fiction
  Player -.->|holds fiction during choice| Fiction
```

| Concern | Owner on this page | Route elsewhere |
| --- | --- | --- |
| Activity admission and typed lifecycle | Timing of admitted intervals only | [Activity history and resumption](actions-and-commitments.md#activity-history-and-resumption) |
| Where characters are and how they move | Travel duration and progress estimates | [Space and movement](space-and-movement.md#space-movement-and-maps) |
| Mechanical package and clock pin | Boundary statement | [Campaign configuration](rules.md#campaign-configuration) |
| Committed time implementation | Evidence scope | [Chronology and activities](../../technical/engine/chronology-and-activities.md) |

Where a mechanical clock is active, fictional time moves only by **permission to advance**: an accepted action, activity, or eligible entry in an accepted, captured plan. The world then follows its admitted clock with ordered consequences while the player controls pace and pause. Provider queues, browser refreshes, and narration preparation consume no fictional seconds. Bootstrapping or restoring a first scene does not invent elapsed world time because infrastructure took wall seconds. Forking from an historical scene reanchors from that scene’s admitted fictional clock and commitments on the new branch, not from the parent branch’s scheduler identities or leases.

**Owns:** when fictional time advances and what absence means for the player.

**Technical:** [committed time](../../technical/engine/chronology-and-activities.md), [ticks and tags](../../technical/engine/ticks-and-tags.md), [calendars](../../technical/engine/calendars-and-world-time.md).

**Explore:** [pace](#pace) · [clock and narration](#clock-consequences-and-narration) · [calendars](#calendars-seasons-and-story-deadlines) · [travel](#travel-duration-and-progress) · [absence](#response-windows-and-absence) · [pause](#pause-and-resume) · [notifications](#notifications-and-reliability).

In the **selected product target**, deliberate time investment remains a configurable experience, not a universal mandate—the owner clarified that direction on 2026-09-19. In **current realization**, the scheduler step length and its mapping from speed to fictional seconds are implementation fixtures owned by [ticks and tags](../../technical/engine/ticks-and-tags.md); they describe how eligible wall time earns fiction, not a player-facing definition of what “one tick” means in every story. The Storyteller proposes fictional effort and duration; the engine validates admission and derives real waiting from the captured pace. Canonical durations, horizons, and deadlines use explicit fictional seconds. Calendars, human day names, and festival labels are optional projections atop that coordinate.

Every clock-enabled mechanical offer declares its time semantics before acceptance. Conversation, observation, and combat attempts still consume admitted fictional duration even when choices appear in quick succession. Extended activities declare progress rules and cadences; productive work can earn contribution at boundaries, while a literal wait needs no contribution check. Different checks may be due at different boundaries. The runtime may batch quiet intervals or wake at the next meaningful boundary without requiring a model call each wall second. The [committed-time contract](../../technical/engine/chronology-and-activities.md) records which slices of this target are source-observed, which have named offline tests, and which remain unproved; that record is evidence, not runtime certification.

**Adverse example.** Elapsed wall time or an open browser tab does not earn productive contribution at a boundary; only the admitted check contract at that boundary may do so.

## Pace

For clock-enabled play, pace translates accepted work into waiting; it never rerolls outcomes or rewrites admitted effects. Faster play, instant resolution, a changed playback speed, and a resumed story all preserve the same costs, dice, and decision boundaries. A due world boundary is processed in order before fiction passes it. Time advances only through an accepted action, activity, or eligible plan entry. Encountering something at a boundary and succeeding at something remain distinct; nonproductive boundaries do not mint idle progression. With no accepted execution, the clock stays still even if the tab stays open or the player returns days later. Menus and reusable activity lists offer possibilities, not permission; only an explicit wait, rest, observe, or similar accepted choice can authorize progression the engine would not invent. The execution gate is [Permission to advance](../../technical/engine/chronology-and-activities.md#permission-to-advance).

During an accepted quiet interval, fiction can continue without fresh narration and with the browser closed, up to the accepted limit or the first stopping boundary. When a chain ends without a permitted successor, time stops. Manual pause, a required decision, and a blocking system failure each stop the affected execution on their own terms. Life in the world can span real months through successive finite commitments without a compulsory ending—but each span needs its own admission, not implied standing consent to risk, spend, or choice.

Players deserve intelligible expectations for fictional duration and real wait before acceptance. Estimates assume the situation stays as captured; an interruption replaces the old forecast with the new facts. Calendar-based pace presets require an explicit content mapping; they never imply Earth hours by default. Instant play removes wall waiting but still commits declared fictional duration and ordered settlement. Response deadlines are **real-time allowances** for the player, separate from fictional due dates; the [clock and speed contract](../../technical/storyteller/versioned-settings.md) owns rescheduling of captured pace revisions.

Contribution processes advance only the exact clock position. At a productive boundary, a captured check earns progress or not; a failed, check-only, or interrupted boundary may consume fiction without increasing productive progress, and pace changes cannot manufacture a reward. Displayed completion hints recalculate from current progress and plausible future checks; they are not promises or hidden deadlines. Changing pace must explain what happens to an in-flight wait or an imminent player deadline; the application must not quietly shift a response window while someone is mid-decision. Faster play can mean more generation per real hour, which spending controls must respect.

Eligibility and schedule semantics constrain opportunities without turning every story into a scheduling product. A goal may expire at one boundary; an activity may admit starts only inside recurring phases; a process may require sustained rate; a contract may expect attendance in named intervals. These meanings differ even when prose calls them all “schedules.” Only supported declarative terms over the campaign clock and optional calendar projection are admissible. The Storyteller may propose terms during setup; application validation admits them, and deterministic code enforces them at start and change boundaries. Prose such as “during daylight” explains until it references an admitted phase definition. The initial rule families stay small: one-time availability, recurring windows over a defined cycle, exact obligations on the world clock, and process cadence or rate requirements. Each rule states whether it applies at start only or continuously, and what closure means—reject start, pause, interrupt, expire, or mark missed. Unknown calendar semantics, arbitrary predicates, and executable model-authored schedules fail admission rather than defaulting to Earth rhythms.

**Normal example.** Switching to instant pace finishes wall waiting quickly but still runs the same ordered checks and consumes the same declared fictional duration before settlement.

## Clock, consequences and narration

Three pipelines stay separate: the fictional-second position advancing under permission, supported rules reaching their next boundary, and the Storyteller producing interpretation or prose when policy requires it. During a permitted routine, code may apply a known outcome and schedule the next boundary without a model call. Conditions that need judgment may request the Storyteller. Neither a UI refresh nor an ordinary state update obliges narration, a notification, or a new choice screen.

A plot beat scheduled on a fictional date follows the game clock; its estimated real arrival shifts when pace changes or the story pauses. A reply allowance for the player is a different contract. Label those expectations distinctly—a fantasy month name does not set wall-clock wait.

Pace maps only accepted execution to fictional seconds. Pause, decision holds, and absence of commitment halt advancement. Rate changes preserve earned progress, including fractional fictional seconds not yet rounded into a whole boundary. Scheduling the next meaningful boundary avoids compulsory per-second writes or provider calls; a duration estimate displayed in the UI does not prove movement, earned resources, or completion, and refreshing the page does not fabricate fictional elapsed time.

Choosing precedes performing and presenting. Reading options costs no fiction. Model latency is not fiction. If a chosen action admits five seconds of fiction at the captured pace while safe preparation takes thirty wall seconds, the action still consumes only its declared fictional duration; its countdown may complete while the screen still says narration is preparing. If prose is ready in two seconds, outcomes and next options stay private until the action’s execution boundary is satisfied. Safe overlapping preparation exists only under the narrow technical contract; activities with intervening mechanical outcomes may need to finish before consequence generation starts.

A supported rest interval can approach its next needs check while the screen stays unchanged; the check may yield a routine consequence or require a decision. That pattern is illustrative—it does not establish a universal hunger meter or mandate a subsystem per activity. Arbitrary model-invented routines still need a supported resolution policy or fresh interpretation; quiet presentation settings alone cannot make unsupported life free.

## Calendars, seasons and story deadlines

Calendar detail is a per-campaign choice. A story may track only elapsed cycles, a simple day count such as “Day 47,” or a named calendar with custom month lengths and eras. None requires a twenty-four-hour day, an Earth year, astronomical simulation, or a planetary model. Where “day” or “month” affects an accepted action, its definition must be admitted; prose alone cannot mint executable units. Calendar labels describe simulation positions; pace changes only the real wait to reach them.

Displaying a winter date does not automatically freeze rivers or shrink harvests. A supported scheduled transition may establish season conditions, alter route eligibility, or request a controlling scene. The same machinery can schedule festivals, sieges, or approaching catastrophes. Stories that need no seasonal effects pay no maintenance for them. Irregular seasons may follow explicit story conditions or one-off transitions without annual repetition.

A firm promise such as “the invasion begins in two months” needs a recorded origin, calendar interpretation, and due simulation position—two calendar months need not equal sixty days. Prophecy, rumor, or an unreliable narrator may stay uncertain; uncertainty must not silently become an exact countdown unless admitted. Known deadlines may be visible; hidden developments keep their information boundary.

Story deadlines consume deliberate fictional time. Reading, manual pause, and model latency do not eat preparation periods; accepted dialogue, travel, and training do. Finishing a long activity cannot jump past a due world event. A future date alone never starts the clock or picks a waiting activity for the player. Real-world promotional expirations remain outside the solo timing design. The [calendar and scheduled-world contract](../../technical/engine/calendars-and-world-time.md) implements ordinal or simple custom dates plus consequential scheduled boundaries; full climate simulation and arbitrary calendar programs are not prerequisites for the first playable target.

## Travel duration and progress

Travel expectations ground in established spatial facts, movement conditions, and character capabilities—not a fresh unconstrained estimate in each passage. Fictional travel duration and the player’s real wait stay separate quantities: presentation pace does not rewrite world distances or movement rules. Spatial truth, scene staging, and admitted transitions are owned by [Space and movement](space-and-movement.md#space-movement-and-maps); this section retains only timing, progress, and interruption semantics for journeys.

Interruptions must preserve authoritative progress and re-establish the situation consistently for every affected character. Elapsed duration is not universally proportional to map distance; routes may include stationary waits, varying terrain, or discrete transitions such as a portal. Initial movement and progress rules remain to be designed; straight-line interpolation for a map marker is not a product default. Paused real time must not create fictional travel progress, and estimates must not be treated as proof of arrival.

**Adverse example.** A paused journey does not advance toward arrival; presentation hold and manual pause both stop permission to advance until resume or an admitted interruption contract applies.

## Response windows and absence

Absence does not create a new decision. Without an accepted commitment, fiction does not advance while the player is away—unsupported silent “life” that invents progress remains out of scope. Running a story with the browser closed is part of the target when work was already admitted: ordinary waiting should not require repeated model calls, quiet intervals may surface as a single report, and long absence or exhausted budget needs an explained stop rather than fabricated advancement.

**Adverse example.** Closing the browser does not authorize a new choice, standing spend, or silent selection of the character’s next activity; only previously admitted finite work may continue under its captured contract.

Distinguish holding a scene briefly for a choice from explicitly pausing the story. Whether fictional danger continues during a response window must be stated, not smuggled—“ten minutes to respond” cannot secretly mean two. A development may request a response by a visible deadline under a supported policy. That countdown begins when valid options are published, never when generation starts. In the solo design, fiction remains held during deliberation. Expiry may select only a pre-authorized default and then run that default’s ordinary time and cost contract once; it cannot grant the action’s full result retroactively. Without an eligible default, retain the hold. The first playable milestone keeps indefinite decisions for the general case; timed default selection beyond narrow admitted cases remains a separate autonomy phase.

## Routine execution and event escalation

Where routine execution is admitted, progress proceeds through code—including applicable checks, bounded effects, completion, and permitted transitions. Deterministic advance and pure waits need no gratuitous dice. Mechanical settlement does not require generation; an explicit accepted follow-up may still request narration or a scene at completion or a milestone. Quiet configurations use factual summaries. Opening the page or polling progress must not implicitly request generation.

For example, rest followed by patrol can proceed without inference once both entries have supported, accepted mechanics. A patrol contract may cover routine outcomes and known costs within a declared area and risk envelope. It cannot settle arbitrary villains, invent permanent NPCs, or resolve unknown tactics without a supported rule or Storyteller interpretation. A check that nominates an unusual development may request a scene; it does not by itself invent that development’s facts.

**Occurrence** policy is separate from productivity and from writing style. Supported checks, meaningful state changes, or admitted plot leads may nominate developments. Selection weighs relevance, repetition and cooldown, pending events, and allowed generation cost. No model call is needed merely to ask whether a model call is needed. Increasing clock speed or polling frequency must not add random opportunities; restarting the same routine must not reset event exposure or bypass a cooldown. No event is a valid outcome—a surprise quota would turn quiet life into compulsory drama.

Before handing off to interpretation, commit resolved effort and costs and stop incompatible progress at the event boundary. When generation is unavailable, hold visibly or apply only an already admitted safe rule; do not narrate committed hazards away. An optional, not-yet-established story opportunity may be declined without undoing facts, but committed dangers cannot be dropped because generation is inconvenient. Broader continuing-danger and group policies await separate design; they are not inferred from player count.

## Bounded plans for absence

Companion-like continuous life after a finite commitment ends is a **target**, not an automatic right. It requires separately selected standing permission with explicit risk, spend, and response limits—not implied consent when the browser closes.

The full absence queue described in historical planning remains **proposed**, not selected product law. Canonical minimum: an unanswered decision stays open, and fiction does not advance without acceptance. Unsupported behavior includes a model that silently chooses the character’s next life while the player is away. No unbounded actor or provider authority follows from deferred queue semantics.

**One quiet repeated watch** is evidenced as a narrow fixture identity, not a general standing-life promise. Application code admits at most three identical quiet `clock-wait.v1` iterations on an existing accepted plan, with a hard fictional horizon, using comparators over repeatable unbounded quiet waits—not a second autonomy engine. Plan state lives on the campaign row as `acceptedActivityPlan` JSON; successor advancement and owner-bound cancel live in application campaign modules. Disposable proof at `ec73a535` exercised horizon, cancel, obligation block, rejection of a fourth iteration, idle stories accruing no time, and `cancel-pending` behavior in `tools/api-integration/legacy-engine-tests/gm03-quiet-repeat.live.test.mjs` (relocated test source; original receipt predates relocation) (reported 6/6 PASS in repository notes). That run does not certify altered mid-plan entries, non-quiet effects, changed offers, stale cancel revisions, or an active decision hold. The technical slice is [One quiet repeated watch](../../technical/engine/authority-and-transitions.md#one-quiet-repeated-watch). Productive routines, check settlement, resource revalidation on each start, combat or social standing life, and full queue semantics remain design direction only. Restoring or extending that fixture is not part of this article; the named test file and revision are historical evidence only.

The **proposed queue** is a small sequence of intentions over supported activities, with an explicit horizon or terminal condition and risk or resource limits. Entries are conditional instructions, not promises that future prerequisites will hold. Admission of each next entry rechecks the then-current actor, location, resources, capacity, and unresolved decisions. Waiting entries claim no future resources by default. Unsupported or blocked entries stop with a reason unless the player explicitly chose a supported skip or fallback. An interactive event suspends incompatible queued transitions; the next activity cannot start behind an unresolved fight. After resolution, revalidate remaining intentions and resume only when captured policy permits. Queue completion follows accepted policy—it cannot silently invent a new agenda or begin an idle-time allowance. Maximum unattended horizon, reporting, response permissions, and spending permissions stay separate concerns.

## Pause and resume

Pause is the player’s control over permission to advance. Explicit pause stops progression and decision countdowns within its declared scope. Nothing may advance the story behind pause: a generation already in flight must not publish a consequence that moves fiction past a paused story. Resume restores the situation and leaves the remaining opportunity to respond. Paused time never counts as a missed decision.

The player can always see why time is not moving, including when a pause request is still being processed. Distinguish manual pause from a hold because generation failed, allowance ran out, or no permitted default exists. Fixing a system problem must not silently undo the player’s pause. Retry continues the unresolved situation and does not repeat an outcome that already committed.

A solo story may grant pause to its player. Shared pause, response-window duration, whether fiction continues during a window, and permitted defaults are four separate policies—do not derive them all from player count or one multiplayer flag. A campaign exposes a supported combination at entry; arbitrary combinations are not necessarily coherent. Changing policy must not retroactively shorten an already published response opportunity. Large-world local holds and simultaneous scenes remain outside the first release; shared pause, deadline, default, and continuing-danger matrices stay **deferred**, not inferred from headcount.

## Notifications and reliability

Notifications report an actual development or an available decision; they are not authoritative truth. Delivery may be late or fail; the current story view wins. Following an old notification should show what happened and what is possible now.

Scheduling must survive service restarts. Multiple devices, duplicate deliveries, or a choice arriving near its deadline must still yield one coherent result. Quiet hours and notification preferences control contact; reducing autonomy or pausing the story requires a separate explicit choice, not a hidden side effect of muting pings.

## First playable scope

The immediate solo [first playable target](../foundations/vision.md#first-playable-target) is narrative-only; a precise clock and timed activities are not required. The subsequent selected timed/mechanical solo oracle, [Harbor and return](acceptance-scenarios.md#first-solo-acceptance-walkthrough--harbor-and-return), must support real wait, immediate continuation, manual pause and resume, and continuation of already accepted work without an open browser. An unanswered decision stays open until the player returns; waiting out a window does not add fictional time. An admitted two-day journey at 1:1 pace completes once when uninterrupted—it demonstrates exact clock settlement, not standing consent for open-ended autonomous life.

**Timed fallback.** A general timed fallback remains proposed or blocked. One narrower case is fixture-tested: if the owner enabled `decline-harmless-invitation.v1` before a two-action invitation was published, and twenty real minutes pass with no player choice, the server may admit that preapproved withdrawal and settle only that action’s own duration. Any other unanswered decision stays open. Evidence limits and worker paths are recorded in [Decisions with deadlines](../../technical/engine/chronology-and-activities.md#decisions-with-deadlines); that section describes observed implementation, not certification of every deployment.

**Legacy narrative-only rehearsal** uses an isolated wall-clock adapter, not the mechanical campaign clock. Its constants, injection points, and the rule that committed-time features must **never stack a second timer** on the mechanical clock are owned by [Existing narrative rehearsal adapter (legacy narrative-only path)](../../technical/engine/ticks-and-tags.md#existing-narrative-rehearsal-adapter-legacy-narrative-only-path). Twenty seconds of wall wait in that path is not a universal game tick.

**Not required even for the subsequent timed solo proof:** shared decision deadlines and group pause permissions, elaborate per-player calendars, catch-up modes, and broad compatibility or reconfiguration programs. The small party remains a later aspiration, not a cancelled design and not an implemented one.

## Mechanical activities

Scoped examples clarify cadence without mandating a model each tick. Five game hours of work may produce five hourly checks and earned outcomes; twenty game hours of travel may produce twenty encounter checks, all quiet. Those checks run in code without hourly inference. Activity cadence is a rule and content choice, not a universal tick for conversation or combat. See [game rules](rules.md) and [segment execution](../../technical/engine/mechanics-and-capabilities.md). Faster or instant play preserves costs, dice, and decision boundaries. Commitment shape and resumption obligations live in [From intention to continuation](actions-and-commitments.md#from-intention-to-continuation).
