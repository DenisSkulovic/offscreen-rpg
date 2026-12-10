# DOM-D01 E3 | Proposed reconstruction map

**Standing:** planner proposal, not ratified, not construction-ready. Corrected candidate inspected main `654d89274bc6f97a8b9a6aed2b81d9ce12964a0c`; historical measured baseline `34c0418f848a2b5ce5e8d0530210a165d2c9aba8`. DOMAIN-CRAFT-01 has integrated type ownership; current source paths remain 117 and test/support paths 73. Use current `@offscreen/db` Db/Tx imports, not the historical Document Collections aliases. [E3](E3-STORY-PLAY-RECONSTRUCTION.md) · [Measured source evidence](STORY-PLAY-SOURCE-MAP.md). All 117 current production source paths and 73 test/support paths allocated below. This is the destination candidate corrected for [pass 01](reviews/design-review-01.md) H01/H02; focused confirmation pending; it is not permission to move every existing mechanism unchanged. Complete Play source/test symbol census and candidate retirement measurements are recorded in §3. Owner-reported external exact-symbol census is empty; known host imports and registry/rule anchors are reconciled below. Native test refit, final import resolution and compiled/registry proof remain outstanding. No commission or qualification waiver.

## 1. What we are trying to fix

Story Play is not a generic game engine. It owns the state and rules of playing a story and the work needed to produce the next published result. The current 665 KiB is partly real product work: funded actions, writer tools, private editing, published history, recovery, authorization and evidence. The avoidable cost is that common operations live under one particular action, similarly named files do different things, substantial factories masquerade as indexes, and the earlier non-funded admission body is still shipped for old tests. The examined Inspection extraction would move only about 7% of the current bytes (before new exports and table movement), not eliminate complexity; it is not selected.

The working allocation retains one Play package, with writing, private workspace, publication and internal Inspection. Its distinct permissions, audit and metadata projections use existing narrow launch/preview connections and the dedicated `/inspection` entrypoint. No new package earns its boundary at this scope; owner approval and defense pending. Existing Stories, Storyteller, Collections, Agents, Models, Usage and Text Versioning remain the owners of their real capabilities. No separate generation, workspace, core, contract or engine package. Keep the actual product, SQL and recovery behavior. Use simple names, and keep precise financial/locking terminology where it carries a guarantee. A new file needs a recognizable job; not a new interface for every helper. No general simplification of product scope.

## 2. Destination a developer can navigate

```
packages/domain/story-play/src/
  commands/          request, quote, accept/replay, eligibility, status
  writing/           writer composition, context, policy, attempts and tools
    attempts/        bind, close, executor checks, execution state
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
  inspection/        developer config, grant, audit, queries, workbench, events
    live/            developer stream and preview publisher
  execution/         native Temporal start and recovery
    recovery/       schedule, bounded scan, history erasure
  workflows/         native deterministic Temporal workflows
  activities/        native Activity bindings; worker context and heartbeat
  db/tables/         cohesive declarations
  schemas/           browser-safe schemas
  deployment.ts
  index.ts

```

Root `src/workflows/` and `src/activities/` are the fixed native paths in [architecture boundaries](../../../../../../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape). Keep them and the native registered names. Do not introduce nested framework conventions and adjust enforcement just to make a diagram symmetrical. Ordinary domain functions (including the paid `generateStep` operation) do not depend on Temporal; Activities adapt to the actual executor, and call domain functions. `execution/` has a real native integration purpose: start the job and recover it. The proposed root `writing/` is the story-specific work, not a second runtime abstraction.

A human should be able to trace a decision: `commands/decision.ts` → `commands/run-command.ts` → `execution/start.ts` → `workflows/attempt.workflow.ts` → `activities/create-activities.ts` → `writing/compose-mission.ts`, `writing/steps/generate-step.ts`, `workspace/edit-files.ts` → `publication/submit-proposal.ts`, `publication/publish-attempt.ts`, `publication/commit.ts` → `reads/story-view.ts`. Prepared launches still publish directly; retries retain their accepted action. README examples must reflect actual calls rather than imply that all of these are new public APIs.

### Complete physical source allocation

All paths relative to `packages/domain/story-play/src/`. Multiple destinations are deliberate responsibility splits, not duplicated code. Braced names denote the listed actual files. Preserve names of externally observable functions, registered Workflows/Activities, tools, persisted identifiers, routes and DTOs unless an explicitly listed TypeScript import changes. These are source destinations, not line-count quotas.

