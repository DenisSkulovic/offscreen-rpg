# Story creation, control and completion

**Selected target lifecycle.** Prepared **Play** or one captured **Story Prompt** admits a single durable launch operation (`createLaunchPutService` / `putLaunch` in `apps/game-authority/src/launch-put.ts`): the request freezes the exact prompt or preset root, effective customization and authorization, then the worker's successful first publication is immediately playable. Idempotent retry reuses that operation identity; it must not silently substitute a regenerated launch payload, create a second story, or authorize a second paid attempt.

**Legacy compatibility only.** The draft → generated preview → `PUT /api/stories/:storyId/start` sequence is pre-refoundation migration behavior, not the target creation UX. It remains binding where retained data or endpoints require it, including the obligation to start from exactly the reviewed or saved candidate payload—never inference, regeneration or substitution at Start.

**Owns:** account entry, collaborative setup, the first live scene, forked continuities, interruption versus lifecycle phase, membership/settings effects on future work, finish and delete, and Temporal workflow replay compatibility. [Execution](../platform/execution-and-delivery.md) defines how accepted commands run; it must not leave creation and recovery to unrelated ad hoc endpoints.

**Proof and scope boundary.** Selected statements below are product/technical targets. Proposed items stay labeled. Source-observed realizations name their revision, date or pin. Replay and fork proofs name only the disposable paths they exercised.

**Negative (fork and launch).** A fork must not use live parent rows for historical state, inherit a parent worker lease, replay paid provider effects, or approximate unsupported checkpoint work. Start and target launch must not silently substitute a regenerated opening. **No new shared play or replay** is selected on this page beyond the workflow compatibility contract in the closing section.

