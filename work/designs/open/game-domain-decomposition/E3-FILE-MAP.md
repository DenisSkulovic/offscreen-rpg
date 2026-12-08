# DOM-D01 E3 | Proposed reconstruction map

**Standing:** planner proposal, not ratified, not construction-ready. Inspected main `97f3b9f10bbbafa6a539ac74726fc608f849a178`; historical measured baseline `34c0418f848a2b5ce5e8d0530210a165d2c9aba8`. DOMAIN-CRAFT-01 has integrated type ownership; current source paths remain 117 and test/support paths 73. Use current `@offscreen/db` Db/Tx imports, not the historical Document Collections aliases. [E3](E3-STORY-PLAY-RECONSTRUCTION.md) · [Measured source evidence](STORY-PLAY-SOURCE-MAP.md). All 117 current production source paths and 73 test/support paths allocated below. This is a provisional destination proposal, revised in place as operation-level necessity, legacy and ownership are established; it is not permission to move every existing mechanism unchanged. Detailed external caller reachability, legacy native test refit and compiled/registry proof remain outstanding. No commission or qualification waiver.

## 1. What we are trying to fix

Story Play is not a generic game engine. It owns the state and rules of playing a story and the work needed to produce the next published result. The current 665 KiB is partly real product work: funded actions, writer tools, private editing, published history, recovery, authorization and evidence. The avoidable cost is that common operations live under one particular action, similarly named files do different things, substantial factories masquerade as indexes, and the earlier non-funded admission body is still shipped for old tests. Physical extraction alone removes only about 7% of the current bytes (before new exports and table movement); it is not the goal.

The working allocation retains Play, writing and private workspace together and compares extracting Inspection for distinct developer permissions, audit and metadata projections using the existing narrow launch/preview connections. Extraction must earn its dependency/ownership boundary against an internal module; neither is ratified. Existing Stories, Storyteller, Collections, Agents, Models, Usage and Text Versioning remain the owners of their real capabilities. No separate generation, workspace, core, contract or engine package. Keep the actual product, SQL and recovery behavior. Use simple names, and keep precise financial/locking terminology where it carries a guarantee. A new file needs a recognizable job; not a new interface for every helper. No general simplification of product scope.

## 2. Destination a developer can navigate

```
packages/domain/story-play/src/
  commands/          request, quote, accept/replay, eligibility, status
  writing/           writer composition, context, policy, attempts and tools
    attempts/        bind, close, publish, executor checks, execution state
    steps/           financially authorized model calls and results
    tool-effects/    recorded tool actions and settled reads
    tools/           actual writer-facing bindings
    retrieval/       grep/search over the writer's visible documents
  workspace/         private file operations, revisions, receipts and selection
    drafts/          retained private drafts
  content/           read, write, erase stored story text
  publication/       submit and publish; prepared releases; writer references
  reads/             story view, home, lists, publications and archive
  progress/          player phase, hints and stream
  execution/         native Temporal start and recovery
    recovery/       schedule, bounded scan, history erasure
  workflows/         native deterministic Temporal workflows
  activities/        native Activity bindings; worker context and heartbeat
  db/tables/         cohesive declarations
  schemas/           browser-safe schemas
  deployment.ts
  index.ts

packages/domain/story-inspection/src/
  config.ts          deployment and inspector allowlist
  designation.ts     current inspection authorization and launch grant
  audit.ts           append-only safe access records
  launch.ts          existing optional launch dependency
  workbench.ts       authorized metadata view
  events.ts          authorized execution records
  live/              developer stream and preview publisher
  schemas/           browser-safe diagnostic contracts
  db/tables.ts       designation and access audit
  index.ts
```

Root `src/workflows/` and `src/activities/` are the fixed native paths in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape). Keep them and the native registered names. Do not introduce nested framework conventions and adjust enforcement just to make a diagram symmetrical. Ordinary domain functions (including the paid `generateStep` operation) do not depend on Temporal; Activities adapt to the actual executor, and call domain functions. `execution/` has a real native integration purpose: start the job and recover it. The proposed root `writing/` is the story-specific work, not a second runtime abstraction.

A human should be able to trace a decision: `commands/decision.ts` → `commands/run-command.ts` → `execution/start.ts` → `workflows/attempt.workflow.ts` → `activities/create-activities.ts` → `writing/compose-mission.ts`, `writing/steps/generate-step.ts`, `workspace/edit-files.ts` → `publication/submit-proposal.ts`, `publication/publish-attempt.ts`, `publication/commit.ts` → `reads/story-view.ts`. Prepared launches still publish directly; retries retain their accepted action. README examples must reflect actual calls rather than imply that all of these are new public APIs.

### Complete physical source allocation

All paths relative to `packages/domain/story-play/src/` unless prefixed `I:`, meaning `packages/domain/story-inspection/src/`. Multiple destinations are deliberate responsibility splits, not duplicated code. Braced names denote the listed actual files. Preserve names of externally observable functions, registered Workflows/Activities, tools, persisted identifiers, routes and DTOs unless an explicitly listed TypeScript import changes. These are source destinations, not line-count quotas.