| Current | Proposed destination |
| --- | --- |
| `activities/generate-step.ts` | writing/steps/generate-step.ts |
| `activities/index.ts` | activities/create-activities.ts (including its small private writer cache) + activities/runtime.ts + writing/attempts/execution-state.ts + activities/index.ts (exports) |
| `activities/types.ts` | activities/types.ts |
| `admission/admit.ts` | commands/eligibility.ts + commands/records.ts + commands/receipts.ts + commands/transaction.ts + commands/launch.ts; old dispatcher retired after test migration (see §3) |
| `admission/command.ts` | commands/receipts.ts + commands/records.ts + content/locks.ts; retire old request schemas after current-witness/fixture migration |
| `admission/decision.ts` | commands/decision.ts + commands/run-command.ts |
| `admission/head.ts` | commands/eligibility.ts; retire old request schemas after current-witness/fixture migration |
| `admission/index.ts` | commands/index.ts + execution/index.ts; diagnostic exports move to inspection/index.ts |
| `admission/intent.ts` | commands/intent.ts |
| `admission/launch.ts` | commands/launch.ts + commands/consent.ts + commands/transaction.ts + commands/funding.ts + commands/refusals.ts + writing/composition-digest.ts |
| `admission/opening-start.ts` | commands/start-opening.ts |
| `admission/opening.ts` | commands/continue-opening.ts |
| `admission/quote.ts` | commands/quotes.ts + commands/consent.ts (shared quote terms) |
| `admission/refusals.ts` | commands/refusals.ts |
| `admission/retry.ts` | commands/retry.ts |
| `admission/status.ts` | commands/status.ts |
| `archive/read.ts` | reads/archive.ts (current exact document/history operations; retire old readArchive/readArchiveEntry exports after equivalent current-read witnesses; external named-symbol check reported empty) |
| `at-hand/convert.ts` | publication/writer-references.ts |
| `attempts/attempts.ts` | writing/attempts/records.ts; retire old unfunded insertAttempt; use explicit test fixture state when funding is not the subject |
| `attempts/bind.ts` | writing/attempts/bind.ts ; refuse marked bind under locked row; existing abandon/close owns custody |
| `attempts/close.ts` | writing/attempts/close.ts |
| `attempts/fence.ts` | writing/attempts/fence.ts ; require null erasure marker for fresh forward work, keep existing lock order |
| `attempts/publish.ts` | publication/publish-attempt.ts (funded entry, clearance, readback) |
| `attempts/tools.ts` | writing/tool-effects/not-invoked.ts |
| `content/content.ts` | content/read.ts + content/write.ts + content/erase.ts + content/errors.ts |
| `content/policy.ts` | content/policy.ts |
| `db/tables.ts` | db/tables/{gameplay,workspace,execution-records,content,inspection,columns,index}.ts |
| `deployment.ts` | deployment.ts |
| `drafts/active.ts` | workspace/drafts/active.ts |
| `drafts/capacity.ts` | workspace/drafts/capacity.ts |
| `drafts/provider.ts` | workspace/drafts/filesystem.ts |
| `drafts/settle.ts` | workspace/drafts/settle.ts |
| `effects/effects.ts` | writing/tool-effects/records.ts |
| `effects/read-fence.ts` | writing/attempts/read-fence.ts ; marker-aware short writer read fence |
| `effects/settle-read.ts` | writing/tool-effects/settle-read.ts |
| `execution/composition-digest.ts` | writing/composition-digest.ts |
| `execution/quote-token.ts` | commands/quote-token.ts |
| `execution/start.ts` | execution/start.ts |
| `execution/synthetic-funding.ts` | execution/synthetic-funding.ts |
| `execution/usage-binding.ts` | writing/usage.ts |
| `execution/writer-policy.ts` | writing/route-policy.ts |
| `index.ts` | index.ts |
| `inspection/audit.ts` | inspection/audit.ts |
| `inspection/config.ts` | inspection/config.ts |
| `inspection/designation.ts` | inspection/designation.ts |
| `inspection/events.ts` | inspection/events.ts |
| `inspection/index.ts` | inspection/index.ts |
| `inspection/manifest.ts` | inspection/workbench.ts + inspection/audit.ts + inspection/attempt-queries.ts + inspection/event-cursor.ts |
| `inspection/providers.ts` | inspection/launch.ts |
| `prepared/verify.ts` | publication/verify-prepared.ts |
| `progress/dev-stream.ts` | inspection/live/stream.ts |
| `progress/hints.ts` | progress/hints.ts |
| `progress/index.ts` | progress/index.ts + inspection/index.ts |
| `progress/player-phase.ts` | progress/player-phase.ts |
| `progress/player-stream.ts` | progress/player-stream.ts |
| `progress/preview-publisher.ts` | inspection/live/preview.ts + writing/preview.ts (existing port types only) |
| `publication/commit.ts` | publication/commit.ts |
| `publication/generated.ts` | publication/publish-attempt.ts (fold internal generated guard/delegation; retire forwarding file after caller/test reconciliation) |
| `publication/prepare.ts` | publication/prepare.ts |
| `publication/prepared-opening.ts` | publication/prepared-opening.ts |
| `reads/home.ts` | reads/home.ts |
| `reads/index.ts` | reads/index.ts |
| `reads/publications.ts` | reads/publications.ts |
| `reads/story-list.ts` | reads/story-list.ts |
| `reads/story-view.ts` | reads/story-view.ts |
| `reconcile/executions.ts` | execution/recovery/erasure.ts ; marker lifecycle, no clear while running; verify actual closure, serialized marker-only update |
| `reconcile/reconcile.ts` | execution/recovery/reconcile.ts + execution/recovery/queries.ts |
| `reconcile/schedule.ts` | execution/recovery/schedule.ts |
| `schemas/archive.ts` | schemas/archive.ts |
| `schemas/catalogue.ts` | schemas/catalogue.ts |
| `schemas/commands.ts` | schemas/commands.ts |
| `schemas/dev-stream.ts` | schemas/dev-stream.ts |
| `schemas/index.ts` | schemas/index.ts |
| `schemas/inspection.ts` | schemas/inspection.ts |
| `schemas/progress.ts` | schemas/progress.ts |
| `schemas/publications.ts` | schemas/publications.ts |
| `schemas/receipts.ts` | schemas/receipts.ts |
| `schemas/selection.ts` | schemas/selection.ts |
| `schemas/status.ts` | schemas/status.ts |
| `schemas/stories.ts` | schemas/stories.ts |
| `steps/authorize.ts` | writing/steps/authorize.ts ; marked reserved try uses existing content-erased release, no new T2 |
| `steps/binding.ts` | writing/steps/binding.ts |
| `steps/capture.ts` | writing/steps/capture.ts ; trusted input identity and locked forward fence before capturing new input bodies |
| `steps/recover.ts` | writing/steps/recover.ts ; no restored result body while marked; preserve reserved/unknown/financial readback |
| `steps/release.ts` | writing/steps/release.ts |
| `steps/reserve.ts` | writing/steps/reserve.ts ; T1 uses forward fence; identity-only locked attempt includes marker, no blanket recovery denial |
| `steps/settle.ts` | writing/steps/settle.ts ; marker-aware result storage and B promotion; financial settlement unchanged |
| `worker.ts` | activities/index.ts + execution/index.ts; retire old file and subpath |
| `workflows/attempt.workflow.ts` | workflows/attempt.workflow.ts |
| `workflows/index.ts` | workflows/index.ts |
| `workflows/reconcile.workflow.ts` | workflows/reconcile.workflow.ts |
| `working/capture.ts` | workspace/capture.ts |
| `working/changes.ts` | workspace/changes.ts |
| `working/discard.ts` | workspace/discard.ts; call the same private edit transaction as native provider mutations |
| `working/filesystem.ts` | workspace/filesystem.ts + workspace/read-files.ts + workspace/edit-files.ts + workspace/file-errors.ts; one shared working-edit transaction used also by discard |
| `working/grep.ts` | writing/retrieval/grep.ts; marker-aware snapshotChecks, reuse statementCanceller for preflight; share only identical snapshot/deadline helpers, retire one-area `overlayGrep` wrapper after equivalent current-path witness refit; tests use existing primitive or real mounted path |
| `working/move.ts` | workspace/move.ts |
| `working/quotas.ts` | workspace/quotas.ts |
| `working/read-observations.ts` | writing/tools/read-observations.ts; retain exact identity/revision check and native tracker seam; proposed acknowledged snapshot round trip in existing tool Activity contracts (§5), prove cold/replay/erasure |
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
| `writer/seal.ts` | publication/submit-proposal.ts (existing seal, proposed read-only exact-edition preparation and locked identity recheck in E3 §5; H02 bounded cancellation/deadline checkpoints and exact replay/unknown classification; H01 forward fence; ratification and native proof pending) |
| `writer/search-overlay.ts` | writing/retrieval/search.ts |
| `writer/submit-tool.ts` | writing/tools/submit.ts ; propagate Activity signal and trusted attempt deadline; no cached timer |


