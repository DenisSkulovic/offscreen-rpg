# Gameplay and Storyteller concepts

These words are the shared vocabulary for product descriptions and for the contracts that implement them. They separate what the player experiences, what the Storyteller proposes, and what the software stores. A definition is selected meaning. It does not require a new table or class for every term. Runtime notation lives in the [execution language](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/authored-scenarios/execution-language.md). What is actually realized lives in [STATUS](../../../STATUS.md).

**Workbench** is product vocabulary for the private mission research and draft workspace historically called **Workdesk**. It is not a player-facing editor, new service, entity, or API.

## The Storyteller and Game Authority

The **Storyteller** is a writer with persistent knowledge. It is not an immortal chat session, and it is not Game Authority. For an opening or a continuation, the selected investigative target gives it a small pinned orientation. From those pinned roots it may inspect the rooted Library, search and compare exact pinned sources, consult versioned writing skills, keep a durable Workbench, use tools, revise drafts, and delegate a bounded research or editorial question to an optional independent assistant. It decides how much of that work the mission needs. The product requires no fixed number of model rounds or agents. A simple scene may need almost none. This is the selected target, not a claim that a general agent already runs. STATUS records what is realized. Craft and limits are in [Storyteller behavior](../storyteller/behavior-and-quality.md).

The Workbench is private and reconstructable. It is a workspace for one Storyteller mission, durable across retries of that mission, and provisional. It is not another world authority. The **Library** is the admitted, versioned collection of story knowledge: sources, private creative records, and published material. It is not one giant prompt and not a permission-free filesystem. Descriptive Markdown and structured mechanical documents are different kinds of content. A rendered or serialized Markdown projection cannot by itself settle a protected quantity, an ownership, or a receipt. Transactional authority and the selected structured-document migration stay with [canonical documents](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/canonical-documents-and-packages.md#one-owner-per-kind-of-truth).

A **Storyteller mission** ends by proposing a scene, choices or intentions, and any source changes that should accompany them. **Admission** is the gate. Game Authority validates what may become authoritative and publishes one coherent outcome. The Storyteller never owns a mechanical result.

A published scene is a historical boundary, not only prose. It is tied to the exact admitted Library, fictional state, clock, effective creative and rule pins, choices, and active fictional commitments at that point. It can be reviewed, and the selected fork experience can branch from it, without replaying the writer. Internal reasoning is not player-visible history. Hidden chain-of-thought is not a persistence requirement.

## Player and world concepts

The Storyteller is a product identity. The selected design realizes it through purpose-specific tasks, creative configuration, and application logic. A fresh task reconstructs its context from durable evidence. It does not inherit an indefinitely growing agent chat. Reconstruction has to preserve an interaction that is still unfolding, including nonverbal or nonhuman communication. Dialogue is story evidence. Gameplay does not have to look like human chat. The bounded request policy is [active-scene continuity](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/request-context-and-cost.md#active-scene-continuity-and-disposable-task-conversations).

| Term | Meaning | Boundary |
| --- | --- | --- |
| Intent | Verbatim player purpose, including a Story Prompt used to begin or redirect creation | Authoritative as intent, not automatically a fictional fact |
| Prepared experience | An authored playable package with its own Library, starting constraints, and optional customization | Not a text seed attached to a generic wizard |
| Library | Persistent, navigable, versioned story knowledge | Not one prompt and not an open filesystem |
| Workbench | The writer's private reconstructable research and draft workspace for one mission | Durable across mission retries; provisional, not canon |
| Writing skill | Versioned craft guidance the Storyteller may load when useful | Cannot grant runtime permissions, money, clock authority, or tools |
| Research assistant | An independent bounded context commissioned for a separable question | Returns evidence or proposals; does not publish canon |
| Story / campaign | The continuing playable narrative, with its history, rules, and settings | Story is the player-facing subject; campaign is the existing authority concept. No permanent protagonist, planned plot or compulsory ending is required. |
| Narrative viewpoint | The subject or voice through which material is told; can be intimate, broad or changing in the product horizon | Not actor knowledge, player identity or permission to decide |
| Player participation | The relationship of the human player to the story, including role-play and, in later supported experiences, broader or changing agency | Not a grant of control over every presented actor or an independent state authority |
| Narrative direction | Campaign-owned Storyteller intent for pressures, themes, or developments, when settings permit one | May be absent; a revisable private strategy, not a promised sequence and not authority over the player's choices |
| Situation | The relevant present circumstances, plus the possibilities currently authorized | Changes through committed actions, events, and work; prose alone cannot fabricate mechanical progress |
| Scene | The local dramatic or perceptual context: this conversation, confrontation, visit, or stretch of experience | Can span several Storyteller turns and activities; no mandatory start and end machine, and no required clock duration |
| Committed scene | The published historical boundary: admitted state, pins, choices, and commitments at publication | Not every model round and not every passage; reviewable without replaying the writer |
| Narration | Prose that presents a situation or explains an outcome | Presentation, not an instruction that mutates game state |
| Decision point | A currently open opportunity to choose among authored options | Deliberation holds the fiction; in clock-enabled play the accepted action owns the elapsed time that follows |
| Offer | The concrete authorized choices and their private admitted plans | A reusable activity offer can survive through fresh projections without a new Storyteller turn |
| Action | The player's selected intention, resolved by supported rules with explicit time semantics when clock-enabled | In clock-enabled play atomic resolution does not mean zero fictional duration; starting or resuming an activity commits its work rule |
| Execution | A durable accepted action or active activity that authorizes a bounded span of progression | Shared clock authority, not a second clock and not a table required for each action family |
| Calendar | A defined reading of simulation positions as days, dates, and optional era labels | Does not advance time or cause seasons by displaying a date; optional for a campaign |
| World obligation | An admitted scheduled condition change or development at a simulation boundary | Joins shared execution settlement; no independent permission to advance the clock |
| Activity | A durable commitment extended over eligible game time | Progress follows its admitted rules: contribution, literal waiting, or another supported process |
| Event | A committed development in the world, such as an arrival | May prompt a Storyteller turn; not every turn requires a new event |
| Report | An account of a result that is already committed | Does not create current choices or take control of ongoing activity |
| Commitment | An accepted plan or ongoing activity the player has authorized under explicit bounds | Cannot choose responses at a decision point or override fresh situation authority |

Four distinctions keep these words from collapsing into each other.

- **Scene** is descriptive context. A new passage can describe the same scene. One scene can hold several turns, events, and decisions, or no dramatic event at all. Ordinary dialogue can warrant a turn without pretending a new incident happened. A **committed scene** is the published boundary, not a synonym for the situation the player is still inside.
- **Decision** is the moment of choice. Deliberation holds the fiction. In clock-enabled play the accepted action owns the elapsed time that follows.
- **Activity** is a commitment extended over eligible game time. Immediate dialogue choices and single attempts are actions, even when they share mechanical policies with activities.
- **Authority** decides what becomes true. Narration, reports, and Storyteller proposals present or suggest. Only committed actions, events, and work change the situation.

The [storytelling-form vision](vision.md#storytelling-form-and-participation) selects the broader product horizon, not a new executable contract. Multiple perspectives and eras, changing participation and director-level interventions remain future capabilities. Publication order need not be the same as the fictional era being narrated; retrospective reading or narration does not itself mutate current authority. These terms do not require new tables, a new scene lifecycle, or chapters.

## Execution and storage concepts

These terms name responsibilities behind the player-facing words. A stored label is not an extra product object.

| Term | Responsibility |
| --- | --- |
| Storyteller mission | A captured unit of work with a purpose and an output contract: opening, continuation or consequence, historical report, or future memory maintenance. Also called a Storyteller task where a contract already uses that name |
| Storyteller turn | The logical task that prepares a playable situation; its result is not current until publication |
| Model round | One model request and response inside a task; retrieval and repair can take several rounds for one turn |
| Publication | Admission of a valid result into current gameplay or historical reporting, under that result's consistency rules |
| Passage | A recorded unit of published narration; it keeps its identity and provenance in history |
| Receipt | The exact accepted command or settled mechanical outcome, including the relevant rolls and effects |
| Memory segment | A bounded source range used for extraction, indexing, or summarization; an internal storage concern |
| Summary | A derived, source-linked account of selected history; it may be regenerated without changing that history |
| Canonical document | A versioned authoritative document for its declared role; a summary stays derived, while a published source preserves original prose |
| Story fork | A new story copied from one exact committed position; lineage records provenance, later mutable state is independent, and neither branch is automatically canonical |
| Pinned roots | The small orientation and the exact source roots a mission may treat as starting evidence; not a license to read the whole Library or to treat an unpinned file as canon |

A file is not automatically a scene, a turn, an event, or a unit of time. One turn may consult many documents. A scene can be represented by several passages. A memory segment can split a long conversation without ending it and without making the player wait. Creating a summary never gates progress merely because a segment reached a size threshold. Missing required evidence has its own recovery rule. One model call is not one turn, one passage, one scene, or one file.

Dated storage labels such as `result.scene` and `story_passage` are internal names. They add no scene lifecycle and no second turn engine. The one current path that can publish both a present passage and a later arrival from the same result is a dated realization, with its scope recorded at [execution and storage concepts: dated realization](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/operation-and-controller.md#execution-and-storage-concepts-dated-realization-of-the-vocabulary). STATUS records what those names currently cover.

## Worked example: one conversation, several decisions

This specimen is clock-enabled. The durations belong to these offers. They are not a universal timing rule, and they are not a recorded live run. They do not prove that every finite action is implemented. The contract they illustrate is [committed time](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md).

At fictional second 600 a stranger arrives while Mara repairs the beacon. The activity records the progress it has earned. The event creates an interaction hold.

1. The arrival turn prepares narration of the arrival and offers "Ask who sent you" or a supported withdrawal. Publication creates the first passage and the first decision point.
2. The player asks. In this offer the exchange costs 60 fictional seconds. Execution advances the world to second 660. The next turn presents the receipt, narrates the claim, and offers inspection of the badge or disengagement. That passage and that decision are still the same conversation.
3. The player inspects the badge for its admitted 90 fictional seconds. The engine records the supported d20 result once and commits the outcome at second 750. The following turn describes that result and offers the next passage and decision. It cannot reroll to obtain a more convenient story.
4. The player resolves the confrontation. The last turn publishes the explicit activity handoff. The player selects authorized work or continues another available interaction.

The interrupted beacon earns no labor from the conversation, even though the world advances through the accepted exchanges. Player deliberation and model latency add no fictional time. One scene holds several turns, passages, and decisions. It does not become a chapter.

In another run, a wait finishes quietly: a receipt, updated state, and perhaps the next authorized activity, with no Storyteller turn. A report can arrive later without opening a decision. A microbe sensing a changed environment uses the same distinctions without a conversation, a town, or a human identity. The application doing that quiet completion need not be a human writer.

## What the game does not assume

There are no chapters in the game model. Do not create chapter identities, completion triggers, scheduling, file partitions, generation tasks, or player-facing chapter navigation. An earlier informal use of the word named a Storyteller interaction. It was not a feature request.

Use passages for original published text, source-bounded memory segments for internal summaries, and topic or identity links for navigation. Do not rename "chapter" to "episode" and keep a mandatory narrative arc. Existing "episode memory" wording means a derived memory segment only. A continuous life can change tone, pace, and focus without passing through a literary container.

Summaries are bounded evidence aids. They are not checkpoints, and they are not mandatory gameplay containers. Hidden reasoning is not a history the product must store. A clock is not assumed: the worked example above applies only where that campaign's offers admit durations.