| Current | Proposed destination |
| --- | --- |
| `activities/generate-step.ts` | writing/steps/generate-step.ts |
| `activities/index.ts` | activities/create-activities.ts + activities/runtime.ts + writing/attempts/execution-state.ts + writing/mission-cache.ts + activities/index.ts (exports) |
| `activities/types.ts` | activities/types.ts |
| `admission/admit.ts` | commands/eligibility.ts + commands/records.ts + commands/receipts.ts + commands/transaction.ts + commands/launch.ts; old dispatcher retired after test migration (see §3) |
| `admission/command.ts` | commands/receipts.ts + commands/records.ts + content/locks.ts; old request schemas test-only during transition |
| `admission/decision.ts` | commands/decision.ts + commands/run-command.ts |
| `admission/head.ts` | commands/eligibility.ts; old request schemas test-only during transition |
| `admission/index.ts` | commands/index.ts + execution/index.ts; inspection exports move to I:index.ts |
| `admission/intent.ts` | commands/intent.ts |
| `admission/launch.ts` | commands/launch.ts + commands/consent.ts + commands/transaction.ts + commands/funding.ts + commands/refusals.ts + writing/composition-digest.ts |
| `admission/opening-start.ts` | commands/start-opening.ts |
| `admission/opening.ts` | commands/continue-opening.ts |
| `admission/quote.ts` | commands/quotes.ts + commands/consent.ts (shared quote terms) |
| `admission/refusals.ts` | commands/refusals.ts |
| `admission/retry.ts` | commands/retry.ts |
| `admission/status.ts` | commands/status.ts |
| `archive/read.ts` | reads/archive.ts (current exact document/history operations; old readArchive/readArchiveEntry exports are caller-census retirement candidates) |
| `at-hand/convert.ts` | publication/writer-references.ts |
| `attempts/attempts.ts` | writing/attempts/records.ts; old unfunded insertAttempt test-only during transition |
| `attempts/bind.ts` | writing/attempts/bind.ts |
| `attempts/close.ts` | writing/attempts/close.ts |
| `attempts/fence.ts` | writing/attempts/fence.ts |
| `attempts/publish.ts` | publication/publish-attempt.ts (funded entry, clearance, readback) |
| `attempts/tools.ts` | writing/tool-effects/not-invoked.ts |
| `content/content.ts` | content/read.ts + content/write.ts + content/erase.ts + content/errors.ts |
| `content/policy.ts` | content/policy.ts |
| `db/tables.ts` | db/tables/{gameplay,workspace,execution-records,content,columns,index}.ts + I:db/tables.ts |
| `deployment.ts` | deployment.ts |
| `drafts/active.ts` | workspace/drafts/active.ts |
| `drafts/capacity.ts` | workspace/drafts/capacity.ts |
| `drafts/provider.ts` | workspace/drafts/filesystem.ts |
| `drafts/settle.ts` | workspace/drafts/settle.ts |
| `effects/effects.ts` | writing/tool-effects/records.ts |
| `effects/read-fence.ts` | writing/attempts/read-fence.ts |
| `effects/settle-read.ts` | writing/tool-effects/settle-read.ts |
| `execution/composition-digest.ts` | writing/composition-digest.ts |
| `execution/quote-token.ts` | commands/quote-token.ts |
| `execution/start.ts` | execution/start.ts |
| `execution/synthetic-funding.ts` | execution/synthetic-funding.ts |
| `execution/usage-binding.ts` | writing/usage.ts |
| `execution/writer-policy.ts` | writing/route-policy.ts |
| `index.ts` | index.ts |
| `inspection/audit.ts` | I:audit.ts |
| `inspection/config.ts` | I:config.ts |
| `inspection/designation.ts` | I:designation.ts |
| `inspection/events.ts` | I:events.ts |
| `inspection/index.ts` | I:index.ts |
| `inspection/manifest.ts` | I:workbench.ts |
| `inspection/providers.ts` | I:launch.ts |
| `prepared/verify.ts` | publication/verify-prepared.ts |
| `progress/dev-stream.ts` | I:live/stream.ts |
| `progress/hints.ts` | progress/hints.ts |
| `progress/index.ts` | progress/index.ts + I:index.ts |
| `progress/player-phase.ts` | progress/player-phase.ts |
| `progress/player-stream.ts` | progress/player-stream.ts |
| `progress/preview-publisher.ts` | I:live/preview.ts + writing/preview.ts (existing port types only) |
| `publication/commit.ts` | publication/commit.ts |
| `publication/generated.ts` | publication/publish-attempt.ts (fold internal generated guard/delegation; retire forwarding file after caller/test reconciliation) |
| `publication/prepare.ts` | publication/prepare.ts |
| `publication/prepared-opening.ts` | publication/prepared-opening.ts |
| `reads/home.ts` | reads/home.ts |
| `reads/index.ts` | reads/index.ts |
| `reads/publications.ts` | reads/publications.ts |
| `reads/story-list.ts` | reads/story-list.ts |
| `reads/story-view.ts` | reads/story-view.ts |
| `reconcile/executions.ts` | execution/recovery/erasure.ts |
| `reconcile/reconcile.ts` | execution/recovery/reconcile.ts + execution/recovery/queries.ts |
| `reconcile/schedule.ts` | execution/recovery/schedule.ts |
| `schemas/archive.ts` | schemas/archive.ts |
| `schemas/catalogue.ts` | schemas/catalogue.ts |
| `schemas/commands.ts` | schemas/commands.ts |
| `schemas/dev-stream.ts` | I:schemas/dev-stream.ts |
| `schemas/index.ts` | schemas/index.ts + I:schemas/index.ts |
| `schemas/inspection.ts` | I:schemas/inspection.ts |
| `schemas/progress.ts` | schemas/progress.ts |
| `schemas/publications.ts` | schemas/publications.ts |
| `schemas/receipts.ts` | schemas/receipts.ts |
| `schemas/selection.ts` | schemas/selection.ts |
| `schemas/status.ts` | schemas/status.ts |
| `schemas/stories.ts` | schemas/stories.ts |
| `steps/authorize.ts` | writing/steps/authorize.ts |
| `steps/binding.ts` | writing/steps/binding.ts |
| `steps/capture.ts` | writing/steps/capture.ts |
| `steps/recover.ts` | writing/steps/recover.ts |
| `steps/release.ts` | writing/steps/release.ts |
| `steps/reserve.ts` | writing/steps/reserve.ts |
| `steps/settle.ts` | writing/steps/settle.ts |
| `worker.ts` | activities/index.ts + execution/index.ts; retire old file and subpath |
| `workflows/attempt.workflow.ts` | workflows/attempt.workflow.ts |
| `workflows/index.ts` | workflows/index.ts |
| `workflows/reconcile.workflow.ts` | workflows/reconcile.workflow.ts |
| `working/capture.ts` | workspace/capture.ts |
| `working/changes.ts` | workspace/changes.ts |
| `working/discard.ts` | workspace/discard.ts; call the same private edit transaction as native provider mutations |
| `working/filesystem.ts` | workspace/filesystem.ts + workspace/read-files.ts + workspace/edit-files.ts + workspace/file-errors.ts; one shared working-edit transaction used also by discard |
| `working/grep.ts` | writing/retrieval/grep.ts; share only identical snapshot/deadline helpers, inventory one-area `overlayGrep` wrapper for retirement if test-only |
| `working/move.ts` | workspace/move.ts |
| `working/quotas.ts` | workspace/quotas.ts |
| `working/read-observations.ts` | writing/tools/read-observations.ts; retain exact identity/revision check and native tracker seam, resolve acknowledged cold seed in E3 §5 before implementation |
| `working/receipts.ts` | workspace/receipts.ts |
| `working/refusals.ts` | writing/tools/refusals.ts |
| `working/resolve.ts` | workspace/resolve.ts |
| `working/revisions.ts` | workspace/revisions.ts |
| `working/tools.ts` | writing/tools/workspace.ts |
| `working/views.ts` | workspace/views.ts |
| `writer/compose.ts` | writing/compose.ts + writing/compose-mission.ts |
| `writer/context.ts` | writing/context.ts |
| `writer/file-reads.ts` | writing/tools/file-reads.ts |
| `writer/file-writes.ts` | writing/tools/file-writes.ts |
| `writer/grep.ts` | writing/retrieval/grep-mounts.ts |
| `writer/policy.ts` | writing/policy.ts |
| `writer/proposal.ts` | publication/proposal.ts |
| `writer/research-tools.ts` | writing/tools/research.ts |
| `writer/run.ts` | writing/run.ts |
| `writer/seal.ts` | publication/submit-proposal.ts (existing seal, deterministic selected-edition validation pending owner decision/proof) |
| `writer/search-overlay.ts` | writing/retrieval/search.ts |
| `writer/submit-tool.ts` | writing/tools/submit.ts |