### Mixed-file decisions (readable phases, not forwarding layers)

| Source | Decided allocation and guarantees |
| --- | --- |
| `admission/launch.ts` (739 lines) | `commands/launch.ts`: `launchInputSchema`, `LaunchDeps`, `LaunchResult`, launch-specific `settled`, `lockAndReplay`, `createSelected`, `captureNewStory`, `generatedLaunch`, `preparedLaunch`, `launchStory`. Move `Refused`, `Unknown`, `AdmissionRefused`, `refused`, `refuse` into `commands/refusals.ts` alongside existing code type; one refusal constructor. `commands/transaction.ts` owns `thrownRefusal`, `runFundedAdmission`, `runPreparedLaunchTransaction` (from `runUnfundedAdmission`), `requireReadCommitted` and its exception. `commands/funding.ts` owns `attemptDeadline`, `fundingRefusalCode`, `openAttemptOperation`; prepared launch retains ordinary transaction, no finance lock. `consentSchema`, `QuotedConsent`, `readUnverifiedQuoteTerms` (from `quotedTerms`), `readConsent`, `currentTerms`, `requireLiveQuote` and the free-launch terms move to `commands/consent.ts`; replace duplicate `quote.ts:priced` construction with the same terms source. Retain exact quote and digest format; use typed insertion input in records as specified in E3 §7. `admissionCompositionDigest` goes with existing `compositionDigest` in `writing/composition-digest.ts`. |
| `admission/decision.ts` (306 lines) | Decision schema/type and `admitDecision` stay in `commands/decision.ts`; `CommandDeps`, `CommandResult`, `commandFields`, `CommandContext`, `CommandPlan`, `StoryCommand`, `acceptStoryCommand` (from `runStoryCommand`), its hint helper move to `commands/run-command.ts`; import the existing shared `refuse` rather than duplicate it. `createFundedAdmission` (from `admitGenerated`) stays with `acceptStoryCommand` in `commands/run-command.ts` (also called by automatic opening); it calls the row persistence functions in `commands/records.ts` and uses the existing caller finance lock. The two-stage plan has a concrete retry phase-discovery consumer. Do not split the transaction or make a generic command framework. |
| `admission/admit.ts`, `command.ts`, `head.ts` | `commands/eligibility.ts`: current head/hold/slot queries and checks, `openingStartEligibility`, `decisionEligibility`, `isRetryablePredecessor`, `currentPlayer`, `lockStoryAndCheckReadAccess` (from `currentReader`, including actual root lock). `commands/receipts.ts`: exact command-key lock, find/insert/replay and intent comparison, `replayCommand` and `replayExisting`, existing receipt types. `commands/records.ts`: purpose-discriminated new-admission input and direct row construction replacing `admissionShape`, `persistAdmission`, `insertFundedAttempt`; preserve actual observed-head/ordinal checks before opening Usage, all DB constraints, exact persisted values. `commands/launch.ts`: `createLaunchStory`; narrow surviving launch/replay result to four actual non-new outcomes (E3 §7) after obsolete dispatcher callers are retired, preserving exact refusal and replay mapping. `commands/transaction.ts`: `IsolationLevelRefused`, `requireReadCommitted`. `content/locks.ts`: `CONTENT_SCOPE_LOCK_CLASS`, shared lock and exclusive scope expression; preserve exact advisory key bytes and lock order. Old arbitrary schemas/dispatcher-only symbols are test migration material; no new public bypass. |
| `activities/index.ts` (419 lines) | Native `activities/runtime.ts` owns `ActivityRuntime`, `currentRuntime`, sanitized SDK failures, heartbeat interval/`alive` (take the existing runtime callback). `writing/attempts/execution-state.ts` owns `facts`/`owned` SQL and Usage actor lookup, receiving the Run identity derived by the Activity, never caller input; prefer `loadAttemptForRun` and `requireOwnedAttempt` over `facts` and `owned`. `activities/create-activities.ts` retains the small private bounded writer promise map (`getOrCreateWriter`), exact executor/attempt key, existing composition, rejection eviction and cap 64; no separate cache module or service. Cold composition must not rely on process-local read evidence; restore the acknowledged tracker snapshot before each tool invocation, return its post-call snapshot, retain existing Run/attempt identity and fences (E3 §5). Fresh tool/model/composition early marker gate only, never on control recovery; trusted attempt deadline from owned row and per-seal-Activity local cutoff signal from runtime; no cached deadline timer. Cache performance-only; validate working-only snapshot bounds and native replay/history/erasure proof as specified in E3 §5. No generic cache or sticky Worker assumption. `create-activities.ts` retains dependency overrides, mapping each existing 12 Activity names, control/financial calls and post-commit hints, `committed`, digest handling and error mapping. Index only re-exports. `generate-step.ts` belongs with domain steps (not a Temporal adapter); narrow the existing Models step signature without changing recorded policy or paid-send behavior (E3 §7; owner ratification and exact caller proof required). Trusted Usage calls stay within Play; preserve exact T1/T2/B and one-send behavior. No new Activity, retry or worker abstraction. |
| `writer/compose.ts` | `compose.ts` retains `composeWriter`, `WriterParts`, actual Workspace/tool/agent composition, `WriterMission` and `SealOperation`; `compose-mission.ts` owns `composeWriterMission`, `WriterAttemptIdentity`, `WriterDeps` and actual attempt/context queries, mounted providers, draft and read/write authority. Put `WriterContext`/`AtHandEntry` in `context.ts` beside `loadWriterContext`; type-only imports as needed. Do not build a new context protocol, alter tools, prompts or manifests. |
| `working/filesystem.ts` (799 lines) | `filesystem.ts` implements the native interface, calls ordinary read/edit operations; `read-files.ts` owns existing read transaction, deadline, base/working body lookup, directory and observed read handling plus readFile/exists/stat/readdir; `edit-files.ts` owns the shared `applyWorkingEdit` transaction extracted from provider `mutate` and `discardChange`, with existing lock/revision/receipt/effect order; provider edits own quota, path collision, `placeLive`, writeFile/deleteFile/moveFile and specific refusal mapping, while discard keeps its target selection/path restoration and refusal behavior. Do not duplicate the transaction or make it a generic framework. `file-errors.ts` holds the existing errors and error classification. Keep the same `WorkingFilesystemOptions`, invocation and callbacks; read helpers needed by edits can be ordinary imports, not a new repository or executor object. Do not move or repeat SQL across owner boundaries. Preserve the capture-before-write phase and the complete atomic write/record/receipt sequence, including current ESM error-class handling. |
| `content/content.ts` (558 lines) | `write.ts`: prepareContent, lockRows/liveDependents, putContent/referenceContent and reencoding helpers; `read.ts`: chainRows, readContentTexts/readUnerasedTexts; `erase.ts`: eraseContent and EraseResult, importing same private shared row/encoding operations as needed; `errors.ts`: ContentErasedError and contentFailureClass. `locks.ts` owns the same scope lock. Keep shared helpers in the file that owns them, not an additional generic storage layer. No merged collection/story content store. |
| `reconcile/reconcile.ts` | Move five existing query constructors (pending starts, due openings, held attempts, unclosed attempts, erasure pending) together to `execution/recovery/queries.ts`; actual recovery pass and report stay together. The native execution erasure helper retains exact describe/cancel/delete and marker-clear rules. Preserve recovery ordering and safety; proposed E3 deferral of independent indexed recovery selection optimization, explicit capacity/activation gate under E3 §7. No new scheduler or queue. |
| `admission/status.ts`, `publication/prepare.ts`, `working/grep.ts`, `writer/search-overlay.ts`, `archive/read.ts` | Retain cohesive bodies initially (with mapped names), after archive legacy caller reconciliation. Publication preparation keeps the exact selected digest and ID mapping; submit reuses exact selected edition preparation, shared Collections final-path validation and locked selection recheck before sealing if approved (E3 §5). No preflight as clearance. Preserve the existing final transactional predicates. No separate publication package. They are large, but each has a real job. Avoid mandatory function-count/file-size splitting. Use existing readable phases and remove stale chronology comments as appropriate; status retains both current launch and operation absence proof, retry checks and quote scope. Retrieval keeps aggregate deadline, bounded snapshot, cancellation settlement, masks and effect/disclosure handling. A further split is not required merely by line count. |

