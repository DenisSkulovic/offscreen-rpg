# Real-time story life | deferred design proposal

**Standing:** deferred by the owner on 2026-12-10, during the product specification restructure. Not selected; no queue change.

## Product intent

A story whose world keeps time with a clock: earned life between scenes, activities and journeys that take duration, response windows, plans that run while a participant is away, calendars and deadlines, and notifications when something needs attention.

## Why it is deferred

The owner reframed Storyhand as story co-creation with a writer. Time belongs to the writer, and nothing in a story progresses while its participants are away. The specification states that model; this record keeps the clock-based intent intact.

## Activation

An explicit owner decision to explore a living-world mode. It would be a requirements change to the product specification (time, participation, the Storyteller's role and charges) before any design.

## Recorded legacy text

The sections below are the legacy product specification text the harvest ledger of the product specification restructure (closed 2026-12-10, kept in Git) sends here, copied whole. They use the legacy vocabulary (player, game, campaign) and describe a product shape the specification no longer has. Links to legacy pages are reduced to their text. Where only part of a section belongs here, the whole section is copied and its ledger row names the part.

### `experience/navigation-and-stories.md`: Surfaces and primary jobs

| Surface      | Why someone opens it                         | Primary behavior                                                                                                                                                                | Not                                            |
| ------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Welcome      | Understand the promise                       | Try a moment, or continue to stories                                                                                                                                            | Marketing feature grid                         |
| Stories      | Choose which story to return to              | Compact real title list and optional named Storyteller; explicit Open; **drafts** distinct; verified empty led to creation (rich previews deferred to PX-D02)                   | Table of status codes                          |
| Create       | Imagine a story and how to participate       | Write one Story Prompt, or play a prepared experience only when actually supplied; Customize optional (creation paths). The legacy staged creator remains only for saved drafts | Gigantic configuration form; mandatory preview |
| Now: scene   | Experience the current story and participate | Read passage; choose supported intention when offered                                                                                                                           | Chat log / command console                     |
| Now: ongoing | Understand earned action                     | Accepted ongoing progress, safe controls, quiet expectation                                                                                                                     | Tick dashboard                                 |
| Now: return  | Catch up after absence                       | Compact digest or recap; continue at present                                                                                                                                    | Infinite activity ledger                       |
| Journal      | Revisit continuity                           | Overview → passages with source links                                                                                                                                           | “Chapters”                                     |
| World        | Explore _known_ places/people/threads        | Inspect without omniscience or fictional time cost                                                                                                                              | Mandatory map / global DB                      |
| You          | Inspect relevant self                        | Actionable status and records when applicable                                                                                                                                   | Mandatory humanoid body sheet                  |
| Settings     | Change supported preferences                 | Inspect impact and confirm                                                                                                                                                      | Modify past facts / secretly spend             |

See Entry and onboarding, Play and decisions, Return and journal, Settings and accessibility, and appearance / expressive worlds.

### `experience/play-and-decisions.md`: Main view

Center on the **actual current published situation**: the authorized title and **all source paragraphs in order**, relevant narrative circumstances, and the interaction currently available. A character's situation is a particular case, not the necessary center of every story. During a journey the UI may show **estimates**, not promised arrival; estimates change when circumstances change.

Presentation supplies optional atmosphere and must **never block** reading or choosing (Product promises). Relevant supported subject details and earlier passages stay **accessible** without competing with the scene. **No mandatory map, character sheet, party or protagonist** is required to understand every setting. The interface must not invent a player-controlled actor merely because one is absent. The broader product horizon does not add new command kinds, actor selection or viewpoint controls to the first-playable contract.

Each currently valid option appears **exactly once** in a **coherent, reachable group**—no hidden options behind decorative chrome, no nested scroll trap, and no fixed-height leaf that clips meaningful prose or choices. If a long passage or enlarged type makes a fixed composition unsafe, the page may grow, scroll naturally, or switch to a continuous reader.

#### Selected PX-D01 E1 reader

The authenticated Now surface uses an integrated flowing narrative field with exact current published paragraphs and supported choices beneath, quiet or opaque reading surfaces when needed for contrast, natural document scroll, contextual navigation and no compulsory book silhouette. The public demo retains its existing composition. Keep the last authorized committed passage readable during admitted/uncertain work, except when authoritative resource refusal removes eligibility. New accepted passage identity updates prose, choices and appearance together; same-identity refresh does not steal focus or scroll. Offer a discreet once-only **Read new passage** action with explicit heading focus, not forced scroll or auto-navigation. Journal retains its historical selection and focus while Now changes. No fabricated actor, option, progress or mechanical effect.

#### Narrative-only campaign E1

The immediate replacement milestone selects this narrow narrative-only direction, not activation or acceptance of the integrated player experience. Owner ratified isolated FPC-D04 E1: prepared or verbatim opening, linear continuation by the exact published offered intention, one admitted decision per scene boundary. Preserve the full supported 24,000 UTF-16 code-unit prompt/customization without truncation. Pending or uncertain work never replaces the last authorized published passage; exact receipts and history remain separate from admission. A historical offer is never executable. A terminal rejected admitted operation retains the consumed boundary; no implicit regeneration, alternative choice or silent reroll. Fictional time is not publication sequence; no mechanics, free-text continuation, player forks or multiplayer in this profile. These are selected guarantees, not a claim of actual browser activation. The explicit player recovery is selected: after a resolved failure the player may retry the same admitted work with a fresh quote and new consent, and a blocked opening is started again without regenerating its foundation (Story Play requirements); its proof remains required before integrated player acceptance. [Historical D04 architecture acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/open/campaign-scene-authority/OWNER-ACCEPTANCE.md); the retired package path is not a current implementation contract.

### `experience/play-and-decisions.md`: Waiting

A wait shown to the player tracks the **actual server deadline**—not fictional arrival time. **Pause and resume** appear when the interval is controllable. **Reloading does not restart** an accepted wait; an **interruption** is shown as an interruption, not success.

Agency between offered decisions needs deliberate limits so the player understands whether they can change course now and what that means. Authenticated live stories at `/play/:id` show a saved journey wait against the server deadline, including Pause/Resume when controllable.

**Clockless reading and navigation** are separate: opening settings, scrolling, inspecting Journal history, or moving among contextual surfaces does not advance fictional time. See Time and autonomy for when fiction advances; this page owns only the player-facing honesty of the wait UI.

### `experience/play-and-decisions.md`: Non-negotiables

What the in-story experience must never compromise:

**A situation, not a simulation dashboard**

- The character may be a person, microbe, distributed mind, or something stranger. No mandatory body sheet, inventory, currency, map, or tavern.
- No chapter model or compulsory plot structure. Quiet periods are meaningful.

**Choices are intentions**

- The player chooses **intentions**, not guaranteed outcomes. The rules engine—not the UI or model prose—decides committed consequences.

**Time is accepted, not ambient**

- Fictional time advances only through **accepted commitments**, not because the browser is open or closed.
- A timed process may be interrupted; a result is not earned at its start. **Never animate false success.**

**Truthful waits and states**

- Provider spending, generation outcomes, and technical recovery need honest states and explicit consent where required.

**Honest demonstration**

- Portfolio honesty: the public demonstration must communicate the unique promise **without lying** about simulated versus durable behavior.

### `experience/play-and-decisions.md`: Demo vs live

**Public `/demo` (authored prototype).** The route is an **authored** browser prototype that needs no sign-in or provider. Its manual time and reset behavior are recorded in [presentation runtime](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/presentation-runtime.md#source-grounded-baseline-inspection-2026-11-13-revalidate-before-px01). Refreshing starts over. Demo controls explore presentation; they are **not** production rules for time or absence, and **demo time is never real game time**.

**Authenticated live stories.** A live story shows truthful waits against server deadlines (including Pause/Resume when controllable). Reloading must not restart an accepted wait.

### `experience/return-and-journal.md`: After absence

Return surfaces the **changed situation**: what is true **now**, and enough context to see how the player arrived there.

- Offer a **focused recap**, then make any **current decision** clear. The reader should not need to read every quiet interval to act.
- A recap that would require **inference** must **not** delay a decision that is **already available**. If fiction moves while the recap is prepared, label **what the recap covers** and surface **newer entries** beside it.
- A **push notification** is not proof the new passage was read. Opening the **story list** does not mark every story read.
- The chronology holds **admitted results** only. An **autonomous choice** appears there only when that decision was **specifically pre-authorized**. A prepared narration or pending event is **not yet** a committed outcome.

The recap explains how someone reached the present; **original published passages** remain the durable record.

### `experience/settings-and-accessibility.md`: Player settings (product)

Supported settings change legitimate play preferences. Before the player confirms a change, the interface shows the **captured impact** of that change so nothing important is hidden behind a toggle. Settings **never rewrite past facts**, **secretly enlarge spending authority**, or **silently reinterpret creative fields** as invent/risk authorities unrelated to their product meaning.

**Personal settings stay independent of campaign policy.** Accessibility, sound, and private notifications remain personal: they follow the signed-in player, not a locked campaign profile. A campaign that locks creative tone, speed, or other storyteller-facing presets **must not remove or block an accessibility control**. No Storyteller or scene suggestion overrides a user safety preference (Visual hierarchy and ownership, item 5). Campaign lock behavior for creative settings is owned with Free and locked campaigns; this page only states that locks never apply to accessible participation.

When a setting touches notifications, sound, or other private channels, the product treats it as **personal configuration**, not as permission to leak story content or bypass consent rules elsewhere in the platform.

### `foundations/concepts.md`: Player and world concepts

The Storyteller is a product identity. The selected design realizes it through purpose-specific tasks, creative configuration, and application logic. A fresh task reconstructs its context from durable evidence. It does not inherit an indefinitely growing agent chat. Reconstruction has to preserve an interaction that is still unfolding, including nonverbal or nonhuman communication. Dialogue is story evidence. Gameplay does not have to look like human chat. The bounded request policy is [active-scene continuity](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/request-context-and-cost.md#active-scene-continuity-and-disposable-task-conversations).

| Term                 | Meaning                                                                                                                                | Boundary                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intent               | Verbatim player purpose, including a Story Prompt used to begin or redirect creation                                                   | Authoritative as intent, not automatically a fictional fact                                                                                              |
| Prepared experience  | An authored playable package with its own Library, starting constraints, and optional customization                                    | Not a text seed attached to a generic wizard                                                                                                             |
| Library              | Persistent, navigable, versioned story knowledge                                                                                       | Not one prompt and not an open filesystem                                                                                                                |
| Workbench            | The writer's private reconstructable research and draft workspace for one mission                                                      | Durable across mission retries; provisional, not canon                                                                                                   |
| Writing skill        | Versioned craft guidance the Storyteller may load when useful                                                                          | Cannot grant runtime permissions, money, clock authority, or tools                                                                                       |
| Research assistant   | An independent bounded context commissioned for a separable question                                                                   | Returns evidence or proposals; does not publish canon                                                                                                    |
| Story / campaign     | The continuing playable narrative, with its history, rules, and settings                                                               | Story is the player-facing subject; campaign is the existing authority concept. No permanent protagonist, planned plot or compulsory ending is required. |
| Narrative viewpoint  | The subject or voice through which material is told; can be intimate, broad or changing in the product horizon                         | Not actor knowledge, player identity or permission to decide                                                                                             |
| Player participation | The relationship of the human player to the story, including role-play and, in later supported experiences, broader or changing agency | Not a grant of control over every presented actor or an independent state authority                                                                      |
| Narrative direction  | Campaign-owned Storyteller intent for pressures, themes, or developments, when settings permit one                                     | May be absent; a revisable private strategy, not a promised sequence and not authority over the player's choices                                         |
| Situation            | The relevant present circumstances, plus the possibilities currently authorized                                                        | Changes through committed actions, events, and work; prose alone cannot fabricate mechanical progress                                                    |
| Scene                | The local dramatic or perceptual context: this conversation, confrontation, visit, or stretch of experience                            | Can span several Storyteller turns and activities; no mandatory start and end machine, and no required clock duration                                    |
| Committed scene      | The published historical boundary: admitted state, pins, choices, and commitments at publication                                       | Not every model round and not every passage; reviewable without replaying the writer                                                                     |
| Narration            | Prose that presents a situation or explains an outcome                                                                                 | Presentation, not an instruction that mutates game state                                                                                                 |
| Decision point       | A currently open opportunity to choose among authored options                                                                          | Deliberation holds the fiction; in clock-enabled play the accepted action owns the elapsed time that follows                                             |
| Offer                | The concrete authorized choices and their private admitted plans                                                                       | A reusable activity offer can survive through fresh projections without a new Storyteller turn                                                           |
| Action               | The player's selected intention, resolved by supported rules with explicit time semantics when clock-enabled                           | In clock-enabled play atomic resolution does not mean zero fictional duration; starting or resuming an activity commits its work rule                    |
| Execution            | A durable accepted action or active activity that authorizes a bounded span of progression                                             | Shared clock authority, not a second clock and not a table required for each action family                                                               |
| Calendar             | A defined reading of simulation positions as days, dates, and optional era labels                                                      | Does not advance time or cause seasons by displaying a date; optional for a campaign                                                                     |
| World obligation     | An admitted scheduled condition change or development at a simulation boundary                                                         | Joins shared execution settlement; no independent permission to advance the clock                                                                        |
| Activity             | A durable commitment extended over eligible game time                                                                                  | Progress follows its admitted rules: contribution, literal waiting, or another supported process                                                         |
| Event                | A committed development in the world, such as an arrival                                                                               | May prompt a Storyteller turn; not every turn requires a new event                                                                                       |
| Report               | An account of a result that is already committed                                                                                       | Does not create current choices or take control of ongoing activity                                                                                      |
| Commitment           | An accepted plan or ongoing activity the player has authorized under explicit bounds                                                   | Cannot choose responses at a decision point or override fresh situation authority                                                                        |

Four distinctions keep these words from collapsing into each other.

- **Scene** is descriptive context. A new passage can describe the same scene. One scene can hold several turns, events, and decisions, or no dramatic event at all. Ordinary dialogue can warrant a turn without pretending a new incident happened. A **committed scene** is the published boundary, not a synonym for the situation the player is still inside.
- **Decision** is the moment of choice. Deliberation holds the fiction. In clock-enabled play the accepted action owns the elapsed time that follows.
- **Activity** is a commitment extended over eligible game time. Immediate dialogue choices and single attempts are actions, even when they share mechanical policies with activities.
- **Authority** decides what becomes true. Narration, reports, and Storyteller proposals present or suggest. Only committed actions, events, and work change the situation.

The storytelling-form vision selects the broader product horizon, not a new executable contract. Multiple perspectives and eras, changing participation and director-level interventions remain future capabilities. Publication order need not be the same as the fictional era being narrated; retrospective reading or narration does not itself mutate current authority. These terms do not require new tables, a new scene lifecycle, or chapters.

### `foundations/concepts.md`: Worked example: one conversation, several decisions

This specimen is clock-enabled. The durations belong to these offers. They are not a universal timing rule, and they are not a recorded live run. They do not prove that every finite action is implemented. The contract they illustrate is [committed time](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md).

At fictional second 600 a stranger arrives while Mara repairs the beacon. The activity records the progress it has earned. The event creates an interaction hold.

1. The arrival turn prepares narration of the arrival and offers "Ask who sent you" or a supported withdrawal. Publication creates the first passage and the first decision point.
2. The player asks. In this offer the exchange costs 60 fictional seconds. Execution advances the world to second 660. The next turn presents the receipt, narrates the claim, and offers inspection of the badge or disengagement. That passage and that decision are still the same conversation.
3. The player inspects the badge for its admitted 90 fictional seconds. The engine records the supported d20 result once and commits the outcome at second 750. The following turn describes that result and offers the next passage and decision. It cannot reroll to obtain a more convenient story.
4. The player resolves the confrontation. The last turn publishes the explicit activity handoff. The player selects authorized work or continues another available interaction.

The interrupted beacon earns no labor from the conversation, even though the world advances through the accepted exchanges. Player deliberation and model latency add no fictional time. One scene holds several turns, passages, and decisions. It does not become a chapter.

In another run, a wait finishes quietly: a receipt, updated state, and perhaps the next authorized activity, with no Storyteller turn. A report can arrive later without opening a decision. A microbe sensing a changed environment uses the same distinctions without a conversation, a town, or a human identity. The application doing that quiet completion need not be a human writer.

### `foundations/vision.md`: The product promise

These commitments are independent. Selecting one does not force the others.

- A story can be narrative only, can opt into supported mechanics, or can aim at a fuller rules family later. Full coverage of any one family is an aspiration until that coverage is admitted and shown.
- Time participation is its own choice. Immediate resolution, accelerated or hybrid pace, and a story that progresses in parallel with the player's time are intended configurations. They are not a single ladder, and a story does not need a clock merely to narrate events.
- Where a campaign does select real-time-dependent play, accepted effort has admitted consequences, and risk the campaign allows can destroy accumulated progress. Leaving the page does not authorize a new player decision. Unattended work proceeds only under rules the player already accepted. A personality that acts overnight without that consent is outside the selected agency contract.
- The Storyteller is investigative and the knowledge it uses is persistent and rooted. See The Storyteller.
- Exact scene history, and forks from committed scenes, are a future experience. See Scene history and alternate continuities.
- Continuity stays sparse and the engine stays world-neutral. No universal humanoid body, inventory, profession, or grand quest is required.
- Optional authoritative mechanics are available when a world enables them. See Optional mechanical foundations.

Writer-side delegation and player autonomy are different permissions. An assistant the Storyteller uses for research does not accept a decision on the player's behalf. Commercial and provider-spend limits stay with their existing owners. This page does not authorize spend and does not name a price.

### `foundations/vision.md`: Optional mechanical foundations

Players may play with no executable mechanics, with a supported partial set, or toward a fuller rules family. When a prepared experience enables typed mechanics — ability scores, checks, dice, hit points, inventory, professions, or another admitted package — those rules are authoritative. Prose cannot override them. When a world does not enable them, the Storyteller must not invent a hidden sheet to make the machinery feel occupied.

The engine supplies authority, persistence, time, capabilities, evidence, and versioned rules. It does not assume a humanoid body or a fantasy-adventurer schema. The campaign configuration selects compatible composition and initially pinned packages and clock participation. Exact executable combinations, defaults and a future conversion design remain open. This target asserts no new current API or implementation coverage.

Precise clock participation and real-time pace stay separate from the choice of rules. Existing clock-enabled execution keeps its admitted durations, permissions, and exact settlement. A clockless telling is a legitimate target. It is not permission to weaken a campaign that did enable the clock.

### `foundations/vision.md`: The experience on screen

The browser is a visual, atmospheric place for experiencing and participating in a story. Center the current published passage, its relevant situation and the participation actually authorized now. A restricted first-person scene, an ensemble exchange and a broad narrative development should not require the same character furniture. A quiet moment does not need invented activity to fill the screen. Relevant people, places, possessions, factions, relationships and narrative threads can be available when useful and permitted. Source-faithful history supports memory and return after a long break. The screen is not a spreadsheet of world systems. The experience foundation must remain useful without a protagonist, party, character sheet, map or clock; richer contextual surfaces depend on actual supported capabilities.

Presentation detail belongs to the experience pages, starting with the Experience hub and play and decisions. Contact outside the session — a notification, a brief prompt to choose — is a separate concern from Storyteller intensity and from character autonomy. No messaging-channel integration is selected. How contact and quiet hours behave is owned by time and autonomy.

### `foundations/vision.md`: Project purpose

This section is why the project exists as a portfolio and as a game its makers want to play. It does not change player-facing identity elsewhere on the page, and it does not change the pace rule. It does not authorize provider spend.

The work is meant to show thoughtful abstraction, persistent state, background execution, model orchestration, context management, and cost control. The delivery aspiration is a hosted, playable link from a CV or portfolio. A visitor should reach a scene, make a meaningful choice, and see that a continuation can persist while they are away. Reading the repository is optional. The first interesting result should arrive without a long wait. Longer real-time play stays available as its own configuration.

The first proof of concept should let someone create a perspective, experience ordinary life, meet a development, intervene with a choice, and return to a coherent continuation. An unanswered decision stays open until the player returns. A later timed fallback may close one only when the player already authorized that fallback. A character who chooses from personality without that authorization remains the later aspiration in the agency promise above.

Spend boundaries, entitlements, and any allowance for a sponsored trial stay with their existing commercial owners. This page does not set a price.

### `foundations/vision.md`: Earned life

Earned real-time life is a valid optional experience. It is not the reason every campaign exists. Immediate play, accelerated play, and a life that takes its time are all legitimate. Where a campaign does select earned progression, time, persistence, and consequence are what make the life feel costly. An ordinary chat can declare a journey finished in a sentence. This configuration keeps the cost, the elapsed time, the state, and the uncertainty between intention and outcome.

An action that takes meaningful fictional effort can require meaningful real elapsed time. A crossing may take hours while the player is elsewhere. A shift may occupy part of an evening. Recovery, study, earning, trust, or waiting on an opportunity may unfold over days. Completion is authoritative. Starting an eight-hour journey does not mean the character has arrived, and beginning a shift does not grant its pay. An estimated reward is not owned until the activity reaches its valid completion or consequence.

That is why modest things can matter in this configuration: coins that took time to earn, equipment that took days of decisions, a familiar person whose relationship accumulated across encounters rather than being invented for the current prompt.

Risk belongs to the same configuration. The Storyteller does not protect accumulated progress merely because losing it would be inconvenient. If the campaign permits serious injury, theft, or death, a reckless choice may destroy something that took time to obtain. Consequences follow the fiction and the selected risk. They do not preserve progression by default.

Duration comes from the fiction, the campaign's selected pace, and the supported rules. A brief reply does not acquire an hour-long timer. A hundred exchanges are not timeless merely because they use Storyteller choices. In clock-enabled play, every offered in-world action declares its time semantics. Reading choices, navigating menus, and waiting for the model do not age the world. Time advances through deliberate accepted commitments, including an explicitly offered wait. It does not run while the character has no plan.

Time is one cause of change, not the only legitimate one. Walking to another town, or sustained practice, is not replaced by an unearned montage at an unchanged pace. A conversation can establish a relationship, an immediate gift can change possessions, and a supported teleport can change location. Those causes have their own rules. Waiting should be meaningful and legible without declaring that important change can happen only on a timer.

Unfinished activity is visible. A player can know that a character is travelling, working, recovering, or waiting without receiving fresh prose every minute. A relevant development can interrupt the activity. If nothing meaningful happens, it finishes quietly and commits its result.

### `foundations/vision.md`: Ordinary life and Storyteller scenes

The intended rhythm mixes sustained activity, narration, and developed scenes. Activities carry understood routines across time: resting, studying, travelling, patrolling, or something stranger. Supported rules can advance, record results, and finish without model calls. Accepted follow-up policies may also narrate completion, describe a selected milestone, continue another activity, or open a scene with choices. Always-narrate and never-narrate are configurations, not universal completion rules. A whole quiet interval remains valid.

Activities can form an itinerary of travel, rest, social downtime, and selected narrated stops. Reporting a completed arrival need not interrupt the next permitted step. An interaction that might change that step needs its own continuation rule. Optional events can arise during an eligible leg independently of planned narration. A chain keeps achieved progress and revalidates the remainder after a change. It does not treat the planned future as something that has already happened.

Ordinary life is not only a prepared itinerary. The Storyteller can establish reusable local opportunities and then stay dormant while the player chooses among opportunities already authorized for the situation. Fishing, rest, or routine social time can repeat without regenerating their rules or their menu. The engine never derives new choices from inventory or capabilities. Each new interactive scene offers its activities, carries specific offers forward, or offers none. Carrying an offer forward does not accept it. The player's choice accepts one, as pace requires. A reusable definition does not grant permanent access. The contract is prepared local life while the Storyteller is dormant.

The Storyteller also directs moment-to-moment rhythm inside campaign preferences and mechanical authority. A rapid run of narration and choices with no activity menu is as fundamental as hours-long offscreen travel. Short actions consume their admitted durations inside that rhythm. There is no fixed wait per paragraph and no automatic reopening of routines. See Storyteller-directed pace.

Here, an activity is a commitment extended over time. Immediate dialogue choices and individual attempts remain actions even when they share mechanical policies with activities. A Storyteller turn prepares the next narration and the authored possibilities. Many turns can develop the same scene quickly. The game model has no chapters. The same fiction can change resolution: an ordinary patrol uses an admitted routine, while a consequential encounter develops through specific decisions, both on the same authoritative character and world state. Concepts draws those boundaries.

Unattended life is a sequence of intentions the player selected, such as rest and then a patrol. It is not a mandatory daily timetable, an eight-hour sleep rule, or a universal routine planner. Preparation may involve the Storyteller. Executing a known routine and its permitted transitions needs no inference. Permission to spend on a new scene is separate from permission to continue routine work. A queue, automatic event selection, and an absence policy remain [proposals](https://github.com/DenisSkulovic/offscreen-rpg/blob/90434e512e4918ac0a94118c5273fb713a75f500/work/designs/archive/legacy-initiatives-index/PARKED-2026-11-15.md#bounded-autonomy-and-re-entry), not part of this promise.

The same foundation should support a fantasy traveller, a Roman soldier, a space merchant, an ordinary modern life, a microorganism, or something abstract. The engine records the state and rules that matter to the current story. It does not implement one universal economy, profession system, or biological simulation.

### `gameplay/acceptance-scenarios.md`: (opening)

**Owns:** the near-term product playthrough, from arrival through return. Authored scenario traces live in [historical authored scenarios](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/authored-scenarios/README.md). They are examples, not technical law and not recorded live sessions. The accumulated-life atlas is Long-life benchmark playthroughs.

**How to read this page.** The immediate selected milestone and the subsequent timed benchmark have different scope; do not collapse them:

| Layer                                           | Headings                                                                                                 | Solo first-playable?                                                                                                     | Evidence status                                                                             |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **Selected immediate milestone**                | Narrative-only solo target                                                                               | Yes — exact offered choice, durable publication/history and recovery                                                     | Selected target; integrated acceptance not demonstrated                                     |
| **Selected subsequent timed/mechanical oracle** | Harbor and return                                                                                        | No — subsequent solo evolution                                                                                           | Authored target; no logged run on this page                                                 |
| **Refoundation specimens**                      | Storyteller refoundation acceptance narratives (prepared play, one-word world, observer, callback, fork) | Specimens; only applicable supported narrative behaviors are immediate; fork/callback breadth is not an extra first gate | Authored targets, not passed tests                                                          |
| **Illustrative stress vignette**                | Sections 1–6 (wizard, conditional shared party, goblin, apple)                                           | **No** — kept for changed body, shared conditionals, missed windows                                                      | Conditional shared rows are **illustrative / Proposed·Blocked**, not required solo behavior |
| **Obligation index**                            | What the first playable build should demonstrate; pointer to long-life benchmarks                        | Harbor numbers only for the subsequent timed solo proof                                                                  | Illustrative benchmarks are not universal mechanics                                         |

**Route.** The selected milestone sequence governs; the following examples retain their original scope:

1. Storyteller refoundation acceptance narratives: five target narratives (Prepared Play, `BAH`, conscious galaxy, two-hundred-scene callback, fork at scene 137).
2. The subsequent timed/mechanical solo acceptance oracle, Harbor and return.
3. The later wizard, companion and goblin stress vignette, sections 1–6, kept for shared decisions, a changed body and a missed window — **illustrative only** for anything that requires a co-present player, a companion’s autonomous choice, or a selected delegated fallback.
4. The short obligation list and a pointer to the long-life benchmark playthroughs.

**Concept owners (read the article, not this scene).** Scenes route pressure to gameplay partitions; they do not restate those contracts.

| Topic                                                | Owner                     |
| ---------------------------------------------------- | ------------------------- |
| What may be held, counted, and settled               | Possessions and exchanges |
| Where someone is, interrupted travel, admitted moves | Space and movement        |
| Record classes, fork inheritance                     | Continuity                |
| Clocks, windows, pause, first-playable solo scope    | Time and autonomy         |
| Admitted mechanics, checks, refusal                  | Rules                     |
| Offers, continuations, activity lifecycle            | Actions and commitments   |
| Forms, sparse identity                               | Worlds and characters     |
| Recall scope and cost routing                        | Knowledge and perspective |

**Status.** Every scenario is an authored target read as product intent. None is a logged run, a recorded live session, a passing test, an implementation plan or technical law. Characters, wording, durations and outcomes are illustrative, and nothing here requires goblin mechanics, apple mechanics or software concepts called nodes and events. Unsettled behavior is named where it affects the experience. **Do not treat illustrative shared-party or fallback rows as solo requirements or as reported passes.**

**Shared play is not part of the first solo target.** The invited friend and a companion acting at the same time belong to the distant small-party aspiration, beyond the solo first playable target; they are not required before the first solo story and are not implemented. Their live acceptance is Proposed/Blocked. A missed-window autonomous choice is an unsettled delegation protocol: What it must not do forbids taking a human's action without an admitted delegation rule, and First playable scope keeps an unanswered decision open.

**Reading the scenes.** `solo V0` is texture for the first tested solo milestone, not an executed test. `beyond V0` is a feature combination that milestone does not require. A vivid sentence does not implement a map, a co-op resolver or a biological ruleset. In sections 1–6 each scene opens with a Stage / Missing / Failure line. Where a scene mentions the model work it implies, that is a reading aid about the kind of work, never an imposed model-call count or a selected orchestration.

**Companions and upkeep.** The [gameplay execution atlas](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/authored-scenarios/README.md) holds the concrete scenes and options, worked dice and timing, activity interruptions and chains, Storyteller context and tools, and illustrative token ledgers for these scenes and the long-life benchmark playthroughs, plus SpongeBob and the beacon fixtures. Read these examples for the feeling, then the matching trace to examine authority and implementation gaps. The [proposed connected POC](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/authored-scenarios/poc.md) selects a small proof without making every example a release requirement.

These playthroughs are a living product reference, not scaffolding. Add or extend a benchmark when a new story, world, kind of character, chronology or social arrangement puts a genuinely different assumption under pressure. A benchmark may stay deliberately ahead of the runtime; keep its gap visible and linked to the owning contract rather than erasing it or rewriting the limitation as intended.

### `gameplay/acceptance-scenarios.md`: Storyteller refoundation acceptance narratives

These are **authored target scenarios**, not claims of current implementation or passed tests. They complement the harbor fixture by exercising assumptions the old wizard/character flow could not.

#### Prepared Play without setup ceremony

A player selects a fully authored experience and presses **Play**. Its Library already contains orientation, creative guidance and starting material. No mandatory setup model call exists merely to manufacture fields the author already supplied. The opening mission reads the pinned sources it needs and publishes the first scene directly. Optional Customize remains optional.

#### One-word original world

The player enters `BAH` as the complete Story Prompt. The system preserves that text verbatim as intent. The Storyteller may invent a coherent original fiction rather than rejecting it for lack of title, class, character sheet or lore package. The admitted opening establishes only the facts it actually needs.

#### Conscious galaxy / observer perspective

The player asks to experience a conscious galaxy observing civilizations inside itself. The story does not fabricate hands, inventory, profession, tavern choices or six D&D abilities. Meaningful choices fit the perspective: attend to a signal, reshape a stellar region if the world's capabilities allow it, communicate, wait, observe, or pursue another fictionally valid intention.

#### Two-hundred-scene callback

Much later, the Storyteller needs the exact wording and circumstances of an old promise. The mission does not receive 200 scenes in its initial prompt. It discovers likely Library sources, reads the exact historical evidence, optionally consults a continuity-writing skill, stages/revises a note or draft, and writes the continuation with source-grounded recall. A separate bounded assistant may investigate another thread without inheriting the parent's full context. Bounded recall and cost scope belong to Knowledge and perspective, not to a scene count invented here.

#### Fork during an unfinished journey

At scene 137 a caravan has completed part of a long journey, carries an accepted obligation, and still has unresolved work. The player forks scene 137. Both branches inherit exactly the facts, progress, clock and source versions that existed there. The child creates fresh operational ownership for remaining work; it does not copy parent provider attempts, leases, billing identity or knowledge from scenes 138+. Parent and child may then diverge independently.

A system that can show old prose but cannot faithfully resume the admitted active fiction at that point has historical viewing, not the target fork contract. Fork inheritance is owned by Continuity — Committed history and independent forks.

### `gameplay/acceptance-scenarios.md`: First solo acceptance walkthrough | harbor and return

**Stage:** historical first solo oracle, retained as the selected subsequent timed/mechanical target. **Missing:** a logged run of this story, a provider-connected quality judgment, and a proved restart through the published snapshot. **Failure:** reading the harbor prose as acceptance, or treating a synthetic receipt as a human play. The page calls no provider. The arithmetic lives in [the historical harbor session](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/authored-scenarios/harbor-session.md).

One player tends a dark harbor beacon. The opening offers three quiet opportunities: repair the light (A), secure the tools (B), and wait (W). An apple may already be among the character's things. Its presence does not create an "eat the apple" choice. Authoritative holdings—not descriptive flavor—are owned by Possessions and exchanges. The numbers below are this fixture's authored target. They are not a universal timing rule or a universal reward; clock participation for admitted work is Time and autonomy, not a second policy copied from this table.

| Step               | Authored target                                                                                                                                                                                                                                                                | What it must not mean                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| H0                 | The player sees A, B, and W, and explicitly selects A. Work begins. Ordinary ticks do not call a model.                                                                                                                                                                        | Starting the repair is not a generation, and possession is not a new action. |
| Tick 10            | A declared occurrence interrupts A at its actual 3/9 contribution. A background tab or a closed browser cannot add work past that hold. A guessed future completion is not history.                                                                                            | Leaving the page does not finish the repair.                                 |
| H1–H3              | Three short Storyteller-directed decisions happen at that same world tick. A, B, and W do not return while that control is active. Only the offered choices and their supported checks apply. Recognizing a genuine badge is not knowledge of a secret the scene did not give. | A menu refresh does not resume the repair.                                   |
| H4                 | After the interruption is resolved, the new passage explicitly offers A, B, and W again. It does not silently resume A.                                                                                                                                                        | Clearing the interruption is not the same as choosing the repair.            |
| B, then the same A | The player finishes B, then resumes the same A. A finishes at tick 25 and grants four credits once.                                                                                                                                                                            | A second completion does not pay those credits again.                        |
| W                  | W proceeds only after the player selects it, and it reaches tick 35.                                                                                                                                                                                                           | A completion report does not start the wait.                                 |
| Delayed report     | The optional report is history. It is not the current choice, and it does not grant the credits again.                                                                                                                                                                         | An old notification is not a new action.                                     |
| Return             | Re-entry should show the same now, history, progress, and offer, without a duplicate action.                                                                                                                                                                                   | This page does not prove that return.                                        |

A co-op partner, a transformed body, a timed delegated fallback, a complete map, and proprietary world content are not required for this solo proof. They are not cancelled. Calling the prose "green," or counting a synthetic receipt, is not human acceptance. Provider-connected dialogue quality is unproved. A restart that shows the real published now and history is unproved here.

**Later stress vignette (illustrative, not solo oracle).** Sections 1–6 below are not the first solo acceptance oracle; they are the later stress vignette described in the route above. Treat every **beyond V0** and **Historical shared vignette (conditional)** row as outside the selected solo milestone unless an owner explicitly promotes it.

### `gameplay/acceptance-scenarios.md`: 1. Arrive and create

**Stage:** solo V0 for arrival, sign-in, and creation. The invited friend is beyond V0. **Missing:** a join protocol. **Failure:** treating the invitation as required before the first solo story. Model work: at most one optional preview in the shared vignette, none mandatory for the solo target, and no shared-decision loop.

A visitor sees an example of a character's life interrupted by a choice. They select “New story,” sign in through OAuth and reach creation. A returning player instead finds their existing stories and the same creation action. An empty account should not require navigating an empty dashboard first.

The player writes: “I am a wizard crossing the mountains to reach a haunted house.” They choose a whimsical but dangerous storytelling direction and a pace suitable for occasional attention during the day. The premise could equally support horror or gentle comedy; selecting this character does not determine the storyteller's style.

**Historical shared vignette (conditional).** If the player invites a friend, who establishes a companion for the journey, both see the premise and shared expectations for pace and unattended choices. In this vignette a generated preview introduces the pair, their immediate surroundings and a reason to reach the house, and they correct any misunderstanding before starting. That preview and correction example is conditional on the shared vignette. It is not the selected first solo target, which has **no mandatory generated preview** and no separate Start approval: Entry and onboarding and the vision's first playable target go straight from Play or Story Prompt to the first scene. The invitation is outside the solo target, and its live acceptance is Proposed/Blocked until shared decision rules are ratified. In scope here: arrival, sign-in and creation as Creation information architecture already states them. Out of scope: a join protocol or a way to collect conflicting intentions. Those stay [proposed shared play](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/shared-play/README.md).

### `gameplay/acceptance-scenarios.md`: 2. Set out

**Stage:** solo V0 when one character takes the pass. The joint decision is beyond V0. **Missing:** a way to collect two intentions. **Failure:** inferring an implemented co-op resolver from the agreement. The walk itself implies no model call.

The opening presents the mountain path and several possible intentions. The party decides to take the pass. How that joint decision is collected is still open; for this example they agree, so there is no conflict to resolve. The agreement is fiction inside the small-party ambition. The collection method stays [proposed shared play](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/shared-play/README.md).

The scene changes to the journey. A background illustration may show the travelers, while the main text describes their movement and estimated arrival. There is no need to refresh the image or generate prose every minute. The players can leave the page.

The story may already have prepared an interruption. Nothing about that preparation belongs in the visible chronology. If the party changes route before reaching it, the old continuation must not fire blindly. In scope: From intention to continuation, where a planned arrival is not a completed journey; situated movement and interrupted travel are Space and movement. This scene does not add a route-planning system.

### `gameplay/acceptance-scenarios.md`: 3. Meet the goblin

**Stage:** solo V0 illustration of one choice and an immediate result. The companion's response is beyond V0. **Missing:** no selected goblin ruleset. **Failure:** reading the scene as an executed test or as delegated-decision policy. The scene implies one consequence narration.

Partway through the journey, a notification brings the players back. A goblin blocks the path, offering an apple and a pear. The view makes clear that a response is available and, if applicable, when a default will be selected.

The wizard's options might be to accept either fruit, tell a joke, wait or attack. These are different intentions, not a mandated five-button template. The companion may also have a role, but the wizard's player cannot choose the companion's response.

The wizard chooses the apple. A short processing state acknowledges the choice, then the consequence follows promptly: the wizard is tiny, inside the apple beside a seed. There is no artificial two-hour delay between accepting the fruit and seeing this immediate result.

Scope: the goblin, the fruit and any response clock in this scene are illustrative fiction. They do not select a delegated default. The governing prohibitions are What it must not do and [Decisions with deadlines](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md#decisions-with-deadlines): do not import the narrative-rehearsal deadline into the mechanical campaign. First playable scope leaves an ordinary unanswered decision open. A general timed fallback remains proposed. The archived [GM07](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/archive/2026-11/experience/2026-11-13--gm-delegated-decision/CHANGE.md) packet covers one harmless invitation and is not selected policy. The landed rows [Implemented decision deadline](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/platform/data-and-persistence.md#implemented-decision-deadline) and [Implemented solo response deadline](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/platform/execution-and-delivery.md#implemented-solo-response-deadline) are a source exception for that fixture. They are not this engine policy. The companion's own response belongs to the small-party ambition. Choosing another player's action is outside this scene. Judgment, chance, and holdings in play route to Actions and commitments — Judgment, chance and possessions and Possessions and exchanges; admitted checks route to Rules.

### `gameplay/acceptance-scenarios.md`: 4. Wait inside the apple

**Stage:** solo V0 illustration of an accepted wait. A companion cutting the apple is beyond V0. **Missing:** no shared-object rule. **Failure:** scheduling uninterrupted hours while another character can destroy the apple. The scene implies a later notification, not prose every minute.

The wizard chooses to wait and observe. The presentation settles into darkness around the seed and explains that time is passing. This does not require fresh narration while nothing changes.

In the solo version, the goblin might carry the apple away. In the shared version, the companion is still outside and may act. We cannot truthfully schedule five hours of uninterrupted waiting if the companion picks up, cuts open or destroys the apple in the meantime. Their action would change both characters' circumstances.

For this branch, assume nobody intervenes and the apple stays with the goblin. Several real hours later, a notification reports that the goblin is about to eat it. The wizard now has a response window and contextual ways to attempt escape. The story must remember who has the apple, who is inside and what capabilities remain plausible. Who holds the apple is Six kinds of record once later correctness depends on that identity. The wizard's changed form uses Flexible settings and protagonists: abilities apply to the current form, and a missing humanoid inventory is not invented here. The hours and the eating clock are illustration, not a selected deadline; response windows and absence are Time and autonomy — Response windows and absence.

### `gameplay/acceptance-scenarios.md`: 5. Respond or miss the window

**Stage:** solo V0 constraint that a missed window invents no choice. Simultaneous rescue is beyond V0. **Missing:** the consent matrix is still proposed. **Failure:** both a rescue and a swallow commit. No model work happens until an authorized intention exists.

If the wizard's player responds in time, resolve that intention. If they do not, the story must not invent a choice the player did not authorize. That prohibition is What it must not do. A general delegated choice is not accepted. Whether a pre-authorized fallback may answer is Proposed/Blocked with the shared-play acceptance boundary in First playable scope. A late response cannot replace an outcome already applied.

The precise handling of a companion's simultaneous rescue attempt needs a shared decision rule. It must not accidentally produce both a successful rescue and the wizard being swallowed because two continuations ran independently. That rule is still [proposed shared play](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/shared-play/README.md). The rescue itself stays inside the small-party ambition. Simultaneous consent cases stay Proposed in [the consent and resolution matrix](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/shared-play/README.md#consent-and-resolution-matrix).

If the story is explicitly paused before resolution, its countdown stops, under Pause and resume. Group permission to do this remains to be chosen. Closing a browser alone does not pause the story. [Commands, recovery and what the player sees](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/authority-and-transitions.md#commands-recovery-and-what-the-player-sees) gives a closed UI no new permission.

### `gameplay/acceptance-scenarios.md`: 6. Return and conclude

**Stage:** solo V0 return to the current situation. A companion's overnight action is beyond V0. **Missing:** no shared recap rule. **Failure:** an old notification reopens a closed choice. The scene implies one return account, not a new adventure system.

The next morning, a player sees the current situation and a short account of what happened during their absence, as After absence requires. An autonomous choice appears in that account only when it was specifically pre-authorized. Whether that account includes a fallback the player already authorized is part of the Proposed/Blocked shared-play boundary. The account includes other meaningful changes. They can inspect the full chronology if interested. An old phone notification opens this current state rather than reviving the old choice.

An eventual conclusion could be escaping the goblin and reaching the house, abandoning the journey or dying during the attempt. The storyteller should connect the conclusion to what happened. Whether the survivors can start another adventure as the same characters is an open product choice, not an assumed continuation feature.

### `gameplay/acceptance-scenarios.md`: Long-life benchmark playthroughs

The accumulated-life atlas moved to Long-life benchmark playthroughs. This heading remains so an existing link to it still resolves. The moved scenes stay there: Vvardenfell, including work and travel, space, the microorganism benchmark, the routine, the chained journey, and the benchmark questions.

Those scenes are illustration: not required release scope, not a universal mechanic, and neither ratifying shared play nor selecting delegated-decision policy.

### `gameplay/actions-and-commitments.md`: Activity history and resumption

**Activity history** is durable game history for admitted work—not a disposable timer slot or a single summary line after the player looks away. Each commitment has an **exact identity** in story state: resumption continues **the same commitment**, not a fresh duplicate with the same label.

Lifecycle changes append **typed, ordered events**: start, pause, switch, resume, block, interrupt, complete, abandon, and rule-defined failure. Command handling is **idempotent**: duplicate submissions must not duplicate effects or events. Players can **inspect completion** and prior phases after work leaves the active view; the record stays legible.

**Earned progress** already committed before an interruption, pause, or switch remains unless explicit player intent or a rule the package actually supports says otherwise. **Interruption** may block further ticks while retaining what was already committed. Starting different work should suspend conflicting activity rather than erase earned progress. Abandonment, decay, or lost progress require explicit supported abandonment or world rules—never generic lifecycle invention.

**Later resumption** must preserve earned progress, **recheck current prerequisites**, and **reacquire named capacity** where the pinned rules require it. Applicability and capacity rules live in rules; this section owns the commitment-facing lifecycle contract. The current runtime retains work across interruptions but does not yet enforce every capacity and lifecycle rule named here; [persistence and known limits](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits) records those gaps as observed limits, not as waived product requirements.

Roll semantics, redaction, and the public roll log remain in Visible rolls and activity history.

**Normal example.** The player pauses a long repair, plays through a scene, and later resumes the same admitted repair with prior progress intact after prerequisites still hold.

**Adverse example.** Resuming work **must not start a different commitment** with the same displayed label, discarding earned progress or bypassing capacity the rules require. A duplicate submit on resume must not apply settlement twice.

Unfinished commitments are durable life: see also rules for how long-running work earns rule-defined progress at tick boundaries.

### `gameplay/actions-and-commitments.md`: Prepared local life while the Storyteller is dormant

Selected product behavior for quiet situations, not delivery: [Prepared local opportunities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#prepared-local-opportunities) records the bounded solo realization and the limits that remain later work.

**What is prepared.** On establishing a relevant situation, the Storyteller can prepare a bounded set of opportunities (fish, tavern, rumors, rest). It authors the available intentions for that situation. The game validates supported rules, targets, outcomes, eligibility, and wake conditions. The engine may filter or reject an authored choice whose conditions fail. It never substitutes its own choice or expands the menu: owning an apple does not add “Eat apple.”

**What the player can do without inference.** Within a still-authorized quiet situation, the player may discover, select, repeat, or switch among the still-valid prepared activities with no further model call. Each new interactive scene establishes its choices explicitly; earlier local activities do not reappear merely because an encounter resolved.

**What may result.** A known activity can end quietly, produce bounded mechanical results, continue accepted work, or request narration under configured policies. Wakes are bounded and deduplicated, not model polling. **No event is also a valid result.** Routine chitchat does not promise fresh bespoke dialogue, and repeated rumor gathering cannot manufacture unlimited novel lore for free.

### `gameplay/actions-and-commitments.md`: Storyteller-directed pace

The game must support both rapid narration→choice sequences and hours-long accepted activities while the player is elsewhere. An activity that was only offered does not continue in the player's absence. They are not a compulsory alternating cycle. Scene resolution does not automatically return to activities; activity completion does not automatically request a scene.

How long admitted work runs, how partial progress accrues, and when intervals boundary-settle belong to Time and autonomy. Clock-enabled brief dialogue, observation, and combat actions still have explicit time costs under that owner; menu navigation consumes no fictional time.

### `gameplay/long-life-benchmark-playthroughs.md`: (opening)

**Owns:** the comparative long-life benchmark atlas—authored stories that ask whether a character can become valuable through **accumulated real time** and **persistent consequences**, distinct from the orchestration-focused wizard and goblin walkthrough on Acceptance scenarios. The **selected** earned-life promise remains Earned life. The immediate first playable target is narrative-only solo play. The subsequent timed/mechanical solo oracle is Harbor and return. The short obligation list for the near-term build stays What the first playable build should demonstrate. Authored traces for these benchmarks live in [research/authored-scenarios](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/authored-scenarios/README.md).

**Selected** expectation: time, persistence, and consequence can make a life feel earned, as Earned life already states. Durable activity, state, and consequence do not require a wallet, armour, employment, or human-scale movement—that limit is World-independent foundation and Flexible settings and protagonists.

**Illustrative** in every scene below: names, places, currencies, durations, jobs, ships, and creatures. A Vvardenfell life, a cargo contract, a microorganism, a Gotham patrol, and a chained itinerary are **benchmarks**. They are not required release content, not universal mechanics, and **not logged runs or passed tests**.

**Deferred / unresolved:** a **fallback** the player already authorized for absence stays **Proposed/Blocked** in First playable scope. These scenes do not ratify shared play. A delegated result stays inside that boundary. A goblin deadline is not a scene on this page and is not selected delegated-decision policy.

**Observed** runtime capability for any benchmark must be confirmed in STATUS—nothing on this page certifies that a benchmark has passed.

A benchmark may remain deliberately ahead of the runtime; its gap should stay visible and link to the owning contract rather than being erased or rewritten as though the limitation were intended.

### `gameplay/long-life-benchmark-playthroughs.md`: Vvardenfell benchmark: a life that takes time

This is the clearest reference experience.

Imagine beginning an Elder Scrolls-style campaign on Vvardenfell: a newly arrived prisoner with almost nothing, released into Seyda Neen. The application is not reproducing a particular commercial game's quests or mechanics; the setting is useful here as an illustrative benchmark for the desired feeling.

The character owns poor clothes, a little money and whatever history creation established. There is no immediate montage in which the storyteller declares that three weeks passed, the character trained extensively and now owns fine armour unless the player deliberately selected a pace or abstraction that permits that.

#### Work

The character finds temporary work standing guard at an Imperial outpost. Another run might offer warehouse work in Seyda Neen during an admitted day or night shift. The Storyteller chooses and explains the locally plausible terms; the engine does not contain an Imperial-job or warehouse subsystem. If the shift matters mechanically, its accepted opportunity references a supported calendar phase or tick window, states whether work may merely start there or must remain inside it, and records what happens when the window closes. “Clearly daytime” in prose is not enough authority, and a world without days can use its own named cycle or no recurring schedule at all. That limit is Calendars, seasons and story deadlines and Flexible settings and protagonists. Wages and jobs stay example content under World-independent foundation.

The player accepts a one-hour real-time shift.

The current state now says, in effect:

- activity: standing guard;
- location: the fort;
- expected completion: about one real hour;
- expected compensation: several septims if the shift completes normally.

The coins are not granted at the beginning.

The player closes the application.

Nothing interesting needs to happen. The game does not call an LLM every minute to narrate looking at a wall.

Fifty minutes later, however, the storyteller may determine that someone approaches the gate and requires judgment. The shift is interrupted by a meaningful situation. The player can return and respond. A fallback the player already authorized is one illustrated possibility. Whether that fallback is live acceptance is **Proposed/Blocked** in First playable scope—a **nonblocking** product warning, not permission to invent reactions without ratified absence policy. With no ratified fallback, missing the window holds the decision. It does not invent a reaction.

If no interruption occurs, the shift completes. The committed result records the elapsed activity and earned compensation.

Five such unremarkable shifts can be meaningful precisely because they consumed actual time. Twenty septims are no longer an arbitrary number emitted by prose; they represent part of the character's recent life.

#### Travel

Later the character decides to walk from Seyda Neen toward Gnisis.

Given the campaign pace, known route and character circumstances, the trip is expected to take roughly ten real hours.

The character does not teleport because the player closed the browser. Paused time or absence without admitted permission creates no fictional travel progress. Closing the browser alone is not pause: eligible already-admitted finite travel may continue only within its captured contract, until completion or an interruption/hold, as Travel duration and progress requires. The place names and the ten hours are illustrative.

During the journey, relevant state records that they are travelling and how the unfinished journey is progressing. They cannot simultaneously spend those same hours guarding a fort in Seyda Neen.

Most of the journey may be quiet.

Several hours later something may happen: another traveller starts a conversation, poor weather changes progress, the character notices something worth investigating, or an attacker blocks the road.

An interruption establishes a new current situation. The original arrival estimate is no longer blindly authoritative.

If nothing interrupts the journey, the character eventually reaches the destination and the arrival becomes committed history.

#### Accumulation

Over five real days the character might:

- work several shifts;
- spend some of the earnings on food and travel;
- meet the same guard captain repeatedly;
- acquire a cheap cuirass;
- receive a small favour from someone they helped;
- learn that one road is unsafe;
- carry an object whose history now matters.

None of these needs to be numerically spectacular.

Together they create ownership.

The cuirass matters because obtaining it took time. The captain matters because the relationship has history. The road matters because the player remembers what happened there.

The storyteller should be able to call these things back later because they are established state and history, not merely details remembered opportunistically by a language model. In scope: What happened, what is true, what might happen. The septims, the cuirass and the captain are illustrative.

#### Risk

The player later chooses something reckless.

If the campaign allows lethal consequences and the fiction warrants it, the character can die.

The engine must not silently protect them because they have five days of accumulated progress.

The loss is painful precisely because the preceding life was real enough to value.

That does not mean arbitrary punishment. Consequences must remain plausible, risk must be understandable enough for meaningful agency, and storyteller difficulty should follow the selected campaign style. Lethal loss in this benchmark applies only when the campaign already allows it. Falsifiable principles (adopted) keeps lethal-risk expansion policy-gated. This scene does not select that policy.

But persistence without the possibility of meaningful loss produces collectibles rather than stakes.

**Expected outcome (Vvardenfell).** Work, travel, accumulation and risk each rest on committed, elapsed time. A shift or walk in progress shows its activity, location and expected completion without paying early. Quiet stretches need no model call. A meaningful interruption becomes the current situation and the old estimate stops being authoritative. Arrival, wages, the cuirass and the captain become committed history that a later scene can call back. Loss is possible only where the campaign already allows it.

**Forbidden shortcut (Vvardenfell).** No montage that grants armour or advancement without admitted time. No coins granted at the start of a shift or on a guessed completion. No teleport because the browser closed, and no travelling and guarding in the same hours. No invented reaction to a missed window without a ratified fallback. No silent protection of a character because of accumulated progress, and no lethal loss where the campaign does not allow it.

#### Why ordinary ChatGPT cannot provide this experience by itself

A plain conversational storyteller can say:

“After ten hours you reach Gnisis.”

It can say this immediately after the player chooses to leave.

It can also forget how much money the character had, change the distance later, accidentally restore an item that was sold, grant contradictory skills or compress weeks of advancement into the next message.

Offscreen RPG exists specifically to put authoritative application behavior between intention and narration:

**intend → commit activity → real time passes → interruption or completion → validate consequence → commit state → narrate the result**

That order is the selected [Causal spine](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/selected-architecture.md#causal-spine). A custom intention remains a future design on that heading. This contrast does not authorize a new loop or a provider call.

```mermaid
flowchart LR
  I[intend] --> C[commit activity]
  C --> T[real time passes]
  T --> X{interruption or completion}
  X --> V[validate consequence]
  V --> S[commit state]
  S --> N[narrate result]
```

The language model provides judgment and storytelling inside that loop. It does not get to erase the loop.

### `gameplay/long-life-benchmark-playthroughs.md`: Space benchmark

A pilot accepts a cargo contract whose journey takes sixteen real hours at the selected campaign pace.

Cargo is actually assigned to the ship. Fuel or other supported costs are committed consistently. Payment is not received until delivery.

The player goes to sleep.

During the night the journey may remain uneventful, encounter a mechanical problem, receive a distress signal or be interrupted by something that requires judgment.

Ignoring the distress call can preserve the original route. Investigating it consumes time and changes the situation.

Several days later, the player's modest ship feels valuable not because its statistics are large, but because they remember the contracts, repairs and risks through which they obtained it.

No dedicated galactic-economy simulator is required to create that attachment.

**Expected outcome (space).** Cargo assignment and supported costs are committed consistently at the start. The overnight journey is quiet or is interrupted by a situation that needs judgment, with rare narration. Investigating a distress call consumes time and changes the situation. Payment is committed on delivery. Attachment to the ship comes from remembered contracts, repairs and risks.

**Forbidden shortcut (space).** Payment before delivery. A galactic-economy simulator as a prerequisite. An abandoned or diverted leg still treated as delivered.

### `gameplay/long-life-benchmark-playthroughs.md`: Small or abstract benchmark

The same principle must survive settings where money, equipment and geography make no sense.

A microorganism may spend real time reproducing, moving through an environment or surviving an adverse condition. Its meaningful persistent state might be position, colony relationships, available energy, mutations or environmental facts.

An abstract entity might spend time forming connections, accumulating influence or completing some setting-specific process.

The software must therefore support durable activities, relevant state and consequences without assuming that every character has a wallet, armour slots, employment or human-scale movement. That commitment is Flexible settings and protagonists and World-independent foundation. In scope: the same machinery for a microorganism or an abstract entity. Out of scope: a new creature ruleset. These two beings are benchmarks, not required content.

**Expected outcome (small or abstract).** The same durable-activity, state and consequence machinery serves a microorganism or an abstract entity, with whatever persistent state its fiction supports (position, colony relationships, energy, mutations, connections, influence), in one bounded scene.

**Forbidden shortcut (small or abstract).** Inventing a wallet, armour slots, employment, a humanoid inventory or human-scale movement, or a new creature ruleset, to make the scene work.

### `gameplay/long-life-benchmark-playthroughs.md`: Routine-to-scene benchmark

Owner brainstorming on 2026-09-19: Batman in Gotham selects rest and then crime patrol before the player sleeps. Eight in-game hours of rest, a day's plan and a crime boss carrying a katana are illustrative, not mandatory mechanics or event content.

The admitted rest completes under its rules. The next permitted routine rechecks readiness and starts. Routine patrol checks record only outcomes supported by its captured scope; there are no fresh model calls for checks, logs, ordinary completion or a permitted queue transition. Preparing the plan may have needed generation earlier. One run can remain quiet throughout and still yield meaningful earned results.

In another run, a due occurrence or relevant state condition requests an unusual development. The runtime commits work up to that boundary and records one escalation. The Storyteller prepares a situation and meaningful options from those facts, such as the confrontation. It must not retroactively decide that the patrol was never performed or that a previously committed reward was unearned. The detailed scene and subsequent attempts use the same character/resources as the routine.

If the player is away, the visible policy determines whether to hold or apply a captured permitted fallback after a response window. No assumed consent to a whole generated battle follows from “patrol.” That withholding is What it must not do and [Decisions with deadlines](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md#decisions-with-deadlines). Batman, the katana and the eight hours are illustrative. After resolution, the remaining plan is revalidated; it may continue, be blocked or need replacement. Returning explains which results came from routine execution and which decisions were delegated. A delegated result here is still inside the **Proposed/Blocked** boundary in First playable scope—nonblocking, not ratified shared policy.

Contrast with the Seyda Neen life: conversation with a guard can reveal a destination immediately, while walking to Balmora takes actual time at the selected pace. Three real hours is an illustrative experience, not a global duration. Arrival commits only when the route rule succeeds. The trip can be entirely uneventful. A microbe's growth followed by migration, or an abstract entity's connection work followed by contemplation, should fit without a patrol/combat/calendar subsystem.

**Expected outcome (routine to scene).** A quiet run ends rest, starts patrol and records supported outcomes with no model call, and still yields meaningful earned results. A run with a due occurrence commits work up to that boundary, records one escalation, and the Storyteller prepares a situation and options from those facts. After resolution the remaining plan is revalidated, and returning explains which results were routine and which were delegated.

**Forbidden shortcut (routine to scene).** The benchmark fails if it requires a model call to end rest or start patrol, if a fixed probability effectively guarantees a constant string of dramatic interruptions, if restarting routines farms fresh event rolls, or if an unresolved event is skipped by the queue. It also fails if every positive consequence is forced through a timer: a real gift or supported immediate discovery is still a legitimate change.

### `gameplay/long-life-benchmark-playthroughs.md`: Chained journey with selected narration

Further owner brainstorming: travel from Seyda Neen to Balmora, sleep there, spend time chatting at its tavern, travel to the Gate, sleep, then travel toward Red Mountain. This is an illustrative itinerary, not a required route, geographic claim or content pack.

The accepted chain can keep the first arrival quiet, report the rest with a factual log, and request vivid narration at the Gate. A tavern entry can be an extended social routine, or its follow-up may open a conversation with choices. Optional events may arise during any eligible leg, several legs or none. Scheduled gate narration does not depend on winning an encounter roll.

One configured gate arrival narrates and starts the permitted rest. Another opens a consequential choice and holds the onward itinerary. A late descriptive passage reports the saved arrival rather than claiming the character is still at the gate. If an event changes route access or the player's intent, revalidate or explicitly revise the remaining legs while preserving committed travel and costs. The itinerary cannot award travel progress or arrival rewards a second time on top of its entries. That limit is Travel duration and progress and From intention to continuation. The place names remain an illustrative itinerary.

**Expected outcome (chained journey).** Each leg is committed once. The first arrival can be quiet, a rest can carry a factual log, and the gate can carry vivid narration or a consequential choice that holds the onward itinerary. A late passage reports the saved arrival. A changed route or intent triggers revalidation or explicit revision of the remaining legs.

**Forbidden shortcut (chained journey).** Cargo, travel progress or arrival rewards paid a second time because the itinerary lists them again. An abandoned leg that still completes. Narration that depends on winning an encounter roll. A hypothetical itinerary read as implemented geography or a content pack. Compulsory narration on ordinary completion.

Acceptance compares the same mechanical completion with quiet, narrated-and-continuing, and interactive-held policies. This prevents either compulsory generation or a blanket prohibition on consequence narration from becoming the architecture.

### `gameplay/long-life-benchmark-playthroughs.md`: Benchmark questions

When evaluating future features, ask:

- Does this preserve the difference between intending something and completing it?
- Can meaningful progress require real elapsed time without constant narration?
- Can an interruption invalidate or alter an unfinished activity?
- Are earned resources, relationships and consequences committed consistently?
- Does accumulated history make later choices more consequential?
- Can the same machinery support radically different settings?
- Are immediate actions still immediate rather than receiving artificial timers?
- Can the player leave and later understand what actually happened?
- Can meaningful loss occur when the fiction and campaign rules allow it?

A feature that makes these experiences harder to support should be treated with suspicion even if it simplifies the current fixture.

### `gameplay/rules.md`: Selected D&D subset

The repository's **selected current subset** is a small D&D-style package grounded in SRD 5.2.1 semantics. It is a supported proof target and optional family member—**not full Dungeons & Dragons**, not a license to invent ad hoc mechanics at runtime, and not a requirement on every story. A microbe, distant observer, or abstract consciousness may omit STR, DEX, HP, and inventory entirely unless authored content deliberately introduces analogous typed capabilities.

Within this subset: six abilities (STR, DEX, CON, INT, WIS, CHA); modifiers `floor((score - 10) / 2)`; named skill proficiencies; proficiency bonus; hit points. An ability check is d20 plus ability modifier, plus proficiency when applicable, plus **supported situational modifiers**, against a DC. **Natural 1 and natural 20 do not automatically fail or succeed** on these ability checks. **Advantage and disadvantage** each draw two d20s and take the higher or lower; opposing sources **cancel**, and repeated sources of the same kind **do not stack**. There is no mandatory currency, wage, or profession system in the selected subset.

Long-running work earns **rule-defined progress** at meaningful tick boundaries through a captured contribution contract (target, cadence, linked ability check). A boundary that fails a check or records check-only activity may consume fictional time **without** contributing progress. **Contribution**, **check**, and **cadence** remain distinct ideas: encounter occurrence and action success are separate checks; a quiet **wait** and **travel** are different process meanings in the admitted vocabulary. Typed start, pause, resume, and completion events, idempotence, and inspection of prior phases are owned by Activity history and resumption; this page retains only what the rules require for progress, interruption, and capacity.

Unfinished commitments are durable life, not disposable timer slots. Starting different work should suspend conflicting activity rather than erase earned progress. **Interruption** may block further ticks while retaining what was already committed. Abandonment and lost progress require explicit player intent or process/world rules the package actually supports—never generic lifecycle invention.

Aspiration toward broader D&D coverage stays distinct from what the subset guarantees today. Executable detail, fixture boundaries, and known exclusions are recorded in [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#supported-mechanisms-and-the-future-kernel) and [persistence and known limits](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits); treat those sections as the technical owner for implementation claims, not this page.

**Adverse example.** Claiming the product already implements full D&D because a fixture exercises a bounded subset misstates both licensing scope and observed implementation.

### `gameplay/rules.md`: Visible rolls and activity history

Players see an expandable **roll record** for completed checks the product permits to surface: purpose, dice shown, modifiers the player may know, DC when knowable, result, and applied effect. Animation illustrates an **already saved** roll—reload, narration retry, or pace change **must not roll again**. Hidden encounters must not leak future threats through the public roll log. Where a DC or modifier would disclose unknown facts, the public view **redacts** it; the **full private record** remains intact.

Repeated quiet checks may **group for display** without losing individual stored records.

**Activity history**—typed ordered lifecycle events, idempotent command handling, inspectable completion, and legible phase records—is durable game history governed alongside commitments. The binding lifecycle contract lives in Activity history and resumption. Roll visibility here covers only what may appear in the public or redacted roll log after a check is saved.

**Adverse example.** Showing an enemy's hidden DC in the roll panel before the fiction justifies that knowledge violates redaction; retrying narration to obtain a fresh d20 violates the no-reroll rule.

### `gameplay/rules.md`: Resumption, hidden rolls and private fact transitions

Later resumption of unfinished work must reference the **same commitment**, preserve **earned progress**, recheck **current prerequisites**, and reacquire **named capacity** where the rules require it. The generic lifecycle must not invent abandonment, decay, or lost progress. Ordered start, pause, switch, resume, block, interrupt, complete, abandon, and rule-defined failure events are specified in Activity history and resumption. The current runtime retains work across interruptions but does not yet enforce every capacity and lifecycle rule named here; [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits) records those gaps as observed limits, not as waived product requirements.

**Preview compatibility** is supported where an opening review exists, but **no rule here makes preview mandatory**. Where review is offered, it exposes **public labels** only. Private intentions, prerequisites, checks, DCs, process rules, and outcome branches stay private. **Start** copies the exact reviewed plans into the story; the browser later submits only the offer identity and selected path—not replacement mechanics.

Newly generated finite plans that write existing typed character facts must declare those writes by outcome branch; admission requires agreement with `fact.set.v1` in both directions. That metadata enforces mechanical coherence; it is not a parser that derives rules from narrative prose.

**Negatives.** Prose that says an item changed hands does not create or transfer it. Reload, narration retry, or pace change does not roll again. An approaching interruption may offer resumption of the same saved repair; it must not restart that repair at zero progress.

### `gameplay/time-and-autonomy.md`: (opening)

**When does fictional time move, what may continue while you are away, and what never advances without your acceptance?** This article is the single timing owner: admitted fictional duration, pace as presentation of accepted work, real-time response deadlines, ordered settlement at boundaries, pause and resume, and the narrow observed repeat and fallback cases. Gameplay rules owns which campaigns admit precise clock participation; Actions and commitments owns intention, admission, and activity lifecycle; Space and movement owns location truth and admitted transitions—route estimates here, not geometry.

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

| Concern                                | Owner on this page                     | Route elsewhere                                                                                                                                                              |
| -------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Activity admission and typed lifecycle | Timing of admitted intervals only      | Activity history and resumption                                                                                                                                              |
| Where characters are and how they move | Travel duration and progress estimates | Space and movement                                                                                                                                                           |
| Mechanical package and clock pin       | Boundary statement                     | Campaign configuration                                                                                                                                                       |
| Committed time implementation          | Evidence scope                         | [Chronology and activities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md) |

Where a mechanical clock is active, fictional time moves only by **permission to advance**: an accepted action, activity, or eligible entry in an accepted, captured plan. The world then follows its admitted clock with ordered consequences while the player controls pace and pause. Provider queues, browser refreshes, and narration preparation consume no fictional seconds. Bootstrapping or restoring a first scene does not invent elapsed world time because infrastructure took wall seconds. Forking from an historical scene reanchors from that scene’s admitted fictional clock and commitments on the new branch, not from the parent branch’s scheduler identities or leases.

**Owns:** when fictional time advances and what absence means for the player.

**Explore:** pace · clock and narration · calendars · travel · absence · pause · notifications.

In the **selected product target**, deliberate time investment remains a configurable experience, not a universal mandate—the owner clarified that direction on 2026-09-19. In **current realization**, the scheduler step length and its mapping from speed to fictional seconds are implementation fixtures owned by [ticks and tags](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/ticks-and-tags.md); they describe how eligible wall time earns fiction, not a player-facing definition of what “one tick” means in every story. The Storyteller proposes fictional effort and duration; the engine validates admission and derives real waiting from the captured pace. Canonical durations, horizons, and deadlines use explicit fictional seconds. Calendars, human day names, and festival labels are optional projections atop that coordinate.

Every clock-enabled mechanical offer declares its time semantics before acceptance. Conversation, observation, and combat attempts still consume admitted fictional duration even when choices appear in quick succession. Extended activities declare progress rules and cadences; productive work can earn contribution at boundaries, while a literal wait needs no contribution check. Different checks may be due at different boundaries. The runtime may batch quiet intervals or wake at the next meaningful boundary without requiring a model call each wall second. The [committed-time contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md) records which slices of this target are source-observed, which have named offline tests, and which remain unproved; that record is evidence, not runtime certification.

**Adverse example.** Elapsed wall time or an open browser tab does not earn productive contribution at a boundary; only the admitted check contract at that boundary may do so.

### `gameplay/time-and-autonomy.md`: Pace

For clock-enabled play, pace translates accepted work into waiting; it never rerolls outcomes or rewrites admitted effects. Faster play, instant resolution, a changed playback speed, and a resumed story all preserve the same costs, dice, and decision boundaries. A due world boundary is processed in order before fiction passes it. Time advances only through an accepted action, activity, or eligible plan entry. Encountering something at a boundary and succeeding at something remain distinct; nonproductive boundaries do not mint idle progression. With no accepted execution, the clock stays still even if the tab stays open or the player returns days later. Menus and reusable activity lists offer possibilities, not permission; only an explicit wait, rest, observe, or similar accepted choice can authorize progression the engine would not invent. The execution gate is [Permission to advance](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md#permission-to-advance).

During an accepted quiet interval, fiction can continue without fresh narration and with the browser closed, up to the accepted limit or the first stopping boundary. When a chain ends without a permitted successor, time stops. Manual pause, a required decision, and a blocking system failure each stop the affected execution on their own terms. Life in the world can span real months through successive finite commitments without a compulsory ending—but each span needs its own admission, not implied standing consent to risk, spend, or choice.

Players deserve intelligible expectations for fictional duration and real wait before acceptance. Estimates assume the situation stays as captured; an interruption replaces the old forecast with the new facts. Calendar-based pace presets require an explicit content mapping; they never imply Earth hours by default. Instant play removes wall waiting but still commits declared fictional duration and ordered settlement. Response deadlines are **real-time allowances** for the player, separate from fictional due dates; the [clock and speed contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/versioned-settings.md) owns rescheduling of captured pace revisions.

Contribution processes advance only the exact clock position. At a productive boundary, a captured check earns progress or not; a failed, check-only, or interrupted boundary may consume fiction without increasing productive progress, and pace changes cannot manufacture a reward. Displayed completion hints recalculate from current progress and plausible future checks; they are not promises or hidden deadlines. Changing pace must explain what happens to an in-flight wait or an imminent player deadline; the application must not quietly shift a response window while someone is mid-decision. Faster play can mean more generation per real hour, which spending controls must respect.

Eligibility and schedule semantics constrain opportunities without turning every story into a scheduling product. A goal may expire at one boundary; an activity may admit starts only inside recurring phases; a process may require sustained rate; a contract may expect attendance in named intervals. These meanings differ even when prose calls them all “schedules.” Only supported declarative terms over the campaign clock and optional calendar projection are admissible. The Storyteller may propose terms during setup; application validation admits them, and deterministic code enforces them at start and change boundaries. Prose such as “during daylight” explains until it references an admitted phase definition. The initial rule families stay small: one-time availability, recurring windows over a defined cycle, exact obligations on the world clock, and process cadence or rate requirements. Each rule states whether it applies at start only or continuously, and what closure means—reject start, pause, interrupt, expire, or mark missed. Unknown calendar semantics, arbitrary predicates, and executable model-authored schedules fail admission rather than defaulting to Earth rhythms.

**Normal example.** Switching to instant pace finishes wall waiting quickly but still runs the same ordered checks and consumes the same declared fictional duration before settlement.

### `gameplay/time-and-autonomy.md`: Clock, consequences and narration

Three pipelines stay separate: the fictional-second position advancing under permission, supported rules reaching their next boundary, and the Storyteller producing interpretation or prose when policy requires it. During a permitted routine, code may apply a known outcome and schedule the next boundary without a model call. Conditions that need judgment may request the Storyteller. Neither a UI refresh nor an ordinary state update obliges narration, a notification, or a new choice screen.

A plot beat scheduled on a fictional date follows the game clock; its estimated real arrival shifts when pace changes or the story pauses. A reply allowance for the player is a different contract. Label those expectations distinctly—a fantasy month name does not set wall-clock wait.

Pace maps only accepted execution to fictional seconds. Pause, decision holds, and absence of commitment halt advancement. Rate changes preserve earned progress, including fractional fictional seconds not yet rounded into a whole boundary. Scheduling the next meaningful boundary avoids compulsory per-second writes or provider calls; a duration estimate displayed in the UI does not prove movement, earned resources, or completion, and refreshing the page does not fabricate fictional elapsed time.

Choosing precedes performing and presenting. Reading options costs no fiction. Model latency is not fiction. If a chosen action admits five seconds of fiction at the captured pace while safe preparation takes thirty wall seconds, the action still consumes only its declared fictional duration; its countdown may complete while the screen still says narration is preparing. If prose is ready in two seconds, outcomes and next options stay private until the action’s execution boundary is satisfied. Safe overlapping preparation exists only under the narrow technical contract; activities with intervening mechanical outcomes may need to finish before consequence generation starts.

A supported rest interval can approach its next needs check while the screen stays unchanged; the check may yield a routine consequence or require a decision. That pattern is illustrative—it does not establish a universal hunger meter or mandate a subsystem per activity. Arbitrary model-invented routines still need a supported resolution policy or fresh interpretation; quiet presentation settings alone cannot make unsupported life free.

### `gameplay/time-and-autonomy.md`: Calendars, seasons and story deadlines

Calendar detail is a per-campaign choice. A story may track only elapsed cycles, a simple day count such as “Day 47,” or a named calendar with custom month lengths and eras. None requires a twenty-four-hour day, an Earth year, astronomical simulation, or a planetary model. Where “day” or “month” affects an accepted action, its definition must be admitted; prose alone cannot mint executable units. Calendar labels describe simulation positions; pace changes only the real wait to reach them.

Displaying a winter date does not automatically freeze rivers or shrink harvests. A supported scheduled transition may establish season conditions, alter route eligibility, or request a controlling scene. The same machinery can schedule festivals, sieges, or approaching catastrophes. Stories that need no seasonal effects pay no maintenance for them. Irregular seasons may follow explicit story conditions or one-off transitions without annual repetition.

A firm promise such as “the invasion begins in two months” needs a recorded origin, calendar interpretation, and due simulation position—two calendar months need not equal sixty days. Prophecy, rumor, or an unreliable narrator may stay uncertain; uncertainty must not silently become an exact countdown unless admitted. Known deadlines may be visible; hidden developments keep their information boundary.

Story deadlines consume deliberate fictional time. Reading, manual pause, and model latency do not eat preparation periods; accepted dialogue, travel, and training do. Finishing a long activity cannot jump past a due world event. A future date alone never starts the clock or picks a waiting activity for the player. Real-world promotional expirations remain outside the solo timing design. The [calendar and scheduled-world contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/calendars-and-world-time.md) implements ordinal or simple custom dates plus consequential scheduled boundaries; full climate simulation and arbitrary calendar programs are not prerequisites for the first playable target.

### `gameplay/time-and-autonomy.md`: Travel duration and progress

Travel expectations ground in established spatial facts, movement conditions, and character capabilities—not a fresh unconstrained estimate in each passage. Fictional travel duration and the player’s real wait stay separate quantities: presentation pace does not rewrite world distances or movement rules. Spatial truth, scene staging, and admitted transitions are owned by Space and movement; this section retains only timing, progress, and interruption semantics for journeys.

Interruptions must preserve authoritative progress and re-establish the situation consistently for every affected character. Elapsed duration is not universally proportional to map distance; routes may include stationary waits, varying terrain, or discrete transitions such as a portal. Initial movement and progress rules remain to be designed; straight-line interpolation for a map marker is not a product default. Paused real time must not create fictional travel progress, and estimates must not be treated as proof of arrival.

**Adverse example.** A paused journey does not advance toward arrival; presentation hold and manual pause both stop permission to advance until resume or an admitted interruption contract applies.

### `gameplay/time-and-autonomy.md`: Response windows and absence

Absence does not create a new decision. Without an accepted commitment, fiction does not advance while the player is away—unsupported silent “life” that invents progress remains out of scope. Running a story with the browser closed is part of the target when work was already admitted: ordinary waiting should not require repeated model calls, quiet intervals may surface as a single report, and long absence or exhausted budget needs an explained stop rather than fabricated advancement.

**Adverse example.** Closing the browser does not authorize a new choice, standing spend, or silent selection of the character’s next activity; only previously admitted finite work may continue under its captured contract.

Distinguish holding a scene briefly for a choice from explicitly pausing the story. Whether fictional danger continues during a response window must be stated, not smuggled—“ten minutes to respond” cannot secretly mean two. A development may request a response by a visible deadline under a supported policy. That countdown begins when valid options are published, never when generation starts. In the solo design, fiction remains held during deliberation. Expiry may select only a pre-authorized default and then run that default’s ordinary time and cost contract once; it cannot grant the action’s full result retroactively. Without an eligible default, retain the hold. The first playable milestone keeps indefinite decisions for the general case; timed default selection beyond narrow admitted cases remains a separate autonomy phase.

### `gameplay/time-and-autonomy.md`: Routine execution and event escalation

Where routine execution is admitted, progress proceeds through code—including applicable checks, bounded effects, completion, and permitted transitions. Deterministic advance and pure waits need no gratuitous dice. Mechanical settlement does not require generation; an explicit accepted follow-up may still request narration or a scene at completion or a milestone. Quiet configurations use factual summaries. Opening the page or polling progress must not implicitly request generation.

For example, rest followed by patrol can proceed without inference once both entries have supported, accepted mechanics. A patrol contract may cover routine outcomes and known costs within a declared area and risk envelope. It cannot settle arbitrary villains, invent permanent NPCs, or resolve unknown tactics without a supported rule or Storyteller interpretation. A check that nominates an unusual development may request a scene; it does not by itself invent that development’s facts.

**Occurrence** policy is separate from productivity and from writing style. Supported checks, meaningful state changes, or admitted plot leads may nominate developments. Selection weighs relevance, repetition and cooldown, pending events, and allowed generation cost. No model call is needed merely to ask whether a model call is needed. Increasing clock speed or polling frequency must not add random opportunities; restarting the same routine must not reset event exposure or bypass a cooldown. No event is a valid outcome—a surprise quota would turn quiet life into compulsory drama.

Before handing off to interpretation, commit resolved effort and costs and stop incompatible progress at the event boundary. When generation is unavailable, hold visibly or apply only an already admitted safe rule; do not narrate committed hazards away. An optional, not-yet-established story opportunity may be declined without undoing facts, but committed dangers cannot be dropped because generation is inconvenient. Broader continuing-danger and group policies await separate design; they are not inferred from player count.

### `gameplay/time-and-autonomy.md`: Bounded plans for absence

Companion-like continuous life after a finite commitment ends is a **target**, not an automatic right. It requires separately selected standing permission with explicit risk, spend, and response limits—not implied consent when the browser closes.

The full absence queue described in historical planning remains **proposed**, not selected product law. Canonical minimum: an unanswered decision stays open, and fiction does not advance without acceptance. Unsupported behavior includes a model that silently chooses the character’s next life while the player is away. No unbounded actor or provider authority follows from deferred queue semantics.

**One quiet repeated watch** is evidenced as a narrow fixture identity, not a general standing-life promise. Application code admits at most three identical quiet `clock-wait.v1` iterations on an existing accepted plan, with a hard fictional horizon, using comparators over repeatable unbounded quiet waits—not a second autonomy engine. Plan state lives on the campaign row as `acceptedActivityPlan` JSON; successor advancement and owner-bound cancel live in application campaign modules. Disposable proof at `ec73a535` exercised horizon, cancel, obligation block, rejection of a fourth iteration, idle stories accruing no time, and `cancel-pending` behavior in `tools/api-integration/legacy-engine-tests/gm03-quiet-repeat.live.test.mjs` (relocated test source; original receipt predates relocation) (reported 6/6 PASS in repository notes). That run does not certify altered mid-plan entries, non-quiet effects, changed offers, stale cancel revisions, or an active decision hold. The technical slice is [One quiet repeated watch](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/authority-and-transitions.md#one-quiet-repeated-watch). Productive routines, check settlement, resource revalidation on each start, combat or social standing life, and full queue semantics remain design direction only. Restoring or extending that fixture is not part of this article; the named test file and revision are historical evidence only.

The **proposed queue** is a small sequence of intentions over supported activities, with an explicit horizon or terminal condition and risk or resource limits. Entries are conditional instructions, not promises that future prerequisites will hold. Admission of each next entry rechecks the then-current actor, location, resources, capacity, and unresolved decisions. Waiting entries claim no future resources by default. Unsupported or blocked entries stop with a reason unless the player explicitly chose a supported skip or fallback. An interactive event suspends incompatible queued transitions; the next activity cannot start behind an unresolved fight. After resolution, revalidate remaining intentions and resume only when captured policy permits. Queue completion follows accepted policy—it cannot silently invent a new agenda or begin an idle-time allowance. Maximum unattended horizon, reporting, response permissions, and spending permissions stay separate concerns.

### `gameplay/time-and-autonomy.md`: Pause and resume

Pause is the player’s control over permission to advance. Explicit pause stops progression and decision countdowns within its declared scope. Nothing may advance the story behind pause: a generation already in flight must not publish a consequence that moves fiction past a paused story. Resume restores the situation and leaves the remaining opportunity to respond. Paused time never counts as a missed decision.

The player can always see why time is not moving, including when a pause request is still being processed. Distinguish manual pause from a hold because generation failed, allowance ran out, or no permitted default exists. Fixing a system problem must not silently undo the player’s pause. Retry continues the unresolved situation and does not repeat an outcome that already committed.

A solo story may grant pause to its player. Shared pause, response-window duration, whether fiction continues during a window, and permitted defaults are four separate policies—do not derive them all from player count or one multiplayer flag. A campaign exposes a supported combination at entry; arbitrary combinations are not necessarily coherent. Changing policy must not retroactively shorten an already published response opportunity. Large-world local holds and simultaneous scenes remain outside the first release; shared pause, deadline, default, and continuing-danger matrices stay **deferred**, not inferred from headcount.

### `gameplay/time-and-autonomy.md`: Notifications and reliability

Notifications report an actual development or an available decision; they are not authoritative truth. Delivery may be late or fail; the current story view wins. Following an old notification should show what happened and what is possible now.

Scheduling must survive service restarts. Multiple devices, duplicate deliveries, or a choice arriving near its deadline must still yield one coherent result. Quiet hours and notification preferences control contact; reducing autonomy or pausing the story requires a separate explicit choice, not a hidden side effect of muting pings.

### `gameplay/time-and-autonomy.md`: Mechanical activities

Scoped examples clarify cadence without mandating a model each tick. Five game hours of work may produce five hourly checks and earned outcomes; twenty game hours of travel may produce twenty encounter checks, all quiet. Those checks run in code without hourly inference. Activity cadence is a rule and content choice, not a universal tick for conversation or combat. See game rules. Faster or instant play preserves costs, dice, and decision boundaries. Commitment shape and resumption obligations live in From intention to continuation.

### `storyteller/behavior-and-quality.md`: Ordinary life and absence

Looking after a character across several real days can be the experience. A **quiet idle may stay quiet**. Where a routine has already been admitted and a prepared opportunity allows it, that routine can move forward with **no model call**.

How often something unusual happens and how severe it is when it happens are **separate preferences**. A low rate of incidents must not freeze ordinary progress. Repeating a routine must not, by itself, escalate danger merely to keep the plot busy. Nothing here requires a clock, a drama beat, or a model call for a quiet stretch to be legitimate. When a story has selected rules or time, those contracts still apply; a narrative that has not selected them remains a valid way to play. Broader ordinary-life rhythm sits in ordinary life and Storyteller scenes.

### `storyteller/behavior-and-quality.md`: Falsifiable principles (adopted)

These ten principles are adopted product tests. The first nine were adopted earlier; **Creative corpus** was adopted by owner decision on 2026-12-05. **Time and rules** rows are evaluated only when the story has enabled those configurations; a narrative-only story does not fail them by lacking a clock or ruleset. Lethal risk and free-intent play stay behind their own policy gates; a `nonlethal` scope is a limit of that realization, not a universal moral rule.

| Principle                 | Holds when                                                                                                                                                                                                             | Fails when                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agency                    | Meaningful intent is carried by an authorized choice                                                                                                                                                                   | The model paraphrases the choice into a different act, or forces a climax the player did not take                                                                          |
| Earned time               | Admitted work or travel takes the time that was admitted, and completion is tied to that source                                                                                                                        | “I begin working” instantly becomes earnings                                                                                                                               |
| Durable memory            | A gift, a promise, or exact wording can matter later because valid evidence still supports it                                                                                                                          | Vague or wrong recall invents who gave or received                                                                                                                         |
| Creative neutrality       | A quiet, chaotic, or severe profile realizes the commitments of that profile                                                                                                                                           | One shared prompt always enforces the same density of drama                                                                                                                |
| World neutrality          | Perception fits the forms the world actually has; inapplicable humanoid defaults are left out                                                                                                                          | Every story assumes a tavern, hands, and an inventory                                                                                                                      |
| Rules as reality          | Typed abilities, checks, and receipts constrain what prose may claim                                                                                                                                                   | Prose grants an item or success the rules did not commit                                                                                                                   |
| Ordinary life and absence | A routine can proceed without a compulsory model call, and quiet stays quiet                                                                                                                                           | Every minute of the clock runs a model                                                                                                                                     |
| Privacy and visibility    | What the character knows is distinct from a private possibility the writer is considering                                                                                                                              | Retrieval shows a secret future intention as fact                                                                                                                          |
| Cost and reliability      | An explicit policy bounds every model round                                                                                                                                                                            | A second spend happens in secret, or a depleted tier is narrated as if still funded                                                                                        |
| Creative corpus           | Across sustained play, the story's supporting documents establish useful foundations and develop coherently. Earlier material informs later passages. Facts, reports, possibilities and discarded ideas stay distinct. | Sustained passage-only storytelling. Empty or duplicate documents. Meaningless revision churn. Plans presented as events. Every individual turn forced to write documents. |

### `storyteller/behavior-and-quality.md`: Narrative initiative

Stored passages and a private narrative intention do not prove that a long life stays coherent or enjoyable. This section selects permission to author developments inside **admitted** world changes. It does not make multi-step memory exploration the live default, and it does not claim sustained creative proof STATUS still lists as unproved. Treating a discarded plan as truth, or producing a turn that cannot be reviewed against the declared profile, is a quality failure. Cost notes and unratified experiment notes stay in [product-reality economics](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/product-reality/ECONOMICS-2026-11-18.md); that page authorizes no spend.

The writer is not limited to extrapolating the last player action. When the campaign’s selected direction permits proactive authorship, the writer may keep a private, revisable narrative intention and introduce a development the character’s immediate routine would not have produced. A player may spend the day fishing while a war begins or a meteor approaches; the writer may make that pressure real through an admitted world change. Authority limits still apply, including the prohibition on deciding that the character heroically stops the threat.

A **grand arc is optional**. A campaign may prefer observation, ordinary life, or a farming rhythm with nothing cultivated toward a climax; then the writer must not invent looming destiny to manufacture momentum.

**Profile versus direction:** the profile supplies voice, taste, rhythm, and the default for initiative. The campaign owns current direction, open threads, and scheduled developments. Changing profile mid-story does not erase an established threat, and does not turn a possibility into fact.

A private narrative intention is not executable future state. A possible invasion stays noncanonical guidance until introduced. A development that must come due at a supported time uses an **admitted world obligation**—planning prose, including Markdown, does not schedule itself. Player availability, notifications, and spending limits constrain operations; they are **not** a measure of how much misfortune the character deserves.

### `storyteller/profiles-and-settings.md`: Settings with distinct meanings

Eight independent controls shape creative direction. None should be collapsed into a single hidden “vibe” or “eagerness” knob.

| Setting              | Representation and meaning                                                                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tone and themes      | Tags and bounded player-written guidance: melancholy, absurd comedy, domestic life, exploration.                                                                                                                       |
| Activity emphasis    | Weighted preferences or ordered categories—economy, growth, social life, adventure. These guide opportunities, not compulsory character actions.                                                                       |
| Dramatic rhythm      | Named policy and guidance for quiet stretches, scene density, and transitions.                                                                                                                                         |
| Narrative initiative | Named policy and bounded guidance for whether the Storyteller should merely respond, cultivate occasional larger developments, or actively maintain a directed narrative. It may explicitly select no grand narrative. |
| Surprise frequency   | Supported policy for how often eligible incidents are checked or triggered; independent of their severity.                                                                                                             |
| Surprise character   | Descriptive guidance for how conventional or strange developments may be. Not a replacement for the random-number generator.                                                                                           |
| Risk permissions     | Typed limits on allowed consequences and unattended decisions. Creative text cannot override them.                                                                                                                     |
| Pace                 | Explicit game-time and real-time mapping, separate from dramatic rhythm and response allowances.                                                                                                                       |

Not every control is a number. Expose a small understandable editor first, with advanced bounded text and tags, rather than dozens of unexplained sliders. Saving a preset stores data, not another agent implementation. Applying a different preset replaces its **creative profile defaults**; show the effective result before saving. Preserve separate **campaign direction** choices—campaign clock, risk, and pinned mechanical boundaries—unless the user explicitly changes them.

Distinguish these layers:

- **Creative profile defaults** — what a named preset contributes to tone, rhythm, initiative, and similar writer-facing guidance.
- **Campaign direction** — opening intent, explicit “no grand narrative,” and other story-level choices that can override a preset.
- **Explicit overrides** — typed player edits that replace defaults for specific fields.
- **World truth** — admitted facts, pinned packages, and campaign canon; not adjustable by tone alone.
- **Model route, effort, and entitlement** — which models, budgets, and tool surfaces the server allows; never widened by creative prose.

Creative temperament, limited initiative, private possibilities, canon invention, and funding or tool permissions are different controls. A profile's voice does not grant canon invention. Initiative does not make a private possibility true or choose the player's response; it only permits the Storyteller to cultivate pressure. Funding and tools stay with [Provider and budget boundary](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/operation-and-controller.md#provider-and-budget-boundary).

Narrative initiative is not surprise frequency: a rare meteor can be part of deliberate long-range direction rather than a random incident, while a high-surprise slice-of-life campaign may contain many small disruptions and no central arc. Explicit campaign choice, including “no grand narrative,” overrides a preset default.

**Resource controls** are separate from creative presets. Account usage policy defines allowed models, context and output sizes, exploration effort, optional narration and maintenance allocations, spending windows, and recovery settings. Players may lower their limits; creative guidance or a dramatic-rhythm setting cannot enlarge account authority. Keep a few understandable presets backed by independently bounded controls—not one “eagerness” slider that secretly increases every kind of spending. This resource-policy layer is prepared, not yet implemented in the editor.

### `storyteller/profiles-and-settings.md`: Changes during play

A settings save creates a new **immutable revision** with an understandable effective boundary. By default a creative change governs the next uncommitted action. Everything already committed keeps the settings it captured.

- Admitted actions and their retry artifacts retain captured settings. An existing menu remains an honest offer: selecting it uses its captured mechanical commitments, while the next resolution may use newly active creative settings.
- **Pending generation** and **prepared arrival** are not discarded, regenerated, rerolled, or re-paid merely to adopt a new tone. Explain when an existing activity finishes under earlier settings.
- Settings can be saved while an activity runs but cannot undo its outcomes or reroll its checks. Later hourly segments keep that activity's captured rule and encounter plan; a new style applies after completion or a supported interruption. This predictable first implementation avoids continuously invalidating paid preparation. Immediate interruption and replanning may be a later explicit action; a settings save never implies one.

Initial campaign configuration pins enabled mechanical packages and precise-clock participation (E2). A separately selected migration—not an ordinary settings save or fork—is required to change that boundary. Allowed creative and explicit **pace** changes retain their existing captured policy.