### Mixed-file decisions (readable phases, not forwarding layers)

| Source | Decided allocation and guarantees |
| --- | --- |
| `admission/launch.ts` (739 lines) | `commands/launch.ts`: `launchInputSchema`, `LaunchDeps`, `LaunchResult`, launch-specific `settled`, `lockAndReplay`, `createSelected`, `captureNewStory`, `launchShape`, `generatedLaunch`, `preparedLaunch`, `launchStory`. Move `Refused`, `Unknown`, `AdmissionRefused`, `refused`, `refuse` into `commands/refusals.ts` alongside existing code type; one refusal constructor. `commands/transaction.ts` owns `thrownRefusal`, `runFundedAdmission`, `runUnfundedAdmission` (name the prepared-launch transaction clearly), `requireReadCommitted` and its exception. `commands/funding.ts` owns `attemptDeadline`, `fundingRefusalCode`, `openAttemptOperation`; prepared launch retains ordinary transaction, no finance lock. `consentSchema`, `QuotedConsent`, `quotedTerms`, `readConsent`, `currentTerms`, `requireLiveQuote` and the free-launch terms move to `commands/consent.ts`; replace duplicate `quote.ts:priced` construction with the same terms source. No quote re-signing or digest change selected; the alternatives in E3 §7 remain open. `admissionCompositionDigest` goes with existing `compositionDigest` in `writing/composition-digest.ts`. |
| `admission/decision.ts` (306 lines) | Decision schema/type and `admitDecision` stay in `commands/decision.ts`; `CommandDeps`, `CommandResult`, `commandFields`, `CommandContext`, `CommandPlan`, `StoryCommand`, `runStoryCommand`, its hint helper move to `commands/run-command.ts`; import the existing shared `refuse` rather than duplicate it. `admitGenerated` stays with `runStoryCommand` in `commands/run-command.ts` (also called by automatic opening); it calls the row persistence functions in `commands/records.ts` and uses the existing caller finance lock. The two-stage plan has a concrete retry phase-discovery consumer. Do not split the transaction or make a generic command framework. |
| `admission/admit.ts`, `command.ts`, `head.ts` | `commands/eligibility.ts`: current head/hold/slot queries and checks, `openingStartEligibility`, `decisionEligibility`, `isRetryablePredecessor`, `currentPlayer`, `currentReader` (including actual root lock). `commands/receipts.ts`: exact command-key lock, find/insert/replay and intent comparison, `replayCommand` and `replayExisting`, existing receipt types. `commands/records.ts`: `admissionShape`, shape/result types, `persistAdmission`, `insertFundedAttempt`; evaluate direct typed purpose-specific construction only after old callers are removed. `commands/launch.ts`: `createLaunchStory`. `commands/transaction.ts`: `IsolationLevelRefused`, `requireReadCommitted`. `content/locks.ts`: `CONTENT_SCOPE_LOCK_CLASS`, shared lock and exclusive scope expression; preserve exact advisory key bytes and lock order. `AdmitResult` is still used by production launch/creation mapping: retain its needed type in records, do not erase it based on its name. Old schema/dispatcher-only symbols are test migration material; no new public bypass. |
| `activities/index.ts` (419 lines) | Native `activities/runtime.ts` owns `ActivityRuntime`, `currentRuntime`, sanitized SDK failures, heartbeat interval/`alive` (take the existing runtime callback). `writing/attempts/execution-state.ts` owns `facts`/`owned` SQL and Usage actor lookup, receiving the Run identity derived by the Activity, never caller input; prefer `loadAttemptForRun` and `requireOwnedAttempt` over `facts` and `owned`. `writing/mission-cache.ts` owns the current bounded per-process promise map, executor/attempt key, construction through existing compose functions, eviction-on-rejection, cap 64 and explicit removal after close only if the cache earns its place. Cold composition must not rely on process-local read evidence; compare reconstruction from committed served revisions in E3 §7. No generic cache or sticky Worker assumption. `create-activities.ts` retains dependency overrides, mapping each existing 12 Activity names, control/financial calls and post-commit hints, `committed`, digest handling and error mapping. Index only re-exports. `generate-step.ts` belongs with domain steps (not a Temporal adapter); its generic Models interface is a pending necessity comparison, not a commitment to move unchanged. Trusted Usage calls stay within Play; preserve exact T1/T2/B and one-send behavior. No new Activity, retry or worker abstraction. |
| `writer/compose.ts` | `compose.ts` retains `composeWriter`, `WriterParts`, actual Workspace/tool/agent composition, `WriterMission` and `SealOperation`; `compose-mission.ts` owns `composeWriterMission`, `WriterAttemptIdentity`, `WriterDeps` and actual attempt/context queries, mounted providers, draft and read/write authority. Put `WriterContext`/`AtHandEntry` in `context.ts` beside `loadWriterContext`; type-only imports as needed. Do not build a new context protocol, alter tools, prompts or manifests. |
| `working/filesystem.ts` (799 lines) | `filesystem.ts` implements the native interface, calls ordinary read/edit operations; `read-files.ts` owns existing read transaction, deadline, base/working body lookup, directory and observed read handling plus readFile/exists/stat/readdir; `edit-files.ts` owns the shared `applyWorkingEdit` transaction extracted from provider `mutate` and `discardChange`, with existing lock/revision/receipt/effect order; provider edits own quota, path collision, `placeLive`, writeFile/deleteFile/moveFile and specific refusal mapping, while discard keeps its target selection/path restoration and refusal behavior. Do not duplicate the transaction or make it a generic framework. `file-errors.ts` holds the existing errors and error classification. Keep the same `WorkingFilesystemOptions`, invocation and callbacks; read helpers needed by edits can be ordinary imports, not a new repository or executor object. Do not move or repeat SQL across owner boundaries. Preserve the capture-before-write phase and the complete atomic write/record/receipt sequence, including current ESM error-class handling. |
| `content/content.ts` (558 lines) | `write.ts`: prepareContent, lockRows/liveDependents, putContent/referenceContent and reencoding helpers; `read.ts`: chainRows, readContentTexts/readUnerasedTexts; `erase.ts`: eraseContent and EraseResult, importing same private shared row/encoding operations as needed; `errors.ts`: ContentErasedError and contentFailureClass. `locks.ts` owns the same scope lock. Keep shared helpers in the file that owns them, not an additional generic storage layer. No merged collection/story content store. |
| `reconcile/reconcile.ts` | Move five existing query constructors (pending starts, due openings, held attempts, unclosed attempts, erasure pending) together to `execution/recovery/queries.ts`; actual recovery pass and report stay together. The native execution erasure helper retains exact describe/cancel/delete and marker-clear rules. Preserve recovery ordering and safety; compare random batch selection with a bounded fair indexed alternative under E3 §7 before freeze. No new scheduler or queue. |
| `admission/status.ts`, `publication/prepare.ts`, `working/grep.ts`, `writer/search-overlay.ts`, `archive/read.ts` | Retain cohesive bodies initially (with mapped names), after archive legacy caller reconciliation. Publication preparation keeps the exact selected digest and ID mapping; submit validates selected final edition before sealing if the proposed correction is approved. Preserve the existing final transactional predicates. No separate publication package. They are large, but each has a real job. Avoid mandatory function-count/file-size splitting. Use existing readable phases and remove stale chronology comments as appropriate; status retains both current launch and operation absence proof, retry checks and quote scope. Retrieval keeps aggregate deadline, bounded snapshot, cancellation settlement, masks and effect/disclosure handling. A further split is not required merely by line count. |