### Tables (no SQL change)

`gameplay.ts`: storyPlayAdmission, storyPlayAttempt, storyPlayCommand, storyPublication, storyPublicationDocument, storyPublicationAtHand. Keep the mutual admission/publication FK declarations in this one module. `workspace.ts`: workingSet, workingFile, workingReceipt, storyPlayWorkingRevision, storyRetainedDraft. `execution-records.ts`: storyPlayToolEffect, storyPlayStep. `content.ts`: storyPlayContent. `columns.ts`: existing local `ts`, `hex64`, `inList`, `cText`, `bytea` definition(s) used by multiple table modules. Move existing enum/constraint constants with their table owners; explicitly re-export existing table symbols and constants from `db/tables/index.ts`. Direct module imports, not an internal barrel loop; gameplay is referenced by workspace/execution, content by workspace/execution. `inspection.ts`: storyDiagnosticDesignation and storyDiagnosticAccess; designation FK points to Stories. Preserve exactly the current lack of FK on workingFile.currentRevisionSeq and audit's lack of a story FK. Reuse existing local column helpers, no new generic DB module. Registry identity and migration diff must prove all 16 declarations once and zero schema change. DOMAIN-CRAFT-01 type convergence is integrated; use current `@offscreen/db` Db/Tx types, preserve unrelated local WIP.

