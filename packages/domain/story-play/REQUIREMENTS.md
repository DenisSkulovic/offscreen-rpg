# Story Play requirements

The requirement set of `@offscreen/story-play`, ID prefix `SP`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). It states what must hold, not how the current code does it. Product intent lives in [`docs/product/`](../../../docs/product/README.md); cross-package financial, security and inference guarantees live with their technical owners and are linked, not restated. The source map, realization and known gaps live in the [package README](README.md); proof lives in tests and evidence.

Statements marked **(not built)** are required but not realized. Statements marked **Needs clarification** are unresolved; the behavior they describe stays until its owner settles it. Realization gaps and open test obligations are in the README.

## Purpose

Play a story: admit what a participant asked for, run the writer on that admitted work, keep the writer's changes private until they are published, publish the result atomically, and serve the story's history back exactly as it was. Consumers are the API host (commands, quotes, reads, streams, development inspection), the Worker host (durable execution and recovery), the browser (request and response shapes) and migration composition (persisted relations).

Story Play owns story admission, writing execution, private working changes, publication, story history and its inspection contracts. It relies on, and does not restate:

| Owner                                                                                                          | Responsibility Story Play consumes                                                                                       |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [Stories](../stories/README.md)                                                                                | Story identity, membership, participant authority, immutable configuration revisions                                     |
| [Storyteller](../storyteller/README.md)                                                                        | Reusable creative profiles and skills at exact versions                                                                  |
| [Document Collections](../../platform/document-collections/REQUIREMENTS.md)                                    | Committed documents, immutable bodies, editions, adoption and managed publication                                        |
| [Agents](../../ai/agents/README.md)                                                                            | Generic agent turn execution, effect keys and terminal outcomes                                                          |
| [Models](../../ai/models/README.md) and [requirements](../../ai/models/CONTRACT.md)                            | Guarded provider dispatch, transports and preview                                                                        |
| [Usage](../../commerce/usage/README.md) and [financial integrity](../../../docs/system/financial-integrity.md) | Financial custody: accounts, limits per mode, operations, reservations, one-send authorization, settlement, holds, flags |
| [Identity and access](../../../docs/system/identity-and-access.md)                                             | Per-resource authorization, revocation, concealment and the participant data lifecycle                                   |

Apps remain composition roots: they parse configuration, authenticate, map refusals to HTTP and host the runtime; they hold no story logic.

## Required behavior

### Starting a story

- **Prepared opening.** A participant can start an authored prepared experience. Its reviewed release is verified by the server and published as the story's first passage in the launch transaction: no writer attempt, no model call, no financial operation, no fabricated execution, seal or settlement. A stale or unverifiable release is refused and nothing is created. A prepared opening has no development hold. ([vision](../../../docs/product/foundations/vision.md), CONVERGENCE §1, D-7)
- **Custom story.** A participant can start a story from one verbatim Story Prompt of up to 24,000 UTF-16 code units, with optional profile, references and creative settings. The prompt is stored and passed to the writer without truncation, including NUL and non-BMP characters; an unpaired surrogate is refused before any effect. The bound itself is owned by Stories and the [vision](../../../docs/product/foundations/vision.md).
- **Two generated missions.** A custom story runs a creative initialization (which publishes a non-playable foundation) and then a separate opening mission (which publishes the first playable passage). A foundation never offers a decision.
- **Automatic opening.** After the foundation commits, the opening is admitted automatically under the consent given at launch, if that consent is still valid and funding allows it. If not, the foundation is kept and the story records that its opening is blocked (funding unavailable or consent expired). The automatic path, recovery and reads never admit a blocked opening.
- **Opening recovery.** For a blocked opening, the participant can request a fresh quote, consent again and start the opening. This admits the same single opening slot. The foundation is never regenerated and no new story is created.
- **Development hold.** An authorized development user can launch a custom story, in live or scripted execution, with its opening held after the foundation, then start the opening with the same explicit command, a fresh quote and new consent. Hold requires development designation at launch; anyone else is refused. Holding changes no funding, consent or designation rule.

