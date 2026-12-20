# Story Play requirements

Component requirements of `@offscreen/story-play`, ID prefix `SP`. **Owns:** a story's progression: starting it, the Storyteller's steps that write its passages, the private workspace of each step, the atomic publication of a passage with its Library changes, the participant's commands on a story, and the reads of a story and its history. **Does not own:** story identity, membership and configuration ([Stories](../../../packages/domain/stories/REQUIREMENTS.md)); profiles and writing skills ([Storyteller](../../../packages/domain/storyteller/README.md)); prepared experiences ([Content Packages](../../../packages/domain/content-packages/README.md)); documents, versions and editions ([Document Collections](../../../packages/platform/document-collections/REQUIREMENTS.md)); the agent turn ([Agents](../../../packages/ai/agents/REQUIREMENTS.md)); one model step ([Models](../../../packages/ai/models/CONTRACT.md)); money ([Usage](../../../packages/commerce/usage/REQUIREMENTS.md)); features ([Entitlements](../../../packages/commerce/entitlements/CONTRACT.md)); HTTP ([API](../../../apps/api/REQUIREMENTS.md)); screens ([story-play-web](../../../packages/web/story-play/REQUIREMENTS.md)).

## Purpose

Let a story move forward one passage at a time, exactly as the [story specification](../../../docs/product/story/options-and-choices.md#purpose) describes: a participant begins a story or steers it, the Storyteller researches the story's Library and writes the next passage in a private workspace, and the passage is published with its Library changes as one fact that is never changed afterwards. Consumers: the API (commands, reads, the progress stream, development inspection), the Worker (durable execution and recovery), the browser packages (request and response shapes) and the migration registry (persisted relations).

## Required behavior

### Starting a story

Constrained by [beginning a story](../../../docs/product/story/configuration.md#beginning-a-story), [starting](../../../docs/product/experience/story-creation.md#starting) and [one start, one story](../../../docs/product/experience/story-creation.md#invariants).

- **SP-11** A signed-in actor can start a story from a Story Prompt, optionally naming a Storyteller profile revision they may select (its profile and revision number, as the Storyteller's selectable catalogue reports them), the creative settings for the story without a ceiling, and up to the reference Libraries [Stories](../../../packages/domain/stories/REQUIREMENTS.md#bounds) allows. A profile revision they may not select is refused with `profile_unavailable`. Nothing else is asked for. The story is created through Stories, with the actor as its only participant.
- **SP-12** Where no profile is named, the story uses the current revision of the built-in `novelist`. If that revision is unavailable, the start is refused with `profile_unavailable` and nothing is created ([default](../../../docs/product/storyteller/profiles-and-settings.md#profiles)).
- **SP-13** A signed-in actor can start a story from a listed prepared experience by naming its exact pin, with only the customization that experience exposes. A stale pin, or a customization the experience does not expose, is refused with `experience_unavailable` or `customization_not_offered`, and nothing is created.
- **SP-14** A prepared start copies the experience's material into the story's own Library and publishes the experience's authored opening as passage 1, in the start's own transaction: no Storyteller step, no model call and no financial operation; the experience's documents are ordinary, never spoiler-sensitive, because they are the premise the participant chose ([prepared experiences](../../../docs/product/story/configuration.md#prepared-experiences), [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior)). Later changes to the experience never reach the story.
- **SP-15** A Story Prompt start creates the story and admits its opening step in one transaction, or does neither (admission rules: [Admitting a step](#admitting-a-step)). The opening step writes passage 1 and the foundation of the story's Library together.
- **SP-16** A start is identified by the actor and a client key, with the equality and conflict rules of [Stories' creation idempotency](../../../packages/domain/stories/REQUIREMENTS.md#required-behavior). Repeating it with the same request returns the same story and step, with no new effect, however the earlier response was lost; the same key with a different request is refused with `start_conflict`, and nothing changes.
- **SP-18** After a lost start response, the actor can read the state of that same start by its client key: not found, being started, failed (with its retry), held, or playable with the story to open ([starting](../../../docs/product/experience/story-creation.md#starting)). Not found means not committed when read, not that the start can no longer commit: repeating the same start (SP-16) resolves it, by replaying it or admitting it once. Losing the key on a device is not proof the start never happened; the story list (SP-97) also shows it.
- **SP-19** A refused start keeps nothing on the server: no story, no prompt. The browser keeps the participant's text (the [Stories web set](../../../packages/web/stories/REQUIREMENTS.md) owns that), so the participant can submit it again.
- **SP-17** The Story Prompt reaches the Storyteller exactly as Stories stored it, without truncation, normalization or rewriting ([the prompt is kept](../../../docs/product/experience/story-creation.md#invariants)).

### Continuing a story

Constrained by [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story) and [one choice, one continuation](../../../docs/product/story/options-and-choices.md#invariants).

- **SP-20** A participant with play capability can continue the story by choosing one option of its current passage. The command names the passage and the option.
- **SP-21** A passage has at most one continuation. Once a continuation of the current passage has been admitted, a command for that passage with a different offered option is refused with `already_chosen`, and nothing changes. Concurrent commands for one passage leave exactly one admitted.
- **SP-22** Repeating the command that admitted a continuation returns that continuation and its current state, with no new effect, whatever has changed since: the maximum, the allowance, the features, another step's progress or the story's passage. The identity lookup (this passage, this option) runs after the actor's read and play authorization (SP-33, SP-99) and before every other admission check of SP-31 to SP-38, so a replay is never refused for a reason that arose after its admission, and is never answered to an actor who may not play. The same holds for a repeated start (SP-16) and a repeated retry (SP-41).
- **SP-23** After the identity lookup of SP-22, a command that names a passage other than the current one is refused with `out_of_date`; then one that names an option the passage did not offer, with `not_offered`; then SP-21 applies. Nothing changes. Apart from the replay of SP-22, an option of a past passage never starts a step from any surface.
- **SP-24** The continuation keeps the chosen option exactly as it was offered, and the step's Storyteller input carries it as the attempt the participant chose ([honoring choices](../../../docs/product/storyteller/role-and-authority.md#honoring-choices)).

### Admitting a step

A **step** is the Storyteller's work toward one passage: the opening step of a Story Prompt start, or one continuation. Constrained by [charges and spending](../../../docs/product/policies/charges-and-spending.md), [access and entitlements](../../../docs/product/policies/access-and-entitlements.md) and [financial integrity: admission](../../../docs/system/financial-integrity.md#required-behavior).

- **SP-30** A step's admission and the opening of its Usage operation commit together, or neither does. A refused command leaves nothing behind.
- **SP-31** The step's cap, the most it may draw, is computed by the server from the story's execution policy, for the actor's own payer account and the story's fixed mode. No client value, prompt, profile or model output sets or widens it ([who pays](../../../docs/system/financial-integrity.md#required-behavior)).
- **SP-32** A command that starts a step carries the maximum the participant was shown for it; that echo is the participant's agreement ([no separate cost confirmation](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much)). If the step's current maximum is higher, the command is refused with `maximum_changed`, and nothing changes. If it is lower or equal, the step is admitted at the current maximum, so the cap never exceeds what the participant agreed to.
- **SP-33** Only a current participant with play capability can start a step; reading, administering or inspecting a story grants none ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
- **SP-34** A live step is admitted only after Entitlements' `checkFeature` for `live_writing` answers `held`; otherwise Story Play refuses with `live_writing_unavailable` ([ENT-2](../../../packages/commerce/entitlements/CONTRACT.md#required-behavior)). No count of the account's earlier steps limits admission: an account that holds the feature and is funded and unrestricted is admitted however many steps it has started.
- **SP-36** Usage's account-limit refusal becomes `allowance_used_up` and its platform-limit refusal `writing_unavailable` ([USG-10](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior)). The refusal never describes a one-time allowance as renewing.
- **SP-202** Every writer route, live and scripted, names its billing supplier; a route configuration without one does not parse. One function derives a route's Usage route (source `llm`, the supplier, the route's model) and its execution host (the route's provider); admission declares that Usage route as the operation's one allocation, with the step's cap, and reservation reserves under the result of the same function, so one configuration yields one route in the API and the Worker ([USG-9, USG-16](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior)).
- **SP-203** The Worker refuses to start a mode whose route names a supplier other than the one that mode's transport bills through ([MOD-38](../../ai/models/CONTRACT.md#required-behavior)); the check is a Story Play function the Worker's composition calls. A reservation refused with `route_mismatch` ends the step unsent and is reported as a configuration fault, not a defect.
- **SP-37** A story has at most one step in progress, which SP-21 and SP-23 already ensure: a step starts only from the current passage, and a passage has one continuation. While any live attempt is held or sealed and not yet ended, whichever story it belongs to, every other live step is refused with `writer_busy` until that attempt ends ([USG-50](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior): one live operation on the platform).
- **SP-38** If whether a feature is held cannot be established, the step is not admitted and nothing is written; the command fails as an error, not as a refusal ([when in doubt, no](../../../docs/product/policies/access-and-entitlements.md#invariants)).
- **SP-39** Every refusal is one code from a closed, exported set. A story the actor cannot read is answered exactly as a missing story.

### Retrying a step

Constrained by [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story) and [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants).

- **SP-40** After an attempt has failed with every outcome known (no unknown expense, effect or commit), a participant with play capability can retry the step. The command names the failed attempt. The retry is a new attempt of the same step, from the same base, option and captured configuration, admitted as a new funded operation under SP-30 to SP-39.
- **SP-41** Repeating a retry of the same failed attempt returns the same new attempt, with no new effect.
- **SP-42** While an attempt is held because an outcome is unknown, a retry is refused with `outcome_uncertain`.
- **SP-43** A retry continues in the step's workspace as the failed attempt left it; it does not start the preparation over ([the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace)).
- **SP-44** Nothing retries a step automatically. A failed attempt never becomes another option, another base or a new set of options.
- **SP-45** When an attempt ends in a failure with every outcome known, Story Play closes its Usage operation as failed, so the failure costs the participant nothing ([failures are free](../../../docs/product/policies/charges-and-spending.md#invariants), [USG-7](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior)). A published step closes it as delivered (SP-80).
- **SP-46** A failed attempt records why it failed (a work limit reached, the deadline, an invalid proposal, a model failure, cancellation). It is an invalid proposal when the work limit ends the attempt after its last submission was refused (SP-62). The story view reports that reason class, so a participant facing a repeated limit failure is not invited to repeat it blindly.

### The Storyteller's step

Constrained by [memory and research](../../../docs/product/storyteller/memory-and-research.md), [Library and workbench](../../../docs/product/storyteller/library-and-workbench.md), [role and authority](../../../docs/product/storyteller/role-and-authority.md) and [model tools and agent execution](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).

- **SP-50** An attempt runs as durable background work, started after its admission commits. A start that did not happen is found and made by recovery; the command's answer never depends on it.
- **SP-51** An attempt runs under exactly one execution. Every model call, tool effect, submission and publication of the attempt verifies that execution, and any other execution is refused with no effect.
- **SP-52** An attempt runs on the configuration captured at its admission: profile revision and its skill versions, references and their editions, creative settings, route and work limits. If what would run differs from what was captured, the attempt is refused before its first model call.
- **SP-53** The Storyteller's input for a step is a bounded orientation: the story's direction verbatim, the profile's creative instructions, the effective invention permission, the latest passage and the chosen option (or the opening's task), and the documents at hand. It never contains the whole Library ([working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources)).
- **SP-54** The Storyteller's tools are exactly: list, search and read the story's Library and its reference Libraries; read an exact earlier version and the version history of a document; read any published passage; write, edit, move and delete files of the step's workspace; load a writing skill of its profile; and submit. No tool grants access, spending or publication ([skills and assistants grant nothing](../../../docs/product/storyteller/library-and-workbench.md#invariants)).
- **SP-55** Every Library read returns committed content as of the step's base: nothing published after the base, nothing from another story and nothing from a workspace of another step ([stories stay apart](../../../docs/system/identity-and-access.md#invariants)).
- **SP-56** A search result names a document, its version and where the match is; it is lexical, and finding nothing is reported as finding nothing, not as absence of the fact.
- **SP-57** Each tool call has a stable effect identity. A committed effect is never applied twice, a call that never ran is recorded as not invoked, and a call whose effect is unknown holds the attempt.
- **SP-58** Every model call goes through the guarded path of [financial integrity: dispatch](../../../docs/system/financial-integrity.md#required-behavior), which Story Play composes with Usage and Models: reserved within the step's operation at the call's quoted maximum, authorized for one send immediately before it, sent at most once, and settled with the supplier's evidence. Another physical try is made only after the previous one is proven unsent and released.
- **SP-59** Before any byte of a model call is sent, its exact input is durably recorded with the attempt. A call whose input cannot be recorded is not sent.
- **SP-60** An attempt sends nothing beyond its work limits ([Agents bounds](../../../packages/ai/agents/REQUIREMENTS.md#bounds)) or its deadline. Reaching one is a failure with every outcome known only when no model call or effect is unknown; otherwise the attempt is held.
- **SP-61** The step ends when the Storyteller submits one proposal: the passage text in Markdown, an optional title, the options, the Library changes (workspace files to publish as new or revised documents, documents to remove), the classification of each new document as ordinary or spoiler-sensitive, and the documents to keep at hand. Each option has a label naming what is attempted and, optionally, what the participant's side knows of its cost and risk ([options](../../../docs/product/story/options-and-choices.md#options)).
- **SP-62** A proposal that could not publish (an option count outside SP-192, a change naming a missing workspace file, a size beyond its bound) is returned to the Storyteller as a correctable refusal and seals nothing. An accepted proposal seals the attempt, and a seal is final.
- **SP-63** A new document is spoiler-sensitive unless the proposal classifies it as ordinary; a revised document keeps its classification, and a classification the proposal gives a revision is ignored ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see)).
- **SP-64** Cancellation of an attempt (revocation or erasure) stops new model calls and tool calls and lets in-flight work settle. It never treats expense as zero and never discards the workspace. Settlement still happens after the participant lost play capability, and grants no read, retry or publication ([liabilities survive](../../../docs/system/financial-integrity.md#invariants)).

The next five statements carry the ratified semantics of the [generation-step design](../../../work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/PROPOSAL.md) (SPG-D01; the IDs in parentheses are its own) into the target.

- **SP-65** A model call's deadline is fixed once, before it is reserved, and kept across a replay of its reservation. It is checked at the moment of sending; a call that reaches its cutoff before it is sent is never sent, and no new send permission is created for it (I2, H02).
- **SP-66** A model call's result continues the Storyteller's turn only when it is the committed, accepted and unerased result of that exact call, and Usage reports that exact physical attempt settled with no open flag. Any other result is resolved from the authoritative record by recovery, never replaced by a newly assembled one (H01).
- **SP-67** A reservation refused or cancelled before its send is released exactly once, and a release counts as done only when Usage has acknowledged it.
- **SP-68** If the supplier reports two different effect identities for one call, that call's charge stays unresolved and its attempt held; a later report never clears the conflict by itself (I3, I4, H03).
- **SP-69** A cancelled turn never continues from a model result delivered or recovered after the cancellation; that result's expense is still settled (H05).
- **SP-201** The result a model call stores keeps the provider-reported input and output token counts of its step, so a replay of the stored result reports the same counts to the turn that the first read did ([MOD-37](../../ai/models/CONTRACT.md), for AGT-36).

### The workspace

Constrained by [the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace).

- **SP-70** Each step has one private workspace, created by its first attempt and kept by its retries.
- **SP-71** Nothing in a workspace is visible to participants or to another story, and nothing in it is part of the story until it is published.
- **SP-72** Every committed workspace change is recorded as an immutable revision, so the workspace can be read as it was at any point of the step ([operator investigation](../../../docs/product/experience/operator-investigation.md#required-behavior)).
- **SP-73** Once the step publishes, its workspace accepts no change.
- **SP-74** A workspace holds only that step's work. Material the Storyteller keeps for later passages is published to the Library (a possibility as a spoiler-sensitive document, never as an event).

### Publication

Constrained by [publication](../../../docs/product/storyteller/library-and-workbench.md#publication) and [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior).

- **SP-80** A sealed attempt publishes only when its execution is the attempt's, the participant who admitted the step is still a current participant with play capability, and Usage reports the step's operation clear. Publication closes that operation as delivered in its own transaction and makes no other financial write: no reservation, charge, settlement or release.
- **SP-81** Publication commits at once the passage, its title and options, the Library changes as one new edition of the story's Library, the documents at hand, and the final state of the step and attempt, or none of them.
- **SP-82** A step publishes at most once. A repeated publication returns the existing passage. A sealed proposal that finance has not cleared yet publishes later and is never regenerated.
- **SP-83** Passages are numbered from 1 in publication order; a step's passage is one more than its base.
- **SP-84** Each passage keeps what it was published with: its provenance (authored or the Storyteller), the profile revision and effective settings it was written under, and the Library edition it published ([history](../../../docs/product/story/continuity-and-history.md#history)).
- **SP-85** If the admitting participant has lost play capability, publication is refused and the attempt ends fenced. A fenced attempt reads as failed with reason cancellation and is never revived, even if the capability is restored; a participant who has play capability may retry the step, which is a new attempt ([story membership](../../../docs/system/identity-and-access.md#story-membership)).

### Reading a story

Constrained by [reading and choosing](../../../docs/product/experience/reading-and-choosing.md), [journal and return](../../../docs/product/experience/journal-and-return.md), [stories home](../../../docs/product/experience/stories-home.md) and [what a response carries](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries).

- **SP-90** A participant with read capability can read the story view: the current passage in full (title, text and options) and the state of its continuation, one of: none; being written, with the Storyteller's current activity; failed, with its reason class (SP-46) and the retry that may be taken; held, with the charge uncertain.
- **SP-89** Before passage 1 is published, the story view has no passage and reports the opening step's state under the same states (being written, failed with its retry, held).
- **SP-91** Where a control would start a step, the story view carries that step's maximum (SP-32) and any known reason it would be refused now (live writing not held, another live attempt held or sealed and not yet ended, as `writer_busy` from Usage's read of the live restriction, [USG-59](../../commerce/usage/REQUIREMENTS.md)). The view states only a reason the dependencies established. A defect, or a read that fails, fails the view: it is never shown as no reason.
- **SP-92** The Storyteller's current activity is derived from the attempt's committed records (searching, reading, drafting, revising, submitting). Nothing is reported as happening that did not happen ([while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works)).
- **SP-93** Pending, failed or uncertain work never replaces the latest published passage in any read.
- **SP-94** A participant can read the story's passages newest first, in pages, each page giving a cursor for older ones. Each entry gives the passage's number, title, a preview, its options and when it was published.
- **SP-95** A participant can read one passage by its number exactly as published: its text, title and options (never executable), the option chosen from it, and what it was published with (SP-84). A later change in the story never alters it.
- **SP-96** A participant can read the story's committed Library as of any passage: its document list, a document's exact version and its version history up to that passage. Spoiler-sensitive document versions are withheld from this read: they are neither listed nor counted, because revealing them is held ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see)). The listing and a read by id follow one rule: only a document classed ordinary is shown, and a document with no class is withheld. A passage reads the Library at its own edition, so a document removed at a later edition stays withheld at an earlier one: the Library keeps the class of every document it has had, and holds at most 5,000 spoiler-sensitive documents over its lifetime. A publication that would take it past that is an invalid proposal (problem `spoiler-limit`) and writes nothing. The list passes every spoiler-sensitive document id the Library has had to Document Collections as its masked set ([DC-100](../../platform/document-collections/REQUIREMENTS.md)), so a withheld document is never returned, counted or a continuation's last path, and the cursor is Document Collections' own. Workspaces and unpublished proposals are never returned. A history version that predates the first passage (the opening's Library edition 0) is reported at passage 0.
- **SP-97** A signed-in actor can read the list of their stories with each one's state: being started (opening step being written, or its outcome unknown), opening failed (with its retry), or playable, each with the name of the Storyteller profile that writes it where its opening step captured one ([my stories](../../../docs/product/experience/stories-home.md#my-stories)). The list is in pages, newest membership first, using Stories' cursor ([Stories discovery](../stories/REQUIREMENTS.md)); a cursor that is malformed or was issued to another actor is refused `invalid_input`.
- **SP-200** Before a start, a signed-in actor can read what starting in a mode would draw at most, which is the maximum the start must echo (SP-32), and any reason it would be refused now (live writing not held, another live attempt not yet ended). The read states only what the dependencies established, is refused `invalid_input` for a value that is not a mode and `mode_unavailable` for a mode not offered, and admits and changes nothing (SP-98).
- **SP-98** No read admits, starts, retries, spends or changes anything ([reading is not steering](../../../docs/product/story/options-and-choices.md#invariants)).
- **SP-99** Every read authorizes the actor against current story membership before reading protected data; a missing or foreign story is answered as not found.

### Illustrations

Constrained by [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure). The generator is [Images](../../ai/images/REQUIREMENTS.md); money is Usage's.

- **SP-206** A participant with read and play capability can ask for an illustration of a published passage of their story, with the maximum it would draw. A missing, erased or foreign story, an actor without both capabilities, and a passage that is not published are answered `not_found`. A request that is not a story id, a passage number and a maximum is refused `invalid_input`.
- **SP-207** A passage has at most one live illustration: pending or shown. Asking for a passage that has one returns it and opens nothing. A failed illustration is not live, and asking again makes a new one.
- **SP-208** The maximum is the quote of the story's generator for an illustration (SP-218). A request echoing another amount is refused `maximum_changed` with the current maximum, and opens nothing.
- **SP-209** The story's mode (SP-120) chooses the generator. A mode without a generator (no illustrations configured, or live while live illustrations are disabled) is refused `writing_unavailable`, never substituted. The configuration composer offers a scripted generator for the `scripted` mode in development only and no live generator, so illustrations are never generated live.
- **SP-210** An admitted request opens one funded Usage operation in the same finance transaction as the illustration record: one allocation with source `image`, the generator's supplier as provider, its model as item and the quote as cap; one attempt; a deadline. Usage's refusals are the participant's as for a step (SP-36, SP-37). The illustration workflow starts only after the commit; a start that fails is not a refusal.
- **SP-211** The story's passage reads (SP-90, SP-95) carry `illustration` when the story's mode has a generator, and omit it otherwise: `none` or `failed` with the maximum the request would echo (only for an actor who may play), `pending`, or `shown` with the image's width and height. Reading admits and changes nothing (SP-98).
- **SP-212** A pending illustration's job is authorized under the story's lock, so a participant who lost play capability or an erased story spends nothing; it is submitted at most once, with its request id recorded as soon as it is known; its status is polled on durable timers until it completes or its deadline passes; its cost is settled with the supplier's evidence (SP-172).
- **SP-213** A job whose submission outcome is unknown is never submitted again: its hold stays, with the request id when known, and the illustration fails. A job proven unsent is released and the illustration fails. A restarted workflow never submits a second job.
- **SP-214** A finished image is stored privately and the illustration becomes `shown` under the story's lock, only when the story is live, delivery is clear in Usage and the stored image's digest matches. Anything else closes the operation as failed and the illustration `failed`. The story's readers are told when it becomes `shown` or `failed`. An image the provider flagged as unsafe is charged, never stored or shown, and the illustration fails as `image_flagged`. A job finishing after erasure stores and returns nothing (SP-204). The prompt is derived from the published passage's text at submission and is never stored or derived from erased, missing or corrupt text.
- **SP-215** A participant with read capability, checked afresh, can read the stored image of a shown illustration of a passage with its content type. A missing, erased or foreign story, a removed member, a pending or failed illustration, another passage's illustration, a request that is not a story id and a passage number, and stored bytes that do not match the recorded digest are all answered `not_found` (SP-99).
- **SP-216** Erasing a story deletes its illustration records, which are derived copies (SP-130); a record still pending is deleted by its job when the job meets the erasure and closes its operation (SP-214), so no funded operation is left open. Stored image bytes are not deleted by Story Play.
- **SP-219** The recovery pass (SP-110) starts the workflow of every illustration still pending, oldest first within the pass's row limit, so a start lost after the commit is made good; a workflow already running is left alone, and a restart never submits a second job (SP-213).

### Progress

- **SP-100** An open browser can subscribe to a story's changes. A change notice names the story and nothing else ([progress hints](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)); the browser then reads the story.
- **SP-101** A subscription authorizes the actor when opened and before every read it prompts, and closes when read capability is lost ([every later sensitive read rechecks current rights](../../../docs/system/identity-and-access.md#story-membership)).

### Recovery

Constrained by [durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior).

- **SP-110** A periodic bounded pass starts admitted attempts that were not started, publishes sealed attempts whose execution ended, classifies attempts whose execution ended without a seal, and resolves held attempts whose outcomes have become known.
- **SP-111** An execution counts as ended only on the engine's affirmative answer, or after its run timeout has passed with the engine not knowing it. A failed lookup changes nothing but the examination time (SP-116) ([unknown outcomes are resolved from the authoritative record](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **SP-115** Recovery of a model call reads the authoritative call and finance records and changes nothing until they are known; it then resolves the call as settled, released or held (H06).
- **SP-112** An attempt whose execution ended without a seal becomes failed only when every model call is settled or released and every tool effect is resolved; otherwise it is held. A workspace write commits its revisions in the same transaction as its call row, so once the execution has ended an `unknown` tool effect with no revision is proved unapplied: recovery removes its row and, when every model call holds its committed result, lets the held attempt run again under its execution, whose replay applies the write once. An attempt without such proof stays held. Recovery never sends, regenerates or retries a model call.
- **SP-113** An attempt never started by its start deadline is ended as failed only with proof that no execution ran it.
- **SP-114** A pass that does not finish within its run timeout ends, so it never prevents the next pass.
- **SP-116** A pass takes the non-final attempts that have waited longest since recovery last examined them, counting from admission for one never examined (or, for an attempt that existed before this order was introduced, from its introduction), with ties broken by attempt id. No attempt is examined again while another has waited longer, whatever its examination did: changed it, left it unchanged or failed. The examination is recorded just before it starts, as a recovery time kept apart from every time a deadline, timeout or expiry is judged by; recording it changes nothing else. When a pass stops early, the attempts it did not reach keep their place.

### Execution modes

Constrained by [scripted and live spending are separate](../../../docs/system/financial-integrity.md#required-behavior) and [engineering environment](../../../docs/system/engineering-environment.md).

- **SP-120** A story is either live (a real model provider) or scripted (a provider-free model transport behind the same boundaries). Its mode is fixed at its start and every later step of the story uses it.
- **SP-121** In both modes every mechanism is the real one (authorization, admission, durable execution, reservation, dispatch, settlement, publication); only the model transport differs.
- **SP-122** Scripted mode is available only in the development deployment with a scripted transport configured. A mode that is not configured is refused with `mode_unavailable`, never substituted.

### Erasure

Constrained by [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **SP-130** One Story Play operation erases a story's content held by Story Play, by erasing the story's scope in [Text Versioning's store](../../foundation/text-versioning/CONTRACT.md#stored-texts) (TV-35): every passage, workspace revision, model input and output, and tool record of the story then reads as erased, and nothing is substituted. An erased content identity is never revived (TV-40).
- **SP-204** When work of an erased story finishes after the erasure, its expense settles as for any other result, and none of its text is stored readable or returned. A model call is recorded settled with no result text, and the attempt fails with reason `cancelled`. A model input is not stored and is never sent. A tool result is recorded without its text and the agent receives `cancelled`. A workspace revision is not committed. Publication is refused as for a cancelled attempt. No live preview, agent observation or passage receives the text. This holds whether or not the attempt saw a cancellation request, and when a write meets an erased story without having checked.
- **SP-131** Erasure of an attempt that is running records a cancellation request on it, and the attempt honors it (SP-64): it stops new calls, lets in-flight calls settle or release, then fails with reason `cancelled` and closes its operation. Erasure fails an attempt that is not running directly. Financial records are kept, and settlement never depends on erased bytes.

> **Needs clarification:** who may invoke erasure ([participant data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). Story Play exposes the operation to no caller until that is decided.

### Development inspection

Constrained by [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access) and [operator investigation](../../../docs/product/experience/operator-investigation.md).

- **SP-140** In the development deployment only, a developer on the configured allowlist can inspect a story that was opted into inspection when it started: for each step, its attempts, model calls with their inputs and outputs, tool calls, workspace revisions and their differences, the published changes, and expense.
- **SP-141** Allowlist membership, the story's opt-in and current read access are checked on every inspection read and every stream batch. Each disclosure is audited before it is returned; an audit failure withholds the disclosure and never affects the story.
- **SP-142** Outside the development deployment, inspection reads and streams do not exist, and an opt-in request at start is refused with `inspection_unavailable` ([developer inspection exists only in development](../../../docs/system/security-boundaries.md#trust-boundaries)).
- **SP-143** Inspection grants no starting, retrying, spending, publication, recovery or cancellation.
- **SP-144** (for SWB-11) Each inspected attempt reports its state, and a failed attempt its failure reason. A held attempt carries no reason: none is recorded for it, and the read does not invent one.
- **SP-145** (for SWB-12) Each inspected attempt reports, for its model calls and its tool calls, whether they are `recorded` or `not applicable` (the attempt has not run). Every stored text it shows (model input and output, workspace revision) carries its state, `present`, `erased` or `corrupt`, so a withheld or unreadable text is never an empty one.
- **SP-146** (for SWB-12) Each inspected step reports the configuration it captured when it was created: the configuration revision, the profile's id and revision and the effective settings, the story's mode (a scripted run's amounts are synthetic) and the passage it published, once it has.
- **SP-147** (for SWB-15) A developer can read the Library changes of one published passage, a page at a time: for each changed document its id, whether it was added, removed or replaced, and its path before and after. Document bodies are not part of this read.
- **SP-148** (for SWB-7, SWB-8, SWB-9) A developer can follow a story's changes as a stream: its first event names the story and the developer, and one event follows each committed change of the story (SP-180). Every event is checked and audited as SP-141 says, and a denial ends the stream.
- **SP-149** (for SWB-10) A live preview (SP-181) is delivered in batches that each name the first and last of the output pieces they hold, counted per attempt by the Worker that runs it, from 1, and kept as they are on the way, so a consumer can tell that pieces were lost between two batches, wherever they were lost.

### Public surface

- **SP-150** The package exports, through its export map: commands (start, choose, retry, request an illustration) with their refusal set; story reads (story view, story list, passages, one passage, the Library as of a passage); the progress subscription; Worker composition (activities, workflows, recovery schedule); browser-safe request and response schemas; development inspection; and its tables for the migration registry. Nothing else is exported.

## Owned data

The interface specification is the schema in `src/db/` and its migrations ([stack data](../../../.agents/rules/stack-data.md)).

- **SP-160** Story Play is the authority for a story's passages and their options, its steps and attempts, the choice made from each passage, model call and tool call records, workspaces and their revisions, the spoiler class of each Library document (Document Collections stores the documents and leaves disclosure classes to Story Play), and inspection opt-ins and audit records. Passages are identified by story and number, steps by story and base, attempts by step and ordinal.
- **SP-161** A passage, its options, the choice made from it and the record of what it was published with are never changed or removed while the story exists, except by erasure (SP-130) ([history is immutable](../../../docs/product/story/continuity-and-history.md#invariants)).
- **SP-162** For every passage, the exact state of the story at that passage stays readable for the story's lifetime: the passage, the Library edition, the documents at hand and the configuration it was written under. This is what a future fork starts from ([forks](../../../docs/product/story/continuity-and-history.md#forks)); no time-based expiry removes it.
- **SP-163** The records of each step (attempts, model inputs and outputs, tool calls and results, workspace revisions, failures and refusals) are kept for the story's lifetime, whether or not anyone inspects them ([operator investigation](../../../docs/product/experience/operator-investigation.md#required-behavior)).
- **SP-164** Missing, erased, corrupt and empty content are distinct and reported as such, as the store reports them (TV-31); nothing is reconstructed to look complete.
- **SP-205** Every record that names a stored text, a step or an attempt names one of the same story, which the database enforces: a passage, model call, tool call or workspace revision cannot reference a text, an attempt or a step of another story.
- **SP-217** An illustration is a record of one passage of the same story (SP-205), its funded operation, its state (pending, shown, failed), the job's submission state and request id, and, once shown, the stored image's key, type, size, digest and dimensions. It holds no prompt and no passage text. Its access path is by story and passage, with at most one live record per passage, enforced by the database.
- **SP-165** The access paths are: the current passage and its continuation state by story; passages by story and number, newest first; a step by story and base; non-final attempts, longest waiting since recovery examined them first, for recovery (SP-116). Each is served by an index, not a scan of history ([work is bounded by construction](../../../docs/system/performance-and-capacity.md#required-behavior)).

## Invariants

- **SP-170** At most one continuation per passage, one publication per step and one passage per number.
- **SP-171** Model output is a proposal. Only publication changes what the story has established, and publication rechecks authority and the story's state in its own commit ([the model is not an authority](../../../docs/system/data-integrity.md#invariants)).
- **SP-172** Unknown expense, an unknown effect or an unknown commit is never treated as failure, zero or success: it holds the attempt until evidence resolves it.
- **SP-173** A paid model result or a committed tool effect is never repeated, and a sealed proposal is never regenerated.
- **SP-174** Workspaces, model inputs and outputs and tool records are never visible to participants or to another story. No story content appears in logs, metrics, traces, broker messages or unencrypted execution history ([no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants)).
- **SP-175** Every admission, effect and publication commits atomically with its records. Duplicate deliveries, retried activities, competing recovery passes and concurrent commands converge on one outcome.
- **SP-176** Story Play takes its locks in the [cross-unit lock order](../../../docs/system/data-integrity.md#invariants), which serializes it with Stories' membership and configuration changes ([serialized changes](../../../packages/domain/stories/REQUIREMENTS.md#invariants)).

## Bounds

Values marked **Policy** are proposed by the tech lead to satisfy the requirement beside them and are kept in the source of the unit that enforces them; they change with evidence, not by edit here. SP-193 to SP-196 bound what one passage and one step can make the system store and read ([work is bounded by construction](../../../docs/system/performance-and-capacity.md#required-behavior)); their numbers carry no product meaning.

- **SP-191** **Limit:** the Story Prompt is Stories' 24,000 UTF-16 code units, never truncated ([bounds](../../../docs/product/story/configuration.md#bounds)).
- **SP-192** **Limit:** a passage offers 2 to 5 options ([first increment](../../../ROADMAP.md#current-direction--first-increment-of-storyhand)); fewer options, reading on and an ending are held (Not required).
- **SP-193** **Limit:** an option label is at most 120 characters and its known cost and risk at most 500. **Policy.**
- **SP-194** **Limit:** a passage is at most 100,000 UTF-16 code units. **Policy.**
- **SP-195** **Limit:** at most 20 documents at hand after a passage. **Policy.**
- **SP-196** **Limit:** a workspace holds at most 512 files and 8 MiB per file. **Policy.**
- **SP-197** **Limit:** the Storyteller's work per attempt (steps, tool calls, tokens, deadline) and the cap per step come from the execution policy carried with the admission. **Policy:** the cap per step is the route's (writer configuration); the work limits are the MVP limits, the same for every mode and step kind: 40 steps, 80 tool calls, 200,000 tokens and 5 minutes. The deadline runs from the moment the attempt begins running, recorded once; the start deadline (SP-113) separately bounds how late it may begin ([`compose.ts`](src/compose.ts)).
- **SP-198** **Limit:** progress subscriptions per user and story, and per process; queued notices per subscription; heartbeat interval. **Policy.**
- **SP-218** **Limit:** an illustration is 1,024 by 768 pixels, so its quote is the generator's price for one megapixel; one job runs at most 10 minutes from its record's creation, and is not sent with less than 2 minutes of that left: the attempt is released as not sent and the illustration fails `deadline`. **Policy:** `ILLUSTRATION_SIZE`, `ILLUSTRATION_DEADLINE_MS` and `ILLUSTRATION_SEND_MARGIN_MS` in [`src/illustrations/policy.ts`](src/illustrations/policy.ts).
- **SP-199** **Limit:** the recovery pass's interval, rows per pass and run timeout. **Policy.**

> **Needs clarification:** how long the first passage and an ordinary next passage may take, and when a wait is shown as taking longer than expected ([responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior)). No latency or capacity objective is selected.

## Best effort

- **SP-180** A change notice to an open browser is attempted after every commit that changes what the story view shows. A lost notice is recovered by the next read.
- **SP-181** Live preview of model output to a designated developer (SP-140) is attempted ([the model work it ran](../../../docs/product/experience/operator-investigation.md#required-behavior)). Its loss never blocks, retries, settles or cancels paid work, and it is never evidence. The Worker publishes each piece on a per-attempt channel of the dedicated preview user, and the process that serves developer inspection receives the pieces of every attempt and offers them to its hub, so a preview crosses from the Worker to the developer's stream. The Worker numbers the pieces and publishes each as its first and last number and its text; the hub keeps those numbers (SP-149).
- **SP-182** Activity diagnostics (start and end of each durable activity, metadata only) are reported to the host ([diagnosability](../../../docs/system/observability-and-operability.md#required-behavior)). A failing report never changes an activity's result.

## Not required

- **Held for later increments, intended and not rejected** (their prerequisites above are kept):
  - forks ([continuity and history](../../../docs/product/story/continuity-and-history.md#forks)); SP-162 retains what a fork needs;
  - several participants in one story ([participation](../../../docs/product/story/participation.md#participants)); every statement above is per participant;
  - rules families and mechanics ([mechanics](../../../docs/product/story/mechanics.md));
  - adjustments during a story: switching profile, adopting a newer revision, a guidance note ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story));
  - research assistants ([writing skills and research assistants](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants));
  - reading on, an ending the Storyteller decides, and a passage with fewer than two options (held by the first increment's scope) ([continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story));
  - revealing spoiler-sensitive documents in the story archive (SP-96 withholds them until then), recaps, history search, contextual details, media;
  - the participant's own export and deletion of their stories ([own data is never restricted](../../../docs/product/policies/access-and-entitlements.md#invariants)): SP-130 is the mechanism; the invoking authority is the open question above, owned by the participant data lifecycle.
- Steering in a participant's own words ([options and choices](../../../docs/product/story/options-and-choices.md#not-required)).
- Semantic search, a fixed set of Library documents, or storing the Storyteller's private reasoning.
- Production investigation of step records: a later operator capability with its own grants.
- What the other owners in the opening line do. Table shapes, lock identifiers, schedules and internal modules are realization.