## 3. Older admission path: retirement plan, not an unsafe deletion

Observed `admission/admit.ts` 657 lines: lines 69–435 contain the obsolete error mapper, dispatcher and four earlier implementations (plus their shared old play procedure), 367 physical lines. The later shared operations, including `replayExisting`, are not legacy. Lines 49–64 and 443–657 contain important shared current operations. `launch`, `decision`, `opening-start`, `opening`, `retry`, `status`, and `reads/story-view` directly import shared functions; the earlier dispatch is not a public package export. `attempts/attempts.ts:insertAttempt` creates a running unfunded fixture attempt, whereas the funded composer uses `insertFundedAttempt`; keep `lockLatestAttempt`. The prepared authored flow deliberately uses a normal transaction and no generated attempt or money; **not legacy**. At `56bdec63`, direct word-boundary scans of all 117 Play source blobs and all 73 Play test/support blobs returned without file-read errors. The obsolete dispatcher/request schemas/unfunded insert are confined to their declarations and the old command body inside production Play; observed real callers are tests. The old archive functions have no internal production callers except root re-exports. The one-area grep wrapper has no internal production caller. Owner reports no matches from the exact external symbol census below at `56bdec63`; current Play source/test trees are unchanged. Final emitted import graph and legacy test refit still require proof. See source map §4 for census method and the exact local command below. Preserve the four current production launch/replay outcomes; remove obsolete `AdmitResult` variants and generic shape validator only after actual legacy callers and their meaningful witnesses are refit.

The reason the older path remains is test setup: `test/fixtures/rows.ts` calls it through `admit`, `admitted`, `launchStory`, `openWorking`. `provision()` builds a runtime-role database, whereas `test/integration/launch-admission.harness.ts:createHarness()` provisions the real Usage composition role, seeded allowance, signed quotes and actual `launchStory`. Many old tests intentionally create no Usage operation or manually bind an executor so that they can exercise a file, table constraint, seal or publication independently. Changing those fixtures blindly to funded rows changes the subject of their tests.

**Working retirement proposal:** replace the tests' dependence on the old dispatcher, then delete it from production. Prefer direct refit, not a mechanical transplant of the old command algorithm into test fixtures. For a test of gameplay admission, use the actual funded `launchStory`/`admitDecision`/`admitOpeningStart`/`admitRetry` with `launch-admission.harness.ts` and synthetic funding; preserve authored no-model/no-Usage launch. For a test of another invariant, create the story through real Stories creation and explicitly seed only the required admission/attempt/receipt/revision rows using existing migrator fixture mechanisms (`fixtures/rows.ts`, `fixtures/publication.ts`). Existing helper signatures and return values may be adjusted to describe seeded state honestly; do not emulate gameplay eligibility, consent, receipt replay, finance or slot choice in fixtures. Preserve runtime-role execution of the operation under test, exact identity and concurrency barriers. Keep the old dispatcher only during a coherent, explicitly bounded test migration if necessary; never ship a second production path, never permanently preserve the obsolete algorithm in tests. If an assertion cannot be mapped to an existing current operation or a meaningful fixture-level constraint, stop that deletion and return the exact witness for planner disposition. No production privilege changes, unfunded generation path or skipped tests.