### Tables (no SQL change)

`gameplay.ts`: storyPlayAdmission, storyPlayAttempt, storyPlayCommand, storyPublication, storyPublicationDocument, storyPublicationAtHand. Keep the mutual admission/publication FK declarations in this one module. `workspace.ts`: workingSet, workingFile, workingReceipt, storyPlayWorkingRevision, storyRetainedDraft. `execution-records.ts`: storyPlayToolEffect, storyPlayStep. `content.ts`: storyPlayContent. `columns.ts`: existing local `ts`, `hex64`, `inList`, `cText`, `bytea` definition(s) used by multiple table modules. Move existing enum/constraint constants with their table owners; explicitly re-export existing table symbols and constants from `db/tables/index.ts`. Direct module imports, not an internal barrel loop; gameplay is referenced by workspace/execution, content by workspace/execution. Inspection gets storyDiagnosticDesignation and storyDiagnosticAccess; its designation FK points to Stories, not Play. Preserve exactly the current lack of FK on workingFile.currentRevisionSeq and audit's lack of a story FK. Inline the trivial inspection timestamp column helper locally rather than import Play's private columns or make a new generic DB module. Registry identity and migration diff must prove all 16 declarations once and zero schema change. DB type convergence WIP is a separate owner; reconcile before refactor rather than revert it.