**Find the section:** [five owners](#five-owners) · [forking and state copy](#forked-continuities) · [draft and preview](#drafts-and-generated-previews) · [reviewed Start](#start-exactly-the-reviewed-story) · [pause versus lifecycle](#distinguish-lifecycle-from-interruption) · [membership/settings](#membership-and-settings-changes) · [finish and delete](#finish-and-delete). Read the relevant section rather than loading this entire document.

## Five owners

These owners stay distinct. The sections below keep their existing detail.

- **Story lifecycle.** Draft, live, finished, and deleting stay separate from pause and blockers. See [Distinguish lifecycle from interruption](#distinguish-lifecycle-from-interruption).
- **Command identity.** A retry reuses the captured operation identity. A new intention is a new identity. See [Drafts and generated previews](#drafts-and-generated-previews).
- **History cursor.** A draft revision and a story revision fence writes. An older cursor does not overwrite a newer one.
- **Effects.** A settled reward stays settled. Narration does not grant it again. See [Stable meanings](../../product/gameplay/actions-and-commitments.md#stable-meanings).
- **Fork and compatibility.** A fork is a new story at one committed checkpoint. See [Forked continuities](#forked-continuities). Workflow replay keeps the earlier command history. See [Workflow replay compatibility](#workflow-replay-compatibility).

An uncertain retry reconciles the existing generation and receipt. It does not reroll a settled reward, and it does not publish an outdated generation under a new identity. The proved short-lock subset is [What C1 and C2 actually proved](concurrency-and-recovery.md#what-c1-and-c2-actually-proved). Full ENG03 stays proposed.

## Forked continuities

**Selected constraints.** A fork is a new story created from exactly one committed scene boundary (the exact checkpoint, not the parent's latest state). Story-scoped identities are remapped for the child; a fork never reads the parent's later root, clock or rows, never inherits the parent's future, and leaves the original story untouched. Creating or reading a fork requires owner authorization and, on the read and fork paths, performs no provider call and incurs no spend. Where the checkpoint cannot express the active work, the fork refuses rather than approximating. The paragraphs below give the contract and, under *Fork identity remap*, the current realization.

A fork begins from one exact **published scene boundary**. The child references that scene's immutable Library root, fictional-state frontier, clock, effective creative/rule pins, choices and admitted active fictional commitments. It creates a new branch/story identity and fresh operational ownership.

Already-settled fictional outcomes remain settled. Unresolved admitted plans/offers/obligations remain unresolved and are rehomed under the child's execution identity. Parent provider attempts, worker leases, billing reservations, external side-effect identity and any parent/sibling future are not copied.

Legacy scenes that lack sufficient historical semantic state remain viewable but are not retroactively fabricated into fully forkable checkpoints. New publication must satisfy the stronger invariant by construction.

Historical scene read (`readHistoricalScene` on `createStoryReads`) and checkpoint fork (`fork` on `createStoryForks`) both select through `story_scene_checkpoint` at the requested scene sequence. They load checkpoint bytes and mapped fictional state at that boundary—they do not consult live `story_item`, live `campaign`, or post-checkpoint passages.

### Fork identity remap

**Current compatibility realization.** Retained v1 checkpoints and the **quiescent v1 fork** below remain binding. New representable publication writes v2, including notes and admitted active-work snapshots. **Guarded v2 historical reconstruction** (`stageV2ForkCheckpoint`, `projectV2HistoricalCampaign`, `lockedCheckpointMatches`) forks that richer snapshot into a new story that shares the checkpoint canon root, starts at scene 1, and remaps story-scoped ids. The broader target does not relax identity isolation, historical-root selection, clock remapping, or refusal when active work cannot be expressed.

Source-observed compatibility baseline at `af512d1f`. The field classes live on [Mutable field inventory](../platform/data-and-persistence.md#mutable-field-inventory). This heading owns how a fork mints ids. The SQL selector is `story_scene_checkpoint`. Historical GET and checkpoint fork are `readHistoricalScene` and `createStoryForks` (`fork`). `forkCurrent` addresses only the live revision-one path and does not mint a branch manifest from a stored scene checkpoint.

A fork from any committed scene, including scene 10 after the parent has published scene 20, loads **that scene's checkpoint and that scene's canon root**. Parent scene 20 may record the king dead, a new sword holder, and a later clock. The fork still has the king alive, the scene-10 holder, the scene-10 `gameSecond`, and the scene-10 root. It does not read the live `story_item` table, the live `campaign` row, or a search index.

**Quiescent v1 fork (`offscreen.scene-checkpoint.v1`).** Requires a quiescent mechanics snapshot: unsupported active work is not silently cloned. The v1 fork refuses a non-empty hold, a non-null offer, a non-null accepted activity plan, a non-null active activity or action, a decision deadline, a wait, a pending resolution, a world-obligation row, and continuity notes other than null or `[]`. Refusal does not fall back to the latest parent rows and does not mark the work complete. v1 mints fresh random UUIDs for the child passage and interaction. Parent generation and outbox rows are not copied.

**Guarded v2 fork (`offscreen.scene-checkpoint.v2`).** A v2 checkpoint is staged in the document store before the SQL transaction, then inserted under the owner lock as child story, passage, settings, campaign, offer, activity, obligation, and action rows with remapped story-scoped execution identities. The inserted child, read back through the scene after-state, must match the mapped v2 fictional snapshot on every compared field. A checkpoint offer whose plans are JSON null keeps its `game_offer` row and stores a JSONB null value, which is distinct from SQL NULL and from an empty plan array. Passage, interaction, offer, activity, obligation, and action ids are deterministic for that child story. The same fork id and source checkpoint hash replay as one child. A hash mismatch, a different owner, or a conflicting destination leaves no child rows. v2 uses deterministic ids in the fork namespace for passages and reminted story-scoped operations.

The fork is a new story. `story.id` is new. The boundary passage is copied as fork sequence 1 with `transitionId` null and `sourceGenerationId` null. `forkedFromSequence` stores the parent scene number, so a fork of scene 10 records 10 even though the fork's own revision starts at 1. Ancestor passage objects stay shared bytes in the branch manifest. They are not a second set of parent row ids.

Stable business keys stay: item key, holder key, fact id, skill id, quantity id, occurrence scope key, and condition id. `storyId` changes, so the same item key is a new row. Story-scoped UUIDs are minted again: interaction, activity, obligation, offer, execution, and operation. `declaredBy` and other non-key provenance UUIDs stay as provenance and do not alias a parent row. `active_scene_scope` passage ids are remapped when the scope is `active-scene-anchor.v1` for passages inside the ancestor prefix. Any other scope is rejected.

`campaign.clock_anchor_at` is not copied. The fork stores the checkpoint's `gameSecond` and `clock`, then writes a new anchor at fork-commit time. The parent's elapsed wall time is not added. `campaign_settings` rows are copied only through the captured `settingsRevision`.

The child shares the source canon root. Passage text published after the selected scene is not copied. Continuity-note source ids stay the original evidence ids. `campaign.clock_anchor_at` is the fork-commit clock, not the parent's anchor.

The branch manifest's `campaignId` is the fork's story id. The ancestor manifest's `campaignId` is not copied. See [Inherited manifest campaign id](../storyteller/canonical-documents-and-packages.md#inherited-manifest-campaign-id).

Future branch navigation may present ancestry and descendants as a tree of alternate continuities. That visualization does not create chapters or change passage semantics.

This document connects account entry, collaborative setup, the first live scene and the end of a story. [Execution](../platform/execution-and-delivery.md) defines how accepted commands run; it must not leave creation and recovery to unrelated ad hoc endpoints.

## Drafts and generated previews

A private prompt/customization draft is optional convenience. It may be saved without spending or creating a playable story. It is not a required intermediate lifecycle.

Target launch does not require a human-reviewed generated preview. The operation captures the exact Story Prompt or prepared-experience root, effective customization and authorization, then publishes the first admitted scene. Legacy preview records remain readable where retained data or migration requires them.

### Current legacy draft/preview realization

The following contract describes the **implemented pre-refoundation lifecycle** that WR07/WR08 must migrate or retire safely. It is not the target creation UX, but its revision, idempotency, provider-custody, stale-result and ownership guarantees remain real compatibility constraints.

The implemented private draft uses `PUT /api/drafts/:id` with three text fields and `expectedRevision`. Canonical browser creation at `/stories/new` is the one-prompt launch form, not the staged draft editor. The legacy staged editor remains on `/stories/:id` for saved drafts that already have a draft id. Revision zero creates the row on first save from that editor. Ownership comes from the verified session. Updates lock the owned row and compare its revision. An identical retry at the same or immediately following revision returns the existing result; older or conflicting writes return 409. This protects draft text without introducing a gameplay command journal. `GET /api/drafts/:id` reopens an owned draft; `GET /api/drafts` pages through up to 20 drafts in creation order using an owned draft ID as cursor. Inaccessible drafts return 404.

Ordinary editing is a database write, not a model call. Incomplete content is saveable; generation readiness is a separate validation boundary. Shared setup will introduce participant character inputs and creator-controlled preferences when invitation and authority policies are implemented. It must preserve revision checks rather than silently overwrite another participant's work.

The planned integrated generate flow freezes the draft revision, roster/character revisions, settings and funding policy into an immutable input artifact. It must create a generation operation and outbox start notice in one transaction when dispatch is connected. Use a distinct workflow ID for each deliberate preview-generation operation; retries reuse that ID. Limit outstanding preview generation per draft and account. An intentional regenerate request is new work, not a retry disguised as a fresh idempotency key. Exercise this with scripted generation and simulated allowance before paid services are enabled.

Generation produces a candidate preview with its source revision. It does not yet insert the opening into the live chronology, transfer possessions or start a response window. The preview operation can be pending, successful, failed or no longer current while the draft remains editable. Returning after closing the tab retrieves the same operation and candidate rather than generating again.

The implemented opening application module persists a playable-opening request artifact (`promptVersion: playable.v1`, `task: opening`) before processing, and saves a validated `PlayableProposal`. An idempotency ID identifies the request: reuse with another draft/revision conflicts, while a genuine retry still returns its original request after editing the draft. Admission locks the draft and updates its latest-operation link in the same transaction. A second unresolved operation for that draft is rejected as busy.

The browser's scripted preview uses `PUT /api/drafts/:draftId/openings/:id` with `expectedRevision`, and `GET /api/drafts/:draftId/openings/latest` to reopen it. Both require the draft owner's session; writes also require the configured origin. Public DTOs expose source revision, currentness, state and a player-facing candidate (scene content and choice labels) when the generation succeeded. They never expose option intentions, internal prompts, stored request data or attempt IDs. Unsaved edits must be saved before navigating from the editor; concurrent edits can still make the preview stale. A successful current candidate offers an explicit Start action.

`opening.playable.scripted.v1` is a separate, fixed fixture kind. Admission inserts an outbox notice with the captured request and latest-preview link in one transaction. The API returns 202; it does not complete the sample itself. A Temporal workflow calls an idempotent Activity that atomically saves the known playable proposal for a pending request. A repeated Activity returns the saved success. There is no external side effect, running claim or model call in this fixture; preserve its versioned output during recovery. Its retry policy must not be copied to paid calls, which require the generic claim/uncertainty rules below. The UI labels the sample as not adapted to the premise, checks pending status for a bounded period and can reopen it after leaving the page. Older `opening.scripted.v1` prose records are not reinterpreted.

The common lifecycle is `pending` -> `running` -> `succeeded`, `failed` or `uncertain`. A claim atomically records a caller-supplied attempt UUID; only one concurrent claim succeeds. Replaying a claim, even with the same attempt UUID, does not authorize another call. Replaying an identical saved outcome is safe; a conflicting result or a different attempt cannot overwrite it. Output validation occurs before a success is saved. Failure stores a bounded machine code, not raw provider exceptions or private content.

An unstarted pending request can be claimed after restart. A running request whose process vanished remains unresolved: there is no expiring lease that silently authorizes another paid call. A supervisor can mark its known attempt uncertain, and later establish success or failure for that same attempt. No automatic reconciliation is implemented. A late timeout report cannot replace a saved success. This conservative behavior trades availability for avoiding blind repeats; it is not a claim of exactly-once provider billing. Future orchestration must handle the crash between recording a claim and sending a request as potentially uncertain too.

A current successful candidate is sufficient for Start: the owner submits the candidate generation ID and expected draft revision with a client-stable story UUID. Start does not perform inference, regenerate the scene or copy hidden intentions into the live passage. The same transaction freezes the locked draft's title, premise and storytelling direction onto the live story as structured `premise` JSON. Chamber fixtures keep a null premise. Spending limits and account-wide concurrency admission must still precede public or paid generation. A worker must check whether the input is still relevant before spending; storing stale results does not make them current.

Changes to participating characters, premise or shared play settings make an incompatible candidate unstartable. Keep the old candidate available for comparison only if useful during editing; do not present it as the current opening. A late provider result cannot replace a newer candidate. A stale or cancelled result can still have incurred usage, which stays attached to its operation.

Readiness refers to the exact draft/preview and roster being accepted. A friend changing their character invalidates relevant readiness. The final UI for readiness is a product choice, but a boolean left true across arbitrary edits is not sufficient.

## Scripted chamber initialization

**Legacy fixture realization, not the selected product entry.** The chamber is a scripted compatibility and QA fixture that stays replayable under its original source and content; it is neither the Play launch nor a template for the first scene. The selected entry is [Start exactly the reviewed story](#start-exactly-the-reviewed-story) for legacy preview-backed stories and target launch for prepared Play / captured Story Prompt.

The chamber is a separate authored fixture, not a generated preview converted into live play. The immediate conversation uses `PUT /api/stories/:id/chamber` with `{ scenario: "chamber.v2" }`. It requires a verified owner and configured write origin. The server selects the content, and initialization returns a saved snapshot. The earlier `chamber.v1` fixture remains readable and retryable with its original source/content; it does not accept responses. New fixtures use new IDs, never reset existing history. The default browser fixture is `chamber.v3`: a timed courtyard visit. Its first choice saves a waiting passage; after 20 real seconds representing ten fictional minutes, the worker publishes arrival and a greeting choice. The immediate conversation remains selectable.

`GET /api/stories/:id` reopens an owned snapshot. `/chamber` assigns and retains an ID in its URL before starting. The snapshot's `canRespond` flag reflects the implemented resolver and current offer; it is a presentation hint, never client authority. Normal authentication remains required. Tests use existing disposable sessions rather than a public login bypass.

`PUT /api/stories/:id/responses/:operationId` accepts only an expected revision and a submission referencing the published interaction. For the supported authored fixture, a pure server policy selects the proposed next passage from the base revision and option ID. The common continuation transaction validates the current offer, saves the answer and consequence, and rejects stale or conflicting writes. Retrying the same request proposes the same content even after later progression and returns the current snapshot. The browser retains the operation ID on an uncertain response, offers retry/reload, and refreshes the snapshot on conflict. Earlier history is read-only.

`PUT /api/stories/:storyId/resolutions/:operationId` admits a selected generated option for a live story created from a playable candidate. The body is the same expected revision and interaction submission; the browser does not send intentions, proposals or prose. Admission recovers the hidden intention from the persisted generation named by the current passage's `sourceGenerationId` and `sourceGenerationPart`, freezes `preparePlayableContinuation(...)` into a `continuation.playable.scripted.v1` generation, stores `story_resolution`, and returns 202 with the current snapshot. `resolution` is `pending`, `running`, `failed` or `uncertain` while that generation remains attached to the current passage. After the next passage commits, ordinary snapshot state is authoritative and `resolution` is null. A timed result leaves the story waiting with no current interaction until the prepared arrival publishes. Identical operation retries are idempotent; a different option or reused operation identity with different input conflicts. Hidden intentions and provider-request internals stay off the public DTO. Generated options are `canRespond` while no resolution is active. Chamber fixture responses remain on `/responses/...`.

Immediate choices resolve synchronously with short database work and no external calls or pending generation. The timed departure also commits synchronously, including its durable wait/outbox notice; 200 confirms departure was saved, not arrival. Immediate choices return 200 after commit and do not create an idle Temporal workflow. A timed departure starts the bounded interval executor. This does not replace the durable inbox/202 contract for asynchronous gameplay work. When asynchronous decision resolution or generation is connected, admission, control fences and asynchronous status must be integrated before offering those operations. The fixture resolver cannot process arbitrary generated stories; no client or model can supply outcome prose through this endpoint.

The first playable branch approaches a gate, offers a reply and ends with a joke or departure. It tests persistent narrative consequences, not item transfers or a lifecycle-wide terminal flag. The timed visit adds automatic arrival and saved journey pause/resume; pace changes remain absent. The selectable `chamber.v4` gate reply publishes a 15-second response deadline and defaults to leaving; its response window cannot be paused. A null interaction is not a universal definition of a finished story. The page shows identifiers/revision and an on-demand chronology reader. The selectable `chamber.v5` letter fixture initializes one item and offers delivery or keeping it. Its immediate consequence commits the expected-holder transfer atomically with prose and exposes the resulting holder on reload. Selecting a generated opening option now admits asynchronous scripted continuation rather than the fixture responder.

`PUT /api/stories/:id/controls/:operationId` accepts `{ intervalId, expectedControlRevision, action: "pause" | "resume" }` for a controllable current journey. It requires the owner session and configured origin, returns 200 after the control transaction commits, and rejects stale or inapplicable controls with 409. An identical operation retry returns current state even after later controls; changing its request conflicts. The browser retains the operation ID for uncertain retries and refreshes on conflict. The snapshot's monotonic `viewVersion` orders both polls and command responses, including control changes without new prose. Paused journeys continue to be polled so another device's resume is visible. These controls do not pause an open decision or an in-flight generation.

## Start exactly the reviewed story

**Selected rule.** A start publishes exactly the reviewed or captured payload. It never silently regenerates, edits or substitutes it. A human-reviewed preview is **optional**: a reviewed start must use the exact reviewed payload, but no start requires a preview. Target **Play** starts exactly the captured launch inputs and publishes exactly one admitted opening. There is no separate reviewed-preview object whose later Start may silently regenerate.

Idempotent retry uses the same durable launch identity. Provider uncertainty, HTTP loss or process restart recovers that operation; it must not create a second story or second paid attempt. The first scene's fictional clock is established by admitted fiction, not by elapsed provider or queue time.

### Current legacy Start realization

Until WR07/WR08 replace the preview/Start seam, the existing endpoint and its validation/idempotency rules remain the compatibility contract:

`PUT /api/stories/:storyId/start` accepts `{ candidateId, expectedDraftRevision }`. It requires the owner's session and configured write origin. The client supplies a stable story UUID in the path; it does not supply prose, interaction structure, owner identity or hidden intentions.

Under one database transaction the operation locks the source draft, then verifies that the caller owns the generation, that its kind is a supported playable opening, that it succeeded, that its stored output is a valid playable opening proposal, that the expected draft revision still matches the locked draft, and that `draft_opening` still names this generation as the current candidate. It then publishes passage 1 from `playablePresentation(...)` of that saved proposal, with `story.source = playable.opening.v1` and `story_passage.source_generation_id` set to the candidate. Opening passages keep `source_generation_part` null. Hidden option intentions remain only on the generation output. Start performs no inference.

The response is the ordinary story snapshot. `canRespond` is true when the current generated interaction has no active resolution. Reopening uses `GET /api/stories/:id`. The live player route is `/play/:id`; while a generated story is waiting it shows fictional duration, the persisted due time, Pause/Resume when controllable, and polls saved state. Reloading does not restart the wait.

A retry with the same story ID and same candidate returns the existing story. Reusing that story ID with a different candidate, incompatible initialization or a different frozen premise returns 409. A stale, superseded, failed or malformed candidate cannot start. A candidate owned by someone else returns 404. Chamber initialization remains a separate `PUT /api/stories/:id/chamber` path and does not require generation provenance.

Asynchronous start receipts, live generation, group readiness and funding checks remain unimplemented. Generated option resolution is connected through `/resolutions/...` and a scripted continuation worker, including timed results that reuse the ordinary interval executor.

## Distinguish lifecycle from interruption

Use a small lifecycle such as draft, live, finished and deleting. Track operation progress separately. For a live story, manual pause and a system blocker are independent: a player can pause a story already blocked by budget, and replenishing its allowance must not clear that pause.

The current live phase identifies a quiet interval, a decision awaiting input or an outcome being resolved. The snapshot exposes this together with manual pause, any blocker, pending commands and permitted actions. Derive presentation labels from those fields instead of storing contradictory booleans such as running and finished together.

| Condition | Visible behavior and recovery |
| --- | --- |
| Manual pause | No progression; authorized resume preserves remaining time and any independent blocker. |
| Insufficient generation allowance | Show the binding window/funding limit and eligible time when known; preserve saved results or hold required progression. Explicit Resume rechecks every limit; no implicit on-demand charge. |
| Invalid output or exhausted provider retries | Keep the committed situation. Offer bounded retry where authorized; do not reapply the last effect. |
| Unresolved external billing outcome | Show generation held; retain its reservation until reconciled. Ordinary retry cannot bypass it. |
| Missing participant policy or no permitted autonomous response | Hold the affected resolution and identify what input/authority is needed. |
| Delayed processing/service unavailable | A received command remains pending; do not mislabel it as completed or as a player's manual pause. |

Entering a progression blocker preserves remaining time through the same timing rules as a hold. The prepared [usage policy](../platform/spending-and-entitlements.md#hold-and-recovery-semantics) selects explicit Resume after usage recovery by default; separately opted-in automatic recovery still rechecks all authority and cannot clear manual pause or uncertainty. No held-time catch-up work is awarded. A usage-window reset changes eligibility, not lifetime funding or the accepted intention. Reading a story, choosing to pause and checking operation status must not themselves need inference budget. These window/recovery controls remain unimplemented.

If a decision was sealed before generation failed, retry the same frozen resolution. If a product action permits changing that intention instead, explicitly abandon the resolution, fence its attempts and issue a new decision/version; do not mutate a sealed input behind a retry button.

If a deadline expired with no permitted default, recovery cannot simply unpause an already expired button. An authorized request for fresh input reissues the decision version and a new response window, preserving previously accepted intentions only where the situation still makes them valid. Old notification actions remain expired. Make this explicit in the recovery UI rather than leaving a permanently blocked decision.

## Membership and settings changes

The distant small-party aspiration can include an invited friend. It is not the solo first-playable milestone. The exact live acceptance for invite and join is Proposed/Blocked. This page does not implement that invitation. Adding or transferring character control during live play stays deferred. When a story has more than one participant, each participant must still be able to leave or lose access. Revocation takes effect immediately for reads, commands and pending deliveries, even when Temporal is down. It increments the access/control version so in-flight results cannot ignore changed authority.

Leaving does not silently kill, delete or transfer the character. Apply an explicitly agreed continuation policy or hold the group until one exists. Owner departure/account deletion likewise needs a defined retain/transfer/delete policy before that user-facing action ships. The application must not trap someone in access merely because the narrative consequence is unresolved.

Shared settings change through versioned commands. Capture which settings apply to each published decision and generation. A change in contact preferences is personal and takes effect for future unsent deliveries; changing group tone, pace, autonomy or funding affects the group and needs the selected authority. Neither a membership tier change nor a preference change rewrites committed history or silently changes the payer for an in-flight request. Who may commit a shared action, and what happens on stale, late, or withdrawn consent, stays Proposed in [the consent and resolution matrix](../../../work/designs/backlog/shared-play/README.md#consent-and-resolution-matrix).

## Finish and delete

Finishing is an application transition: atomically commit the conclusion, mark the story finished, close/invalidate outstanding decisions, fence prepared results and create any final report intent. The workflow then completes at a safe boundary. If it crashes after the database commit, retry returns that same conclusion. No further storyline generation is scheduled.

Finished stories remain readable; presentation-only work such as a recap or final illustration may complete within its separate budget and must not reopen the story. Character death does not automatically mean the whole shared story is finished; that is a narrative/product decision. Carrying survivors into another story is outside the initial implementation.

Deleting first removes access and fences writes in PostgreSQL, then reliably requests workflow shutdown and cleanup. Generation/media Activities recheck the deletion fence before attaching artifacts; orphaned objects are cleaned up. Keep a minimal deletion marker/operation identity long enough to prevent delayed work from recreating removed data. Do not delete the only record needed to reconcile an outstanding external charge.

The presentation of finished stories, player departure rule, owner-deletion policy and automatic recovery preference remain unsettled product decisions with [player data lifecycle](../../../work/designs/backlog/player-data-lifecycle/README.md). The technical contracts above ensure those choices can be implemented without guessing or losing state.

## Workflow replay compatibility

**Data safety.** Replay and compatibility proofs never authorize deleting or resetting existing data. Dropping or resetting retained prototype (POC) stories, drafts or histories is a separate owner-authorized, destructive operation; a statement elsewhere that a development database may be reset describes disposable local environments only and is not authority to delete retained data. **Proof limits.** The fork proofs (`createStoryForks`, `projectV2HistoricalCampaign`, `lockedCheckpointMatches`) are source-observed and disposable-SQL evidence for the paths they exercise. No distributed play-forward, multi-worker or hosted fork acceptance has been run.

A sleeping, travelling or working character can outlive a code upgrade. Temporal replays the earlier command history, so a worker that changes that command sequence is non-deterministic even when TypeScript builds. A workflow name ending in `V1` is not a deployment pin.

**Selected first proof:** keep new workflow code backward compatible and replay real recorded histories from a disposable local Temporal service, including a still-sleeping workflow and a completed one. `patched()` is allowed only with an explicit unique patch id and a replay proof, not on every edit. Worker Deployment version pinning is a later hosted target, after the local Temporal server and SDK are shown to support it. Continue-As-New waits on a measured history length. Restart a separate worker during one accepted sleep and complete it under the same SQL operation identity: pure replay does not prove the SQL or outbox result.

**Negatives:** do not store account secrets, provider bodies, private narrative or production histories in the replay corpus. A green suite that cannot fail a deliberate incompatible fixture is not the proof. Do not build production build-id routing before that replay proof.