**Witness dispositions from actual bodies (2026-12-08):**

- `admission.integration.ts:200–234`: two connections, one holds the first transaction after admission; second remains pending until commit; both identify the same receipt. Preserve actual funded command-key/commit boundary, not a timing-only approximation. The existing concurrent launch test alone is not equivalent.
- `admission.integration.ts:307–335`: current membership revocation must conceal both identical and different-intent replays, and a stranger's retry. Preserve this distinction in actual funded command tests; post-quote revocation alone is not replay-before-intent proof.
- `admission.integration.ts:336–356`: test `requireReadCommitted` with a real non-READ-COMMITTED Tx and no changes; keep the positive READ COMMITTED path and assert current launch/command composers invoke it. `:357–418`: historical admission remains after membership removal; race real funded retry with remove/capability mutation using the same authorized predecessor payer, prove only admitted/refused outcomes, no deadlock and correct attempt/Usage counts. Do not use a raw unclosed Usage predecessor as a cleared retry fixture.
- `admission.integration.ts:61–199,235–306,419+`: preserve current funded launch/replay/intent/settings/cleared-retry behavior, authored no-attempt branch, real DB one-live/check constraints and exact executor fence. `unit/admission.test.ts:130,239,281`: malformed old `terms`/`texts` envelope is no longer a product contract; preserve the corresponding malformed supported requests before writes in current composer tests, plus existing shape/head/fence unit witnesses.
- `publication.integration.ts:657–799`, `writer-joint.integration.ts:719–752`, `prepared.integration.ts:documentsOf`: `readArchive` and `readArchiveEntry` are older convenience reads, whereas current `reads/publications.ts` explicitly lists passages only and `readArchiveDocuments`/`readArchiveDocument`/`readDocumentHistory` serve exact document/history views. Preserve foundation metadata, provenance, sequence, selected document identity, released draft custody and historical version assertions through actual persisted publication rows and current read functions. Do not add a foundation passage endpoint or emulate the retired API in tests. Use the actual authorized archive/document reads to prove reader-without-play, nonmember/removed member denial, revocation serialization and no working/private content. For prepared release assertions, query exact committed publication metadata and enumerate/read its exact edition through current functions. Preserve valid no-attempt/no-Usage semantics and rollback. Any real external consumer blocks this deletion until explicitly reconciled.
- `fixtures/rows.ts:runGrep`, `corrections.integration.ts:128`, `unit/working-tools.test.ts:235,279`: replace test-only `overlayGrep` with the current `grepSnapshot` + `workingGrepMount` on the same one-area fixture and `prefix: ''`; keep actual mounted `grepAcrossMounts` tests for product behavior. Preserve aggregate deadline, bounded/cancelled result, exact effect/digest and refusal assertions.
- `publication/generated.ts`: one current production caller (`attempts/publish.ts`) and test callers (`fixtures/publish.ts`, `fixtures/scripted-writer.ts`, `command-admission.integration.ts`, `publication.integration.ts`). Fold the existing attempt-ID guard and delegation into `publication/publish-attempt.ts` as a small module-private operation with existing focused internal test access if needed. Keep production entry finance-first; no public unchecked generated write. Preserve foreign prepared story/admission/attempt, concurrency and rollback witnesses; lower-level publication tests may use the existing owner `commitPublication` when the folded guard is not the subject.
- `writer-joint.integration.ts:865+` export safety currently expects six subpaths and a root value list without deployment schema; actual manifest has nine and root includes deployment schema. This is source-confirmed stale proof, not a rerun result. Replace its stale enumerations with the agreed explicit final exports and retain deep-import, host-only composer and Collections managed-write negative checks. `unit/tables.test.ts:351+` has the newer root list; reconcile the two with one current expected contract, no compatibility barrel.

**Measured gross retirement, not a net estimate:** 474 lines / 15,351 bytes for old command regions (`admit.ts:69–435`, `command.ts:214–260`, `head.ts:6–45`, `attempts.ts:6–25`); 198 lines / 6,187 bytes for old archive regions (`archive/read.ts:35–44,71–108,135–284`); 16 lines / 404 bytes for `working/grep.ts:590–605`. Total 688 lines / 21,942 bytes (3.4% of 20,383 physical lines; 3.2% of 681,117 bytes). The 25-line generated wrapper is a file consolidation, not 25 net deleted lines; its guard remains. Additional consolidation and import cleanup are not counted. Gross candidate remainder 19,695 lines before replacement, refactoring and correctness work. Do not claim a net reduction before actual diff; tests and fixture code are separate footprint. This is the scale of evidenced subtraction, not a reason to retain or invent features.