## 3. Older admission path: retirement plan, not an unsafe deletion

Observed `admission/admit.ts` 657 lines: lines 96–436 contain the dispatcher and four earlier implementations (plus their shared old play procedure). Lines 49–64 and 443–657 contain important shared current operations. `launch`, `decision`, `opening-start`, `opening`, `retry`, `status`, and `reads/story-view` directly import shared functions; the earlier dispatch is not a public package export. `attempts/attempts.ts:insertAttempt` creates a running unfunded fixture attempt, whereas the funded composer uses `insertFundedAttempt`; keep `lockLatestAttempt`. The prepared authored flow deliberately uses a normal transaction and no generated attempt or money; **not legacy**. Code search returned no matches even for the known `admitInTransaction` symbol, so do not equate that result with a full caller census. Exact local `git grep` against the frozen and final source must close this outstanding evidence gap before removal. Preserve current production `AdmitResult` members used by existing launch mappings; remove old schemas only when actual callers are gone.

The reason the older path remains is test setup: `test/fixtures/rows.ts` calls it through `admit`, `admitted`, `launchStory`, `openWorking`. `provision()` builds a runtime-role database, whereas `test/integration/launch-admission.harness.ts:createHarness()` provisions the real Usage composition role, seeded allowance, signed quotes and actual `launchStory`. Many old tests intentionally create no Usage operation or manually bind an executor so that they can exercise a file, table constraint, seal or publication independently. Changing those fixtures blindly to funded rows changes the subject of their tests.