- **Launch identity and status.** Each launch has one server-minted launch id bound to exactly one quote. A participant can ask for the status of a launch by id at any time. A missing or foreign launch is answered with a concealed not-found. Absence is reported as proven non-admission only when it is conclusively verified; quote expiry alone does not establish it. Otherwise the answer is unknown. An absent, unverifiable or contended lookup may stay unknown; `certainAfter`, when given, is the earliest time at which conclusive verification can be attempted, not a promised resolution time. The proof depends on database operating conditions (a single fenced writable primary, acknowledged durable commits for these transactions, and a primary clock that never steps back), which the database owner must state; they are not Story Play's to own.

### Continuing a story

- **Decision.** The current participant can choose one offered intention of the current playable passage. The choice names the passage it was made from; a choice from any other passage, or an intention not offered by it, is refused. The admitted command records exactly which intention was chosen.
- **One slot per boundary.** Each published boundary admits at most one progression. Competing commands for the same boundary leave exactly one admitted; the others read the current state and incur no expense.
- **Reading on.** (not built) When the current playable passage offers no intentions and does not end the story, the current participant can ask for the next passage without an intention. It is admitted, quoted, replayed, retried and refused exactly like a decision, and it names the passage it was made from ([options and choices](../../../docs/product/story/options-and-choices.md#continuing-a-story)).
- **Ending.** (not built) A published passage that ends the story makes it ended: no decision, reading on or retry is admitted afterwards, and each is refused with one closed refusal code. Reads, history, the archive and forks from earlier passages are unaffected.
- **Past offers are inert.** An offer from a past passage is never executable, from any surface.
- **No silent substitution.** A failed admitted intention never becomes a different choice, a regenerated choice or a new boundary. It stays the same admitted work until it publishes or the participant explicitly retries it.
- **Explicit retry.** After an attempt has a resolved failure, the participant can retry the same admitted work with a fresh quote and new consent. A retry runs on the same admission and captured configuration, as a new funded task with its own envelope. Retry is never automatic. Earlier expense stays settled and counted. Retry is refused while the failure is unresolved (`held`, unknown expense, unknown effects or unknown commit).

### Commands, quotes and consent

- **Quotes.** Every command that can spend is preceded by a server-signed quote bound to the actor, the command key, the purpose, the exact selection and the price terms, with a bounded lifetime. A prepared launch is quoted with zero caps and no route. A new admission requires a current valid quote; one that is expired, foreign, altered or for other terms is refused.
- **Exact replay.** Every command (launch, decision, opening start, retry) has one receipt holding its complete canonical intent. Repeating the same command key with the same intent, by an actor who can still read the story, returns the original receipt with no new effect. Replay of a committed receipt does not depend on an unexpired quote or consent, current funding, a currently configured execution runtime or unchanged commercial terms. The same key with a different intent is refused as a conflict. Equality is exact, not by digest alone; free-text parts are referenced so that erasure does not change replay equality.
- **Atomic admission.** Admission, the opening of the financial operation, the story creation (for a launch) and the receipt commit together or not at all. A refusal at any step leaves nothing behind. Financial locks are taken first, in the canonical order owned by [Usage](../../commerce/usage/REQUIREMENTS.md#required-behavior); Story Play rows are locked last.
- **Combined affordability.** A custom launch is refused unless the initialization and the opening are affordable together; initialization funds are released before the opening is funded.
- **Closed refusals.** Every refusal is one code from a closed set that the API host maps to a stable HTTP problem. Refusals do not reveal whether a story the actor cannot access exists.
- **Refusals a participant can act on.** (not built) The closed set tells apart, so the story screen can name them ([reading and choosing, states](../../../docs/product/experience/reading-and-choosing.md#states), [story-play-web](../../web/story-play/REQUIREMENTS.md) SPW-16 to SPW-21): another step of the story already running; the account not holding live writing; the day's steps used up, with the time the account can continue; and an exhausted allowance or limit.

### Execution modes

- **Two modes, both required.** A story is either **live** (real provider) or **scripted** (provider-free model transport behind the same boundaries). Both remain supported capabilities.
- **Fixed per story.** A story's mode is fixed at its first admission and every later admission, retry and opening of that story uses it. Mode is never switched by configuration change, process restart or worker routing.
- **Genuine boundaries in both modes.** Authentication, participant authorization, admission, durable execution, financial reservation, dispatch, settlement and publication are the real mechanisms in both modes. Only the model transport differs.
- **Isolation.** Each mode's work is a Usage operation in that mode, checked only against that mode's platform and account limits ([Usage](../../commerce/usage/REQUIREMENTS.md#required-behavior)). Spending or a limit in one mode never affects the other; a zero live limit does not block scripted play, and scripted limits are never consulted for live spend.
- **Scripted mode is development-only.** It is offered only in the development deployment with a scripted runtime configured, and is unavailable everywhere else. A mode that is not configured is refused, never substituted.
- **Funding semantics are unchanged.** The payer is the authenticated actor's own enabled Usage account, never inferred from story ownership. Product-path funding and internal diagnostic budgets stay separate, and no credits are invented.

### Writing execution

- **Durable start.** Admitted work starts after its transaction commits. A start that did not happen (crash, lost acknowledgement, unavailable engine) is found and started by recovery; the command response never fails because of it.
- **Exact executor.** An attempt is bound to exactly one execution, recorded both by Story Play and by Usage. Every later step, tool call, seal and publication verifies that exact execution; any other is refused.
- **Captured composition.** The writer runs on the configuration captured at admission (profile revision, skill versions, references, creative settings, route and caps). A composition that no longer matches what was admitted is refused before any dispatch.
- **Mission inputs.** Initialization receives the prompt, effective settings and references. The opening receives the committed foundation and the prompt. A continuation receives the last passage and the exact chosen intention.
- **Paid steps.** Each model call is reserved, authorized for one send, sent at most once and settled through Usage, and its result and settlement are recorded together. Story Play owns the domain lifecycle of the step; Models owns bounded native invocation, native result validation and authenticated supplier evidence, and Usage owns all financial decisions. This responsibility split is not yet built.
- **Authoritative result delivery (selected; not built).** A generated answer or proposal may continue the turn only when the exact executor, logical step and physical try match the live, authoritative committed result and Usage confirms clearance for that exact physical attempt under its immutable admitted binding. The accepted result is the committed result, not a local candidate with different bytes. Missing, mismatched, erased or financially unresolved facts, or unknown acknowledgement of the decisive read, never authorize continuation or another send. Result recovery does not decode content or wait for codec admission while holding financial serialization. Attributable expense is settled even when output cannot be accepted. Operation-wide publication clearance remains a separate requirement.
- **Input capture before dispatch.** Before any byte of a step can be sent, its model input (instructions, messages, exposed tool schemas, route and options) is durably recorded with the step's input manifest, and every input is verified as not erased. A step whose input cannot be captured, or whose input is erased, is not sent.
- **Step cutoffs.** A step whose input exceeds its bound, or an attempt whose execution history reaches its cutoff, sends no further step. A cutoff or deadline stops fresh work only: it does not establish financial or effect clearance, and an unresolved outcome is still held, not classified as a known failure.
- **Physical tries.** A step makes another physical try only after the previous try is proven unsent and released, and only within the remaining authority, deadline and budget. Verification or replay of an existing reservation must use its original immutable facts and must never allocate a fresh reservation when the expected reservation is missing, mismatched or no longer reserved (selected; replay-only enforcement not built).
- **Tool effects.** Each tool call has a stable effect identity. A committed effect is never applied twice; a call that never ran is recorded as not invoked.
- **Terminal proposal.** The writer ends by submitting one proposal whose shape depends on the mission: initialization proposes document changes only; opening and continuation also propose a passage and zero to four offered intentions, and say whether the passage ends the story (not built: one to four, and no ending). A proposal that could not publish is refused before it seals. A seal is final.
- **Cancellation** is checked before every step, tool call and dispatch. It stops new sends, lets in-flight evidence settle, and never means zero expense or discards working changes before settlement. A cancelled turn does not continue from a newly delivered or recovered model result; a result already committed remains historical evidence (selected; successor delivery fence not built).

### Private working changes and drafts

- The writer's file operations act on a private working set of the attempt. Nothing in it is visible to participants until publication.
- Writer-visible areas are separated: candidate files may be selected for publication; scratch files never can. A path is unique among live files of one area; a cross-area move is refused.
- Every committed working mutation is recorded as an immutable revision. Discarding or moving keeps the history.
- Retained private drafts are created only from the sealed proposal at publication, continue into later missions only as read-only copies, and are released only by the writer's proposal or the owner. Releasing unmounts a draft from future missions and keeps its bytes. An unresolved attempt never promotes drafts.
- After settlement the working set accepts no further reads or writes; its revisions stay.

### Publication

- Publication of generated work requires: a sealed attempt, the exact executor, the sealed content still live, the current participant, and financial clearance of the exact operation ([Usage clearance](../../commerce/usage/REQUIREMENTS.md#required-behavior): closed, no attempt reserved or authorized and unsettled, no unacknowledged flag). Publication itself makes no financial write. A valid seal survives blocked finance and publishes later; it is never regenerated.
- Publication is atomic: the edition, the publication record, its passage and supporting documents, the documents at hand, draft changes and the attempt's final state commit together or not at all.
- A repeated publication of the same admission returns the existing publication.
- Each publication's position in the story is one more than its admitted base. Passage numbering counts playable passages only. The playable head is the latest passage.

### Reading and history

- A participant can read the current story, its playable head and its passages, and resume after reload or absence. Reads never admit, retry, spend, dispatch or advance fiction.
- Pending or uncertain work never replaces the last published passage in any read ([reading and choosing](../../../docs/product/experience/reading-and-choosing.md)).
- A historical read of publication _p_ returns _p_'s exact state: passage and supporting document versions, edition, lineage, offered intentions and the choice made from them, the configuration that created it and the effective configuration at that boundary, the documents at hand after it, and the retained drafts active after it. A later configuration change, at-hand eviction or draft release does not alter it.
- The story archive serves documents and their history as of a publication, to authorized readers only.
- (not built) A publication read carries the passage's title when it has one and the presentation it was published with, so history shows it as published ([continuity and history](../../../docs/product/story/continuity-and-history.md#history), SPW-1, SPW-39).
- (not built) The story read says when whether a step was charged is not yet known, apart from other reasons the story waits (SPW-19).
- (not built) The story read says why a story's opening is blocked, funding unavailable or consent expired, so the participant can act on it ([story-play-web](../../web/story-play/REQUIREMENTS.md) SPW-32).
- **Progress hints.** An open browser is told that something changed, without content; the stream re-checks authority before every read it triggers.

### Recovery

- A periodic bounded pass starts pending attempts, admits due automatic openings, resolves holds whose conditions are met, closes or publishes attempts whose execution has ended, and removes operational history for erased content.
- A pass that does not finish within its run timeout ends, so it never keeps the next pass from starting ([Worker WRK-13](../../../apps/worker/REQUIREMENTS.md)).
- An execution counts as ended only on the engine's affirmative report or after its run timeout has passed with the engine not knowing it. A failed lookup changes nothing.
- An attempt whose execution ended while running is classified only as `held` or resolved failure; nothing is sent, regenerated or retried.
- A `held` attempt becomes a resolved failure only when every physical attempt is settled or released, the operation has no unacknowledged flag, and every tool effect is resolved.
- An unbound attempt past its start deadline may be ended only with a fenced proof that nothing ran **(not built)**.

### Erasure

- Lawful or security erasure of story content is one Story Play operation that removes the bytes everywhere they are referenced in that story; every reference then reads as erased, and nothing is substituted. An erased digest is never revived.
- Once erasure commits, the affected execution performs no fresh writer read, edit, generation, dispatch or submission over the erased scope; recovery and settlement of what already happened still proceed.
- Erasure never terminates an attempt that may have a paid effect in flight; the attempt is marked, cancellation is requested, and its operational history is deleted once it is closed or held.
- The authoritative body is erased in the story store at once, and operational execution history is deleted. Encrypted, access-restricted claim copies held by the execution engine expire under their lifecycle bound; erasure does not promise immediate physical deletion of every infrastructure copy.
- Settlement never depends on erased bytes; financial and recovery records keep digests, charges and states.
- Story Play exposes erasure to no caller of its own choosing. Who may invoke it externally is unresolved with the participant data lifecycle owner ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure)) and with Document Collections withdrawal; no such authority is granted here.

### Development inspection

- In the development deployment only, a developer on the configured allowlist who opted a story into inspection at launch can read that story's execution evidence: steps, tool effects, working revisions and diffs, publication changes, context metadata, expense and live preview, subject to the gates recorded in the README.
- Every sensitive read and every preview batch is audited before disclosure; an audit failure closes disclosure and never fails the writer.
- Designation, allowlist membership and current read access are re-checked on every read and on idle streams; revocation closes the stream.
- Outside the development deployment, inspection routes, the developer stream and the preview sink do not exist, and an inspection or hold request at launch is refused.

### Public surface

**Public surface.** Each entry of the package's export map exports exactly the runtime names below and nothing else.

- **SP-1** `@offscreen/story-play` exports at runtime exactly `offscreenDeploymentSchema`, `publishPreparedOpening`, `readArchiveDocument`, `readArchiveDocuments`, `readDocumentHistory`, `verifyPreparedRelease`. Nothing else is exported.
- **SP-2** `@offscreen/story-play/commands` exports at runtime exactly `AdmissionRefused`, `STORY_PLAY_LIVE_ADMISSION_REFUSALS`, `admitDecision`, `admitOpeningStart`, `admitRetry`, `commandQuoteSchema`, `effectiveSelectionSchema`, `launchInputSchema`, `launchSelectionSchema`, `launchStory`, `quoteCommand`, `quoteLaunch`, `quoteTtlSecondsSchema`, `readLaunchStatus`, `readOperationStatus`. Nothing else is exported.
- **SP-3** `@offscreen/story-play/execution` exports at runtime exactly `LIVE_OPENROUTER_CHAT_ENDPOINT`, `LIVE_OPENROUTER_NATIVE_ROUTING`, `LIVE_ROUTE_DIGEST_RESTRICTIONS`, `LIVE_ROUTE_FINANCIAL_POLICY`, `WRITER_EXECUTION`, `composeStoryPlayAuthorities`, `ensureReconcileSchedule`, `microusdPerMillionTokensToUsd`, `openRouterProviderRouting`, `requirePolicyForMode`, `scriptedSelectionAllowed`, `startAdmitted`, `storyPlayRuntime`, `writerAdmissionPolicy`, `writerRouteConfigurationSchema`, `writerRoutesConfigurationSchema`. Nothing else is exported.
- **SP-4** `@offscreen/story-play/activities` exports at runtime exactly `createActivities`, `storyTraceVocabulary`. Nothing else is exported.
- **SP-5** `@offscreen/story-play/workflows` exports at runtime exactly `attemptWorkflow`, `reconcileWorkflow`. Nothing else is exported.
- **SP-6** `@offscreen/story-play/db` exports at runtime exactly `ADMISSION_PURPOSES`, `ATTEMPT_START_STATES`, `ATTEMPT_STATUSES`, `COMMAND_KINDS`, `CONTENT_CLASSES`, `CONTENT_ENCODINGS`, `MAX_AT_HAND`, `MAX_CONTENT_DEPTH`, `OPENING_BLOCKS`, `PUBLICATION_DOCUMENT_ROLES`, `PUBLICATION_KINDS`, `PUBLICATION_PROVENANCES`, `STEP_STATUSES`, `TOOL_EFFECT_STATUSES`, `UNRESERVED_STEP_REASONS`, `WORKING_AREAS`, `WORKING_FILE_STATES`, `WORKING_REVISION_STATES`, `WORKING_SET_STATUSES`, `storyDiagnosticAccess`, `storyDiagnosticDesignation`, `storyPlayAdmission`, `storyPlayAttempt`, `storyPlayCommand`, `storyPlayContent`, `storyPlayStep`, `storyPlayToolEffect`, `storyPlayWorkingRevision`, `storyPublication`, `storyPublicationAtHand`, `storyPublicationDocument`, `storyRetainedDraft`, `workingFile`, `workingReceipt`, `workingSet`. Nothing else is exported.
- **SP-7** `@offscreen/story-play/reads` exports at runtime exactly `StoryReadRefusal`, `listPublications`, `listStories`, `readHome`, `readPublication`, `readStoryView`. Nothing else is exported.
- **SP-8** `@offscreen/story-play/schemas` exports at runtime exactly `ARCHIVE_HISTORY_PAGE_MAX`, `ATTEMPT_EXPENSE_ROWS_MAX`, `HOME_LAUNCHES_MAX`, `INSPECTION_EVENTS_MAX`, `INSPECTION_PAGE_BYTES`, `OPENING_POLICIES`, `PUBLICATIONS_PAGE_MAX`, `PUBLICATION_CHANGES_MAX`, `WORKBENCH_ATTEMPTS_MAX`, `archiveDocumentQuerySchema`, `archiveDocumentSchema`, `archiveHistoryQuerySchema`, `archiveHistorySchema`, `archivePageSchema`, `archiveQuerySchema`, `attemptEventsPageSchema`, `attemptEventsQuerySchema`, `attemptExpensePageSchema`, `attemptExpenseQuerySchema`, `attemptExpenseRowSchema`, `catalogueExperiencesSchema`, `catalogueProfilesSchema`, `catalogueTemplatesSchema`, `commandQuoteResponseSchema`, `commandQuoteSchema`, `commandReceiptSchema`, `creativeOptionsSchema`, `decisionRequestSchema`, `devCursorPattern`, `devEventSchema`, `effectiveSelectionSchema`, `executionModeSchema`, `homeLaunchSchema`, `homeViewSchema`, `inspectionAttemptStatusSchema`, `inspectionCoverageSchema`, `inspectionEffectSchema`, `inspectionEffectStatusSchema`, `inspectionPurposeSchema`, `inspectionStepSchema`, `inspectionStepStatusSchema`, `launchPhaseSchema`, `launchQuoteRequestSchema`, `launchQuoteResponseSchema`, `launchReceiptSchema`, `launchRequestSchema`, `launchSelectionSchema`, `launchViewSchema`, `microusdSchema`, `openingStartRequestSchema`, `operationStateSchema`, `operationViewSchema`, `phaseCapsSchema`, `playerEventSchema`, `playerPhaseSchema`, `problemSchema`, `publicationChangeSchema`, `publicationChangesPageSchema`, `publicationChangesQuerySchema`, `publicationPageSchema`, `publicationSchema`, `publicationSequenceSchema`, `publicationsQuerySchema`, `quoteTokenSchema`, `retryOfferSchema`, `retryRequestSchema`, `starterPinSchema`, `storyPageSchema`, `storySummarySchema`, `storyViewSchema`, `workbenchAttemptSchema`, `workbenchContextSchema`, `workbenchQuerySchema`, `workbenchSchema`. Nothing else is exported.
- **SP-9** `@offscreen/story-play/progress` exports at runtime exactly `PLAYER_STREAM_LIMITS`, `PlayerStreamLimitError`, `createHintPublisher`, `createStreamLimits`, `hintChannel`, `openPlayerStream`, `readPlayerPhase`. Nothing else is exported.
- **SP-10** `@offscreen/story-play/inspection` exports at runtime exactly `AuditUnavailable`, `DEV_STREAM_LIMITS`, `createPreviewDisclosure`, `createPreviewPublisher`, `devCapabilities`, `devChannel`, `inspectionConfigSchema`, `inspectionLaunchDeps`, `installPreviewPublisher`, `listAttemptEvents`, `openDevStream`, `readAttemptExpense`, `readDevEvents`, `readPublicationChanges`, `readWorkbench`. Nothing else is exported.

## Invariants

**Authorization.**

- Every command, read and stream authorizes the actor against the current resource before reading or returning protected data. A missing or foreign story is a concealed not-found.
- Only a current participant with decision authority can spend or progress a story. Reading, ownership or inspection grants neither.
- Removing participation revokes it immediately and fences unfinished execution under the same serialization as publication; reinvitation never revives a fenced attempt ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
- Development inspection grants no spend, start, retry, publication, mutation, recovery, cancellation or access to anything other than the designated story.

**Progression and identity.**

- At most one admission per story boundary, one publication per admission and one publication per position.
- Published passages, publication records, admitted intents, receipts and captured configuration are immutable. A historical identity is never reused or rewritten.
- A foundation never offers intentions; an opening requires a foundation base; a continuation requires a passage base.
- An offered intention is executable only from the playable head it was offered on.

**Money and uncertainty.** (Usage owns the financial semantics; Story Play must not weaken them.)

- Unknown provider expense, unknown execution effects and unknown commits are never treated as safely failed, as zero, or as success. They hold the attempt.
- A fresh funded retry requires a resolved failure, applicable clearance and new consent.
- A paid result or committed tool effect is never repeated, and a sealed result is never regenerated.
- Known expense is recorded even when the output is invalid, cancelled or erased.
- Story Play honors Usage's concurrency restrictions as they are selected and never works around them. The current selected restriction is one open live operation and one authorized, unsettled live attempt at a time (`live_busy`, [USG-50](../../commerce/usage/REQUIREMENTS.md#required-behavior)); it is Usage's, not a Story Play requirement.

**Privacy and custody.**

- Working changes, drafts and execution evidence are never visible to participants or to other stories. Content is never referenced across stories.
- No private body appears in logs, metrics, traces, broker storage or unencrypted operational history. Hidden model reasoning is never captured. Credentials and provider secrets are never recorded.
- Observations of documents carry scope, identity and revision, not paths or bodies.

**History and evidence retention.**

- Complete historical story state at every published boundary is kept for the story's lifetime, in production as well as development: enough to read it exactly and to start a future fork from it. No time-based expiry removes it.
- Meaningful execution evidence (model outputs, tool inputs and results, served document versions, intermediate working revisions, retained and released drafts, failures and refusals) is kept for the story's lifetime, in production as well as development, independently of whether anyone inspects it.
- Only optional evidence (model inputs not referenced by anything authoritative) may ever fall under a measured capacity limit, and only after it was captured, and its removal leaves a visible marker. Recovery evidence, finance records, sealed results, publications and checkpoint-referenced revisions are never removed by a limit.
- Operational telemetry (traces, metrics, logs, engine history) is not product evidence and follows operational retention.
- A content read follows every delta chain Story Play has written: the deepest chain it reads is never less than the deepest any write was permitted, under [Text Versioning's chain policy](../../foundation/text-versioning/CONTRACT.md#bounds) now or earlier. A longer chain reads as corrupt.
- Missing, erased, corrupt, truncated and empty are distinct and reported as such; nothing is reconstructed to look complete.
- Retention grants no access. Production raw evidence access is not authorized.

**Concurrency and durability.**

- Every admission, publication and effect commit is atomic with its records, and an acknowledged commit is durable.
- Duplicate deliveries, retried activities, competing recovery passes and concurrent commands converge to one outcome.
- Order of recorded evidence equals visibility order, so a reader resuming after an ordinal never skips a lower one.

## Bounds

Values marked **policy** are selected to satisfy a requirement and change only through their owner with evidence; they are not requirements in themselves.

| Bound                                 | Kind                                  | Value and scope                                                                                                                                                               |
| ------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Story Prompt                          | **limit** (product, owned by Stories) | 24,000 UTF-16 code units, stored without truncation                                                                                                                           |
| Launch and quote request body         | limit (FSX §4.2)                      | 256 KiB on the two launch routes; every other route keeps the global limit                                                                                                    |
| Offered intentions per passage        | limit                                 | 0 to 4 (not built: 1 to 4)                                                                                                                                                    |
| Documents at hand after a publication | policy                                | at most 20                                                                                                                                                                    |
| Active retained drafts per story      | policy                                | 32 drafts and 8 MiB                                                                                                                                                           |
| Working sets and files                | policy                                | 8 open sets per story, 512 entries per set, 8 MiB per file, 8 MiB live candidate bytes per set                                                                                |
| Writer turn                           | policy                                | 60 steps, 120 tool attempts, 4 calls per step, per-tool input and output byte bounds, cumulative result bytes, final-output reserve and submission attempts (`WRITER_POLICY`) |
| Spend per phase and per dispatch      | policy (route configuration)          | caps carried by the quote and refused above (`live_cap_exceeded`, `live_dispatch_cap_exceeded`)                                                                               |
| Quote lifetime                        | policy                                | default and maximum 10 minutes                                                                                                                                                |
| Execution run                         | policy                                | 24-hour run timeout                                                                                                                                                           |
| Recovery pass                         | policy                                | every 60 s, at most 50 rows per class, rows older than 30 s, 10-minute run timeout                                                                                            |
| Participant progress stream           | policy                                | 2 per user per story, 20 per process, 64 queued events, 15 s heartbeat                                                                                                        |
| Developer stream                      | policy                                | 64 queued batches or 256 KiB, preview at most 5 batches/s of 4 KiB each, 15 s heartbeat, re-authorization at least every 15 s                                                 |
| Writer step (`WRITER_EXECUTION`)      | policy                                | 1 MiB step input, 8 MiB execution-history cutoff, 65,536 output tokens per step, 5-minute step deadline, at most 2 physical tries per step                                    |
| Funded throughput                     | policy (Usage)                        | one open live operation and one authorized, unsettled live attempt at a time; scripted unrestricted                                                                           |

No capacity or latency objective is selected yet: no admission latency, publication latency, concurrent stories per worker or evidence growth target. Measurement in scripted mode comes before any limit on optional evidence.

## Best effort

- **Live preview** of model output to a designated developer is attempted. Its loss, throttling or failure never blocks, retries, settles or cancels paid work, and it is never evidence.
- **Progress hints** to an open browser are attempted. A missed hint is recovered by the next read; the hint never carries content.
- **Activity diagnostics** (start and end records, metadata-only traces) are reported to host callbacks. A failing callback is ignored and never changes an Activity result. A record's absence does not mean nothing happened.
- **The Storyteller trace vocabulary** (`storyTraceVocabulary`) is Story Play's: every span name, attribute key and string value an Activity trace may carry. Every trace it reports is in that vocabulary, so the [metadata tracer](../../foundation/observability/REQUIREMENTS.md#required-behavior) exports it rather than dropping it.

## Not required

- **Forking** a story from a historical publication is a future capability. Story Play must retain its prerequisites (above), but fork execution, the Collections copy operation it needs, and fork UI are outside this package's current requirements.
- Mechanics, clocks, autonomy, free-text intentions, multiplayer, spoiler disclosure and recaps are outside the current narrative-only scope; the broader product intent in [vision](../../../docs/product/foundations/vision.md) is not revoked.
- **Terminal abandonment** of an attempt (permanently refusing its seal) and the alternative retry under a held reservation are held decisions, not requirements.
- **Production investigation** of evidence belongs to a future, separately owned administration capability.
- Money semantics (accounts, limits, operations, reservations, settlement and flags) belong to Usage; provider transport, guards and preview caps to Models; turn execution to Agents; document and edition semantics, and withdrawal of adopted sources, to Document Collections; story identity and configuration to Stories; profiles and skills to Storyteller.
- Physical layout, table shapes, lock identifiers, schedules and helper modules are realization, not requirements. Public imports and persisted relations that consumers rely on are contracts and change only with their consumers.