| Old witness (actual paths) | Destination of proof |
| --- | --- |
| `admission.integration.ts`: launch shape/replay, identical concurrent launch, waiting on command lock, different intent/settings, membership revocation, retry eligibility and concurrency | Existing funded launch/command harnesses; preserve distinct missing cases with real quote and funded API, not old dispatcher. Newer launch tests already cover identical concurrent launches, duplicate intent/policy/consent, prepared launch, commit unknown; command tests cover slot race, retry financial clearance, post-quote revocation. Test equivalence is not inferred solely from names. Preserve old second connection barrier, member removal serialization and rejected settings specifically. |
| Old malformed input tests in `unit/admission.test.ts` | Test actual launch/decision/opening/retry input schemas and rejection before writes (`launch.test.ts`, `commands.test.ts`, `command-schemas.test.ts`). Old arbitrary `texts`/`terms` envelope is not a public contract; keep only assertions on supported input and intent-content rules. Replace generic `admissionShape` assertions with actual typed insertion/eligibility and DB-constraint witnesses; keep head checks and fence tests. Preserve every meaningful supported negative case, not obsolete arbitrary-envelope outcomes. |
| `admission.integration.ts` isolation, schema/FK, one-live-attempt, historical membership and fence tests | Retain real PostgreSQL checks; `requireReadCommitted` tested directly in non-READ-COMMITTED transaction and through actual composers where meaningful. Use explicit fixture rows to exercise constraints and executor checks. |
| `content.integration.ts` ~533–556 intent text/replay after erasure; `publication.integration.ts` ~830 decision/publication overlap; `publication-relations.integration.ts` opening/decision command/refusal/slot cases | Actual funded command/launch witness, preserve exact digest, erasure/replay and lock assertions. Existing native command-admission suite contains real decision/publication overlap. Do not claim complete coverage until test bodies are compared and executed. |
| `writer-joint.integration.ts` scenarios (launch, opening, decision, retries and prepared); final command/lifecycle cases ~603–719 | Preserve direct writer/agent, tool, publish and history witnesses with explicit fixture setup for isolated jobs. Move command eligibility/replay/race assertions to the real funded API tests. For end-to-end first playable lifecycle, preserve the current real synthetic-funded native W6 suites, including opening and prepared branches. No real provider. |
| `prepared.integration.ts` ~318 direct old dispatcher, `publication.integration.ts` prepared cases | Seed prepared admission for low-level publication tests, use current prepared `launchStory` for combined launch/publication/rollback/replay behavior. Keep the no-attempt constraint and the no-Usage rule. |
| `working.integration.ts` ~227 and `erasure.integration.ts` ~849 old retry for fixture identity; `fixtures/seal.ts`, `fixtures/publish.ts`, `fixtures/publication.ts`, `fixtures/rows.ts`, `file-reads` and `effect-custody` setup | Use real owner operations or existing explicit state seed for independent constraints, revisions, prior attempt identity and test setup. No use of old dispatcher to prove the production command. Keep actor, exact revision and executor, status, effect evidence and role assertions. |

**External symbol census receipt:** owner reported "no output" on 2026-12-08 after running the supplied exact-revision command. Scope is tracked files under `apps`, `packages`, `scripts`, `tools`, excluding Play; no external matches reported for the listed words. Not an independently executed local command or compiler graph. The current source/test trees are unchanged and known live routes remain covered by §4. Native witness execution and final import closure remain required after construction; no test equivalence is inferred from names.

```bash
git grep -n -w -E 'admitInTransaction|AdmitCommand|LaunchCommand|RetryCommand|OpeningStartCommand|DecisionCommand|readArchive|readArchiveEntry|ArchiveEntry|ArchivePassage|overlayGrep|OverlayGrepOptions|publishGenerated' 56bdec637ef43251c41a5241f9e7afed379bc458 -- apps packages scripts tools ':!packages/domain/story-play/**'
```

The local census is an evidence collection command, not authorization to modify source. Repeat against the final implementation to prove the retired paths are absent from production; no compatibility or fixture-only bypass export.

## 4. Public imports and enforcement

Keep ordinary native modules and explicit `exports`. New Play `/commands` replaces `/admission`; commands index contains existing quote/selection, launch, decision, opening, retry, status and refusal exports (including existing schema/type re-exports needed by hosts). Preserve existing `admitOpeningInTransaction` signature for any actual maintained caller; internal call remains private to Play when inventory permits. Do not broaden public transaction writes. New `/execution` is the existing host runtime configuration and native start/schedule: `startAdmitted`, `StartAdmittedDeps`, `ensureReconcileSchedule`, `writerAdmissionPolicy`, `writerRouteConfigurationSchema` and types, `compositionDigest`, `storyPlayTrustedContext`, `StoryPlayAuthorityDeps`, `readSyntheticFunding`, `FundingPolicyProvider`, `QuoteKeyRing`, `WRITER_EXECUTION` (same definitions, no duplicate policy). `/activities` replaces `/worker` with `createActivities`, `StoryPlayActivityDeps`, `StoryPlayActivities` and the existing structural `PreviewPublisher`/`PreviewTarget` types. Inspection uses the private writing preview types internally. Retain `./workflows`, `./db`, `./reads`, `./schemas`, `./progress`, `./inspection`, root. Root retains `readArchiveDocument`, `readArchiveDocuments`, `readDocumentHistory`, `verifyPreparedRelease`, `publishPreparedOpening`, `offscreenDeploymentSchema` and the existing deployment type. Remove superseded `readArchive`, `readArchiveEntry` and their obsolete types, subject to final build/grep. No broad export. Play `/progress` keeps existing player operations/types, including limits/hints. `playerPhaseOf` and `StoryState` remain private shared code. `/inspection` collects existing server-only diagnostic config, launch hooks, audited reads, developer stream and preview publisher host exports; no unchecked queries or grant writes. Diagnostic DTOs remain at existing `/schemas`. No compatibility path merely for a rename; atomic import migration. This is a package import change, not an HTTP, Workflow or database protocol change.