**Working retirement proposal:** remove the old dispatcher from production after caller and witness reconciliation. First isolate its exact existing body and exclusively old request schema/type/insert helpers in test fixtures, as a bounded transition only, using the preserved shared owner operations (relative test imports, no new package export). No production source may import that fixture. Do not call it a new product operation. Preserve the native tests while porting admission behavior witnesses to the current production path. Final target is explicit test-state setup, not a second admission implementation: where a test needs an isolated unfunded state, use the existing `test/fixtures/publication.ts:insertAdmission/insertAttempt/insertPublication` or the already existing migrator state setup from `rows.ts`, after creating the story with the real Stories operation. Keep the fixture states and current assertions exactly; do not make test-only admission decisions. Do not transplant the entire old command/receipt/retry algorithm permanently into tests. Temporary fixture retirement is required for claiming complete legacy removal; if the full test refit cannot be proved equivalent, report a held legacy-removal subtask and preserve that test-only code explicitly. No production fallback. No authorization to change production privileges, allow unfunded generation, skip checks or remove tests.

| Old witness (actual paths) | Destination of proof |
| --- | --- |
| `admission.integration.ts`: launch shape/replay, identical concurrent launch, waiting on command lock, different intent/settings, membership revocation, retry eligibility and concurrency | Existing funded launch/command harnesses; preserve distinct missing cases with real quote and funded API, not old dispatcher. Newer launch tests already cover identical concurrent launches, duplicate intent/policy/consent, prepared launch, commit unknown; command tests cover slot race, retry financial clearance, post-quote revocation. Test equivalence is not inferred solely from names. Preserve old second connection barrier, member removal serialization and rejected settings specifically. |
| Old malformed input tests in `unit/admission.test.ts` | Test actual launch/decision/opening/retry input schemas and rejection before writes (`launch.test.ts`, `commands.test.ts`, `command-schemas.test.ts`). Old arbitrary `texts`/`terms` envelope is not a public contract; keep only assertions on supported input and intent-content rules. Keep `admissionShape`, head checks, fence tests. |
| `admission.integration.ts` isolation, schema/FK, one-live-attempt, historical membership and fence tests | Retain real PostgreSQL checks; `requireReadCommitted` tested directly in non-READ-COMMITTED transaction and through actual composers where meaningful. Use explicit fixture rows to exercise constraints and executor checks. |
| `content.integration.ts` ~533–556 intent text/replay after erasure; `publication.integration.ts` ~830 decision/publication overlap; `publication-relations.integration.ts` opening/decision command/refusal/slot cases | Actual funded command/launch witness, preserve exact digest, erasure/replay and lock assertions. Existing native command-admission suite contains real decision/publication overlap. Do not claim complete coverage until test bodies are compared and executed. |
| `writer-joint.integration.ts` scenarios (launch, opening, decision, retries and prepared); final command/lifecycle cases ~603–719 | Preserve direct writer/agent, tool, publish and history witnesses with explicit fixture setup for isolated jobs. Move command eligibility/replay/race assertions to the real funded API tests. For end-to-end first playable lifecycle, preserve the current real synthetic-funded native W6 suites, including opening and prepared branches. No real provider. |
| `prepared.integration.ts` ~318 direct old dispatcher, `publication.integration.ts` prepared cases | Seed prepared admission for low-level publication tests, use current prepared `launchStory` for combined launch/publication/rollback/replay behavior. Keep the no-attempt constraint and the no-Usage rule. |
| `working.integration.ts` ~227 and `erasure.integration.ts` ~849 old retry for fixture identity; `fixtures/seal.ts`, `fixtures/publish.ts`, `fixtures/publication.ts`, `fixtures/rows.ts`, `file-reads` and `effect-custody` setup | Use real owner operations or existing explicit state seed for independent constraints, revisions, prior attempt identity and test setup. No use of old dispatcher to prove the production command. Keep actor, exact revision and executor, status, effect evidence and role assertions. |

**Hold:** full external caller inventory and one-to-one native witness reconciliation have not been independently completed. Do not commission deletion until reviewed; source map gives a decided retirement direction and explicitly separates the proof-bearing work from mechanical relocation. The old dispatcher is ~341 lines, not all 657; do not promise a 657-line or fixed LOC reduction.

## 4. Public imports and enforcement

Keep ordinary native modules and explicit `exports`. New Play `/commands` replaces `/admission`; commands index contains existing quote/selection, launch, decision, opening, retry, status and refusal exports (including existing schema/type re-exports needed by hosts). Preserve existing `admitOpeningInTransaction` signature for any actual maintained caller; internal call remains private to Play when inventory permits. Do not broaden public transaction writes. New `/execution` is the existing host runtime configuration and native start/schedule: `startAdmitted`, `StartAdmittedDeps`, `ensureReconcileSchedule`, `writerAdmissionPolicy`, `writerRouteConfigurationSchema` and types, `compositionDigest`, `storyPlayTrustedContext`, `StoryPlayAuthorityDeps`, `readSyntheticFunding`, `FundingPolicyProvider`, `QuoteKeyRing`, `WRITER_EXECUTION` (same definitions, no duplicate policy). `/activities` replaces `/worker` with `createActivities`, `StoryPlayActivityDeps`, `StoryPlayActivities` and the existing structural `PreviewPublisher`/`PreviewTarget` types. Inspection consumes only those types. Retain `./workflows`, `./db`, `./reads`, `./schemas`, `./progress`, root. Root remains the existing archive/prepared/deployment API; no broad export. Play `/progress` keeps existing player operations/types, plus existing `playerPhaseOf` and `StoryState`. Move old `/inspection`, inspection config, launch, developer stream, preview publisher and diagnostic DTO exports to Inspection root and `/schemas`; add Inspection `/db`. No compatibility path merely for a rename; atomic import migration. This is a package import change, not an HTTP, Workflow or database protocol change.

Actual caller anchors: API `bootstrap/story-runtime.ts`, `config/env.schema.ts`, `modules/story-play/{command-dependencies,story-play.providers,commands.controller,quotes.controller,reads.controller,events.controller}.ts`, Dev Stories module and providers/controllers; Worker `config/env.schema.ts`, `roles/story-play.ts`, `transports/temporal.ts` (check native path and options). Keep Worker registration `import.meta.resolve('@offscreen/story-play/workflows')` and native SDK options. Workbench web `queries.ts`, `live/use-dev-events.ts`, schemas imports; inspect actual app/web feature imports including browser-safe ordinary Play schemas, preserve accepted owner scope behavior. `tools/db-migrations/src/registry/story-play.ts` becomes Play 14-table registry plus `story-inspection.ts` two-table registry, included exactly once by aggregate registry. Preserve schema identity tests, manifest/lockfile/tsconfigs/build graph, actual build/runtime paths and dependency enforcement. Retain current Play-only trusted Usage import rule; no reverse Play→Inspection dependency, including test dependency. Native workflow path rules remain valid; update emitted import closure test's negative witness from `writer/compose.js` to `writing/compose.js`. Update table and export assertions in place. Inspection schema closure follows allowed Play `/schemas` and its actual safe transitive schema dependencies; no SQL, Node or server entry import. Do not weaken existing graph checks. Full external caller and tooling inventory is a pre-commission obligation, not established by this map.

## 5. All current test and fixture paths

Preserve test bodies and existing suite commands (`test/unit/*.test.js`, `test/integration/*.integration.js`, nested durable commands as currently owned). Don't invent folders that break test discovery. Paths below are relative to Play `test/`. All stay in Play unless stated otherwise. New Inspection package owns three diagnostic unit files. No Play test imports Inspection, which would introduce reverse workspace dependency. `execution-activities.test.ts` currently imports `installPreviewPublisher`; move its deployment/installation/no-inspector check to Inspection `dev-stream.test.ts` (publisher called with the same target, no authorized output); keep an absent-preview generation check and the existing injected-preview test in Play. If a combined installation+generation witness remains necessary, place it with existing Worker host test owner, not a cyclic package devDependency. Preserve diagnostic table/value-list tests in the moved unit files using new own declarations plus Play `/db`. Keep actual API Dev Stories/HTTP and web workbench tests. Legacy fixtures/tests have the extra disposition in §3; no test-only path is shipped in the production export graph.