Actual caller anchors: API `bootstrap/story-runtime.ts`, `config/env.schema.ts`, `modules/story-play/{command-dependencies,story-play.providers,commands.controller,quotes.controller,reads.controller,events.controller}.ts`, Dev Stories module and providers/controllers; Worker `config/env.schema.ts`, `roles/story-play.ts`, `transports/temporal.ts` (check native path and options). Keep Worker registration `import.meta.resolve('@offscreen/story-play/workflows')` and native SDK options. Workbench web `queries.ts`, `live/use-dev-events.ts`, schemas imports; inspect actual app/web feature imports including browser-safe ordinary Play schemas, preserve accepted owner scope behavior. `tools/db-migrations/src/registry/story-play.ts` retains all sixteen tables; the internal table declaration split leaves registry ownership and public symbols unchanged. Preserve schema identity tests, manifest/lockfile/tsconfigs/build graph, actual build/runtime paths and dependency enforcement. Retain current Play-only trusted Usage import rule. Ordinary command/writing/workflow code does not import diagnostic implementation; only existing optional hooks and consumer-owned preview contract. No package or test dependency change. Native workflow path rules remain valid; update emitted import closure test's negative witness from `writer/compose.js` to `writing/compose.js`. Update table and export assertions in place. Inspection DTOs retain the existing safe Play `/schemas` closure; no SQL, Node or server entry import. Do not weaken existing graph checks. Current host import inventory in source map §4 confirms the split. Atomic import migration and actual dependency-graph/build/registry checks are construction obligations; stop on an unexpected live caller or ownership change. No compatibility alias for a retired path.

## 5. All current test and fixture paths

Preserve test bodies and existing suite commands (`test/unit/*.test.js`, `test/integration/*.integration.js`, nested durable commands as currently owned). Don't invent folders that break test discovery. Paths below are relative to Play `test/`. All stay in Play. Keep existing diagnostic unit files and their deployment/installation/no-inspector, absent-preview and injected-preview generation witnesses; update relative imports as needed. Preserve diagnostic table/value-list tests against the same declarations and browser-safe schemas. No package split or new test runner. Keep actual API Dev Stories/HTTP and web workbench tests. Legacy fixtures/tests have the extra disposition in §3; no test-only path is shipped in the production export graph.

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
| `unit/dev-stream.test.ts` | Play, same path; update imports |
| `unit/execution-activities.test.ts` | Play; retain installation and step port witnesses |
| `unit/inspection-authority.test.ts` | Play, same path; update imports |
| `unit/inspection-reads.test.ts` | Play, same path; update imports |
| `unit/intent.test.ts` | Play, same path; update imports |
| `unit/launch.test.ts` | Play, same path; update imports |
| `unit/prepared.test.ts` | Play, same path; update imports |
| `unit/progress-stream.test.ts` | Play, same path; update imports |
| `unit/publication.test.ts` | Play, same path; update imports |
| `unit/quote-token.test.ts` | Play, same path; update imports |
| `unit/quote.test.ts` | Play, same path; update imports |
| `unit/read-observations.test.ts` | Play, same path; update imports |
| `unit/reads-publications.test.ts` | Play, same path; update imports |
| `unit/reads-schemas-closure.test.ts` | Play; retain existing closure test for player and inspection schemas |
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

Source-level map is complete at path level, not a compiler-tested relocation or native test proof. The five operation investigations, internal source/test census and owner-reported exact external legacy-symbol check are complete. The author-converged candidate in E3 §8 selects mechanisms, names, retirement and explicit limits. Independent design defense, scope-bound owner ratification and bounded plan review precede commission. Preserve separate unused WIP and actual caller/registry/build checks; no full repo redesign or additional broad investigation.

Implementation shape after defense, ratification, plan review and commission: commands/legacy, writing/workspace/content/execution, publication/seal, and reads/progress/inspection are parallel candidates with disjoint original file write sets. Assign common test fixtures, DB declaration groups, public barrels/manifest, actual host imports and registry/rule wiring to one integration custodian. Model signature and Collections pure export belong to their consuming lanes; no competing edits to shared files. The exact plan establishes imports and dependencies from the current source, not a whole-lane waterfall. H01 owns bind/fences/input capture/T1/T2/B/result readback/marker lifetime in writing and execution; H02 owns submit/preflight/seal, with the Activity deadline/identity contract and fence shared at a single-owner seam. Run native H01/H02 proof discriminators in E3 §5 first for the affected correction; a failed prerequisite stops that scope. Batch existing scoped build/typecheck, unit, native PostgreSQL admission/authority/step/effect/working/erasure/publication/receipt/retrieval tests and relevant W6 synthetic-funded durable Workflow bundle/replay, API, Workbench schema/stream and role tests. Prove aggregate migration/table identity and unchanged SQL/grants, no new runtime packages or cycles and no browser or Workflow forbidden imports. Preserve authored release, exact pins, one accepted slot, financial and replay behavior. No funded provider calls or deployment. Existing combined native/browser proof owners remain open; source move does not complete their unrelated qualification. Compare before/after actual footprint and navigation, not a fixed LOC target. Independent built-result review and acceptance follow implementation.