| Existing test/support file | Proposed owner/destination |
| --- | --- |
| `fixtures/codec.ts` | Play, same path; update imports |
| `fixtures/postgres.ts` | Play, same path; update imports |
| `fixtures/prepared-release.ts` | Play, same path; update imports |
| `fixtures/publication.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `fixtures/publish.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `fixtures/rows.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `fixtures/scripted-writer.ts` | Play, same path; update imports |
| `fixtures/seal.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `fixtures/settlement.ts` | Play, same path; update imports |
| `fixtures/starter.ts` | Play, same path; update imports |
| `integration/admission.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/attempt-control.integration.ts` | Play, same path; update imports |
| `integration/command-admission.integration.ts` | Play, same path; update imports |
| `integration/concurrency.integration.ts` | Play, same path; update imports |
| `integration/content.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/corrections.integration.ts` | Play, same path; update imports |
| `integration/effect-custody.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/effects-concurrency.integration.ts` | Play, same path; update imports |
| `integration/erasure.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/file-reads.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/grep-native.integration.ts` | Play, same path; update imports |
| `integration/launch-admission.integration.ts` | Play, same path; update imports |
| `integration/prepared.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/privileges.integration.ts` | Play, same path; update imports |
| `integration/publication-relations.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/publication.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/seal.integration.ts` | Play, same path; update imports |
| `integration/search-overlay.integration.ts` | Play, same path; update imports |
| `integration/step-custody.integration.ts` | Play, same path; update imports |
| `integration/story-view-revocation.integration.ts` | Play, same path; update imports |
| `integration/working.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/write-create.integration.ts` | Play, same path; update imports |
| `integration/writer-joint.integration.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `integration/launch-admission.harness.ts` | Play, same path; update imports |
| `integration/durable/attempt.integration.ts` | Play, same path; update imports |
| `integration/durable/recovery.integration.ts` | Play, same path; update imports |
| `integration/durable/setup.ts` | Play, same path; update imports |
| `unit/admission.test.ts` | Play; preserve suite, legacy witness/fixture refit in §3 |
| `unit/archive.test.ts` | Play, same path; update imports |
| `unit/attempts.test.ts` | Play, same path; update imports |
| `unit/binding.test.ts` | Play, same path; update imports |
| `unit/command-schemas.test.ts` | Play, same path; update imports |
| `unit/commands.test.ts` | Play, same path; update imports |
| `unit/composition-digest.test.ts` | Play, same path; update imports |
| `unit/content.test.ts` | Play, same path; update imports |
| `unit/deployment.test.ts` | Play, same path; update imports |
| `unit/dev-stream.test.ts` | Inspection, same test-relative path; owner declarations and public Play dependencies |
| `unit/execution-activities.test.ts` | Play; move installation-specific assertion to Inspection, retain step port witness |
| `unit/inspection-authority.test.ts` | Inspection, same test-relative path; owner declarations and public Play dependencies |
| `unit/inspection-reads.test.ts` | Inspection, same test-relative path; owner declarations and public Play dependencies |
| `unit/intent.test.ts` | Play, same path; update imports |
| `unit/launch.test.ts` | Play, same path; update imports |
| `unit/prepared.test.ts` | Play, same path; update imports |
| `unit/progress-stream.test.ts` | Play, same path; update imports |
| `unit/publication.test.ts` | Play, same path; update imports |
| `unit/quote-token.test.ts` | Play, same path; update imports |
| `unit/quote.test.ts` | Play, same path; update imports |
| `unit/read-observations.test.ts` | Play, same path; update imports |
| `unit/reads-publications.test.ts` | Play, same path; update imports |
| `unit/reads-schemas-closure.test.ts` | Play; retain existing closure test, equivalent Inspection closure test with exact safe cross-package schema edges |
| `unit/reads-schemas.test.ts` | Play, same path; update imports |
| `unit/reads-story.test.ts` | Play, same path; update imports |
| `unit/reconcile.test.ts` | Play, same path; update imports |
| `unit/seal.test.ts` | Play, same path; update imports |
| `unit/search-overlay.test.ts` | Play, same path; update imports |
| `unit/status.test.ts` | Play, same path; update imports |
| `unit/steps.test.ts` | Play, same path; update imports |
| `unit/tables.test.ts` | Play; same table/constraint/root-export checks; full registry identity remains aggregate proof |
| `unit/usage-binding.test.ts` | Play, same path; update imports |
| `unit/workflow-imports.test.ts` | Play; native paths unchanged, negative compose witness updated |
| `unit/working-tools.test.ts` | Play, same path; update imports |
| `unit/working.test.ts` | Play, same path; update imports |
| `unit/writer.test.ts` | Play, same path; update imports |

## 6. Proof and sequence before implementation commission

Source-level map is complete at path level, not a compiler-tested relocation, not a verified exhaustive external caller graph or proof that every old test is equivalent. Before freezing the candidate, complete the operation-level investigation in E3 §8 and revise this map accordingly; do not treat path allocation as mechanism acceptance. Complete actual Git-aware caller searches for old dispatcher, old request schemas and public import subpaths; compare each old admission assertion with current funded/fixture witness; inventory schema registry/build/dependency consumers against integrated DOMAIN-CRAFT-01 and preserve the separate unused WIP. Resolve material alternative/necessity and inspection-boundary questions and self-defend the resulting single candidate for independent architecture defense. Do not ask Sonnet to decide package or transaction architecture. No full repo redesign.

Implementation sequence after ratification and commission: (1) preserve exact baseline and tests, remove obsolete production dispatch only under the verified legacy plan; (2) move common command/funding/receipt logic, content lock and writing/working/retrieval responsibilities within Play; (3) split table declaration files without altering schema; (4) extract Inspection and atomically migrate actual public imports/registry; (5) update docs and focused checks. No independent competing work on the same files. Keep each checkpoint coherent, no partial live activation. Run existing scoped build/typecheck, unit, native PostgreSQL admission/authority/step/effect/working/erasure/publication/receipt/retrieval tests and relevant W6 synthetic-funded durable Workflow bundle/replay, API, Workbench schema/stream and role tests. Prove aggregate migration/table identity and unchanged SQL/grants, no new runtime packages, no cycles and no browser or Workflow forbidden imports. Preserve current authored release, exact pins, one accepted slot, financial and replay behavior. No funded provider calls or deployment. Existing combined native/browser proof owners remain open; source move does not complete their unrelated qualification. Compare before/after source and navigation, not a target LOC count. Independent focused diff review after implementation; independent architecture defense and owner ratification before it.
