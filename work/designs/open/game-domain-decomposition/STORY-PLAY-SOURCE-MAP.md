# DOM-D01 E3 | Story Play source map

**Source evidence, not an implementation allocation.** Baseline [`34c0418f848a2b5ce5e8d0530210a165d2c9aba8`](https://github.com/DenisSkulovic/offscreen-rpg/tree/34c0418f848a2b5ce5e8d0530210a165d2c9aba8/packages/domain/story-play/src), source consolidation `3876988b4a767c11478beff15d44ed5ff8e8a66a`. [Current E3 candidate](E3-STORY-PLAY-RECONSTRUCTION.md). Source paths and symbols are from the frozen GitHub tree; local uncommitted changes unobserved. Inventory is exhaustive at directory/file level; import graph and cross-package operation signatures are not compiler-verified. The [proposed reconstruction map](E3-FILE-MAP.md) now allocates all 117 source files and 73 test/support paths. The table below remains historical measured evidence at the frozen baseline. The current recursive Git trees (unchanged at `97f3b9f10bbbafa6a539ac74726fc608f849a178`) at `43fc9acbc97768b83d30172e7932422b85bda11a` contain 117 production source blobs (681,117 bytes, source tree `d2737e46dd943ef7bb280c55cccac094f041fd23`) and 73 test/support blobs (test tree `f5b02310256ccffa9cd91d0b417762dac4438c4e`). DOMAIN-CRAFT-01 is integrated; generic Db/Tx types come from `@offscreen/db`, not Document Collections. The proposed map is not ratified or compiler-verified. No construction authority.

## 1. Source inventory

Measured Git blob bytes for all 117 `packages/domain/story-play/src/` files: 681,192 bytes (~665 KiB). 21 directories plus three root files; excludes tests and generated output. Earlier pre-WVW-R02 baseline had 112 files; retrieval correction brought new settled read/write and draft/refusal code. Do not use the older source as a relocation target.

| Current path under `src/` | Files | Bytes | Proposed responsibility / unresolved edge |
| --- | ---: | ---: | --- |
| `activities/` | 3 | 31,745 | Play native `activities/`; paid `generate-step.ts` with writing steps; factory organization and direct SQL/finance ownership clarified internally |
| `admission/` | 13 | 121,072 | Play commands, quote and status. Shared finance and command code to its actual owner; old dispatcher retirement unresolved |
| `archive/` | 1 | 15,403 | Play read/history |
| `at-hand/` | 1 | 7,687 | Play publication/reference rules; writer-facing formatting in internal writing if warranted |
| `attempts/` | 6 | 25,037 | Play writing attempt lifecycle; `tools.ts` effect recording with other tool effects |
| `content/` | 2 | 22,812 | Play content and erasure |
| `db/` | 1 | 35,098 | 14 Play and 2 Inspection table declarations, proposed only |
| Root | 3 | 1,477 | `index.ts`, `deployment.ts`, `worker.ts`: curated Play entrypoints/config; worker registration targets internal writing |
| `drafts/` | 4 | 10,044 | Play `workspace/drafts/`: active drafts, quotas, native read-only provider and atomic settlement |
| `effects/` | 3 | 13,645 | Play writing attempt/tool-effect records and settled reads; no new cross-package API |
| `execution/` | 6 | 23,281 | Temporal start and recovery-related calls inside Play writing; quote-token, composition-digest, synthetic funding, usage-binding and writer admission policy stay Play-owned |
| `inspection/` | 7 | 23,131 | Inspection |
| `prepared/` | 1 | 2,616 | Play prepared opening verification |
| `progress/` | 6 | 27,687 | Player phase, stream and hints in Play; dev stream and preview proposed Inspection |
| `publication/` | 4 | 27,503 | Play authoritative publication |
| `reads/` | 5 | 19,475 | Play player read models |
| `reconcile/` | 3 | 15,053 | Play writing recovery and native scheduling; separate meaningful query/transition phases internally, no new cross-package API |
| `schemas/` | 12 | 28,981 | Preserve browser-safe closure; inspection/dev-stream schemas proposed Inspection; exact consumer imports open |
| `steps/` | 7 | 43,061 | Play writing paid step authority and recorded outcomes |
| `workflows/` | 3 | 7,696 | Play native `workflows/`; preserve deterministic bundle closure and native names |
| `working/` | 14 | 95,883 | Play workspace edits, revisions and receipts; move cross-mount grep and tool bindings to writing (E3-02 source-level recommendation) |
| `writer/` | 12 | 82,805 | Play writing composition/context/tools/run; proposal validation and stored submission with publication, shared limits remain canonical; exact file map open |
| **Total** | **117** | **681,192** | No final allocation yet |

The earlier four-way allocation was only byte grouping (87 retained, 9 writing, 10 generation, 11 inspection). With writing/generation combined that would be 87/19/11 files, approximately 518/103/45 KiB. After the writing-boundary comparison in E3 §4, the planner now favors keeping the writing job internal to Play. An inspection-only mechanical allocation of the previously identified eleven files (46,206 bytes) would leave about 106 files and 635 kB (620 KiB) in Play before decomposition, shared preview types, new entrypoints or deletion. This is a rough grouping, not a compiled allocation or target size. It highlights why removal of obsolete code and useful internal layout remain necessary; the workspace analysis does not support a separate package.

### Why the package is large (whole-tree regrouping)

Recounted at published `0104ae01d03417c0e64e80fc4a0c683383284714`; only nine documentation/policy files differ from frozen `34c0418f8`. These groups exhaust the directory inventory above. They show where complexity is concentrated, not what percentage is unnecessary or must be deleted.

| Dominant responsibility | Existing directories | Bytes | Share |
| --- | --- | ---: | ---: |
| Writer, workspace and drafts | writer, working, drafts | 188,732 | 27.7% |
| Player commands and execution setup | admission, execution | 144,353 | 21.2% |
| Running attempts, model calls and recovery | attempts, steps, effects, activities, workflows, reconcile | 136,237 | 20.0% |
| Database, content and schemas | db, content, schemas, root files | 88,368 | 13.0% |
| Player reads, progress and inspection | reads, archive, progress, inspection | 85,696 | 12.6% |
| Publication and prepared content | publication, prepared, at-hand | 37,806 | 5.6% |
| **Total** | all 117 source files | **681,192** | **100%** |

The first three groups account for ~69% of source. The main readability problem is not just one large package: actual product and durability work coexist with mixed files (`launch.ts`, `decision.ts`, `working/filesystem.ts`, `activities/index.ts`), retrieval operations are split between misleading folder names, and an earlier admission dispatcher may duplicate the now-current path. None of the byte totals establish how much can be removed. Separate necessary work from accidental organization and proven legacy, and measure final actual diff and navigation after reconstruction.

## 2. Table ownership

All sixteen declarations are currently in [`db/tables.ts`](../../../../packages/domain/story-play/src/db/tables.ts) (962 physical lines). Proposed allocation:

| Declaration | SQL table | Owner | Why |
| --- | --- | --- | --- |
| `storyPlayAdmission` | `story_play_admission` | Play | Accepted progression slot, purpose and captured configuration |
| `storyPlayCommand` | `story_play_command` | Play | Command identity and replay receipt |
| `storyPlayAttempt` | `story_play_attempt` | Play | Execution identity, status, seal, recovery and Usage link |
| `storyPublication` | `story_publication` | Play | Canonical history and authoritative head |
| `storyPublicationDocument` | `story_publication_document` | Play | Exact published document versions, passage protection |
| `storyPublicationAtHand` | `story_publication_at_hand` | Play | Exact historical writer references |
| `workingSet` | `working_set` | Play | One attempt's editable environment, pinned collection base |
| `workingFile` | `working_file` | Play | Current file state/revision |
| `workingReceipt` | `working_receipt` | Play | Replay/receipt of file mutation |
| `storyPlayWorkingRevision` | `story_play_working_revision` | Play | Historical revisions and content references |
| `storyRetainedDraft` | `story_retained_draft` | Play | Draft lifetime across publications |
| `storyPlayStep` | `story_play_step` | Play | Paid model step state, result and Usage association |
| `storyPlayToolEffect` | `story_play_tool_effect` | Play | Recorded tool action/result and receipt |
| `storyPlayContent` | `story_play_content` | Play | Shared story-scoped text/erasure; not a new generic store |
| `storyDiagnosticDesignation` | `story_diagnostic_designation` | Inspection | Developer-specific grant |
| `storyDiagnosticAccess` | `story_diagnostic_access` | Inspection | Diagnostic access audit |

Admission's base FK refers to publication's story/sequence/kind; publication refers to admission's slot and attempt identity. Keep both in the same declaration neighborhood. Workspace and recorded steps/effects reference attempt/content; content erasure coordinates with all of them. The diagnostic designation FK refers to Stories, not the Play attempt; the diagnostic access table's IDs are audit data. Preserve current constraints exactly. `tools/db-migrations/src/registry/story-play.ts` currently exports all 16 from `@offscreen/story-play/db`; registry identity proof is `tools/db-migrations/test/schema-registry-identity.test.ts`. Final mapping must update the registry and proof for both real owners without changing aggregate schema or duplicating declarations. No SQL migration selected.

## 3. Concrete pressure points and proposed resolutions

All paths below are under `packages/domain/story-play/src/` unless specified. Read actual function bodies at the frozen SHA, not only this table.

| Current source | Observed responsibility/coupling | Next design question |
| --- | --- | --- |
| `admission/launch.ts` (`runFundedAdmission`, `quotedTerms`, `readConsent`, `currentTerms`, `requireLiveQuote`, `openAttemptOperation`, `admissionCompositionDigest`, `launchStory`) | Shared funding/consent/composition used by decision, retry, opening and binding | Separate transaction result handling, consent and funding into descriptive Play modules; preserve exact transaction |
| `admission/decision.ts` (`runStoryCommand`, `admitGenerated`, `admitDecision`, `CommandContext`, `CommandPlan`, `StoryCommand`) | Generic command execution lives inside one action | Keep one real common command runner with generated admission; separate decision-specific logic |
| `admission/command.ts` (`lockCommandKey`, `lockContentScopeShared`, `CONTENT_SCOPE_LOCK_CLASS`, receipts) | Content lock used by storage, workspace, settled tool reads, paid step and publication | Move content lock with content owner; preserve advisory keys and acquisition sequence |
| `admission/admit.ts` (`admitInTransaction`, `persistAdmission`, `insertFundedAttempt`, helpers) | Earlier provider-free dispatcher alongside current funded commands; current helper consumers and direct tests | Complete caller/coverage map before deciding retirement; preserve helper behavior and test witnesses |
| `execution/writer-policy.ts` (`writerAdmissionPolicy`) and `writer/policy.ts` (`WRITER_PURPOSES`, `WRITER_POLICY`, `writerTurnLimits`, `admitWriterContext`) | Play quote/funding imports writer limits; writing needs same limits | One canonical policy shared by commands and internal writing in deterministic closure; no duplicate definitions or shared-core package |
| `writer/run.ts` (`runWriterTurn`, `WRITER_EXECUTION`) and `workflows/attempt.workflow.ts` | Native Temporal workflow calls actual Agents turn; Workflow import closure intentionally limited | Keep in one internal writing workload; retain registered Workflow/Activity names and wire values; determine pure policy entrypoint |
| `writer/compose.ts` (`composeWriter`, `composeWriterMission`, `WriterParts`, `WriterDeps`) | 552 lines; loads attempts/workspace, builds actual Mastra Workspace, binds file/skill/research/submit tools and instructions; uses direct SQL and Play state | E3 §4 finds that moving composition would expose substantial private authority/persistence; retain internally in writing and group operations by responsibility; leave exact prompt/tool behavior unchanged |
| `writer/context.ts` (`loadWriterContext`, `baseReader`) | Reads pinned Stories/Storyteller configuration, admission, attempt, Usage actor, publication and references | Keep Play-owned query and context formatting in coherent internal modules; writing is not a second authority |
| `writer/file-reads.ts`, `writer/file-writes.ts`, `writer/search-overlay.ts`, `writer/grep.ts`, `writer/research-tools.ts`, `effects/settle-read.ts` | Integrated WVW-R02 settled read/effect, retrieval and write bindings; direct DB/fence use and nested read transactions | Preserve merged behavior and organize internal tool-facing calls; no regression to pre-Wave-VI composition |
| `working/filesystem.ts`, `working/tools.ts`, `working/revisions.ts`, `working/move.ts`, `working/grep.ts` | Native Mastra filesystem plus actual story edit/receipt/revision/immutable-passage checks | Preserve atomic edit operations; compare grouped internal files vs workspace package, without generic duplication |
| `attempts/fence.ts`, `effects/read-fence.ts` | Similar membership/attempt identity checks, deliberately different row locks | Cohesive attempt authorization module may clarify; do not collapse read/write lock semantics |
| `attempts/bind.ts`, `attempts/close.ts`, `attempts/publish.ts`, `writer/seal.ts`, `publication/commit.ts`, `drafts/settle.ts` | Binding creates workspace; closing/clearance, seal and publish are actual state transitions; one atomic managed-edition publication | Keep mutations Play-owned, private owner operations; no direct publication body exported or split commit |
| `content/content.ts` (`eraseContent`) | Story content + revision/attempt locks, chain re-encoding, durable erasure marker | Separate readable local phases if needed; retain same transaction; native history deletion is part of writing recovery |
| `activities/index.ts` (`createActivities`, `facts`, `owned`, `mission`) | 419 lines including direct SQL, bounded process mission cache, native Temporal identity, heartbeats, finance transaction and operation dispatch | Group native Activity glue in internal writing; extract coherent query/operation functions for readability only; do not export private state or allow executor to choose financial ownership |
| `activities/generate-step.ts` (`generateStep`, `STEP_CUSTODY`), `steps/*`, `execution/usage-binding.ts` | Models lane and Usage composition, real funded custody and result/release behavior | Keep trust and writes within Play; internal writing calls the existing paid-step operation; no second trusted Usage importer |
| `reconcile/reconcile.ts`, `reconcile/executions.ts`, `reconcile/schedule.ts`, `execution/start.ts` | Native Temporal start/schedule/describe/cancel/delete plus SQL, finance and publication recovery | Distinguish native execution from authoritative state selection/writes in internal modules without changing predicates, retries, deadlines, atomicity or erasure semantics |
| `inspection/designation.ts`, `inspection/audit.ts`, `inspection/providers.ts`, `inspection/manifest.ts`, `inspection/events.ts` | Distinct diagnostic grants/audit, audited transaction/read-only evidence, existing launch injection | Move Inspection-owned mutations with tables; exact narrow host wiring and read-only Play reads |
| `progress/dev-stream.ts`, `progress/preview-publisher.ts`, `progress/player-stream.ts`, `progress/hints.ts`, `progress/player-phase.ts` | Dev preview/access and player updates share hint channel/types but have different audiences | Move dev-only implementation to Inspection, preserve player progress, keep consumer-owned PreviewPublisher/PreviewTarget with Play optional preview input; document narrow shared type/channel imports; no new generic event system |

The long-file observations are physical source size/organizational evidence, not claims that length is itself a defect. The source's actual correctness/financial/authority issues are outside the craftsmanship scope unless a move would change them.

### Command acceptance mechanism inventory

Source re-inspected at main `160f07aee90342ecdbd4774535de8a45c9d261aa`; Git comparison with frozen `34c0418f8` returned four commits, twelve changed files and no Story Play source change. Recursive source/test trees independently return 117 source blobs (681,192 bytes) and 73 test/support blobs, not truncated. The package manifest has nine public entrypoints including the root. `admission/index.ts` re-exports inspection, writer configuration and Temporal start/reconcile alongside actual commands. The package README claims no Activity or Worker registration despite `apps/worker/src/roles/story-play.ts` composing actual Activities and Workflow registration paths. This is documentation/source drift, not evidence that the worker is activated.

| Actual anchors | What the code does | Working disposition / open proof |
| --- | --- | --- |
| `admission/launch.ts:164–211`, `:511–739` | Shared funded and prepared transaction result mapping; generated initialization and authored publication paths | Keep transactions distinct where required; move isolation/commit-unknown/refusal mapping to `commands/transaction.ts`, not funding. Keep launch-specific code in launch. |
| `admission/decision.ts:85–257`, `opening-start.ts`, `retry.ts`, `opening.ts` | Three explicit commands use one `runStoryCommand`; `admitGenerated` is also used by the automatic opening, which has original consent and committed blocked results | Retain shared bounded runner and generated acceptance; no generic command framework. Current `CommandPlan` supports phase discovery before validating a retry quote; do not replace just for syntax. |
| `admission/launch.ts:214–416`, `admission/quote.ts:269–301`, `execution/usage-binding.ts` | Consent/price/caps duplicated between quote production and validation; real Usage operation and trusted actor/payer checks | One terms definition, preserve exact digest/caps/price/route; keep finance and composition policy owners, no new trusted importer. |
| `admission/command.ts:14–82`, `admission/admit.ts:487–542`, `admission/status.ts` | Native transaction advisory lock, receipt read/write, root/member authorization, status/absence checks | Keep exact keys/lock order and replay privacy; make root lock visible in naming. Compare `admit.ts` legacy and current witness before deleting. |
| `admission/command.ts:85–190`, `head.ts:1–44`, `admit.ts:96–436`, `attempts/attempts.ts:12–25`, `test/fixtures/rows.ts:17,136–137` | Older arbitrary JSON request schemas and dispatcher; shared row shape validation; old unfunded attempt insert; test fixture directly invokes dispatcher | Remove obsolete production path after complete callers/witness migration. Test actual current schemas, use explicit fixture state; evaluate direct typed shape construction with DB checks retained. No deletion of shared helpers or authored zero-cost path. |
| `execution/quote-token.ts`, `admission/launch.ts:224–305`, `admission/intent.ts` | Custom HMAC token, primary-clock validity, replay of exact token digest even after expiry; canonical ASCII intent and free-text content digests | Compare compact JWS vs retained token vs persisted opaque quote; no format change selected. Canonical serialization is persisted identity, not merely a crypto implementation detail. Preserve domain validation, exact replay, erasure and bounds. |
| `admission/decision.ts:194–203`, `admission/launch.ts:732–738` | Best-effort notification after committed admission; duplicated try/catch | Small local common helper only if it keeps the commit boundary explicit; do not build a notification abstraction. |

The proof is source inspection, not a complete caller graph, independent defense, security verdict or native test. The scope remains a design investigation. Exact version-matched quote/library and workload comparison, legacy witness refit and compiled/native checks remain open. See [E3 §7](E3-STORY-PLAY-RECONSTRUCTION.md#7-make-the-remaining-code-understandable) for the current recommendation.

### Writer execution mechanism inventory

Inspected main `43fc9acbc97768b83d30172e7932422b85bda11a`. Paths below are current source, not selected destinations. The DOMAIN-CRAFT join changed shared type imports, not the measured responsibility shape.

| Current source | Actual job | Judgment and discriminating evidence |
| --- | --- | --- |
| `execution/start.ts` | Starts a committed pending funded attempt using its deterministic Workflow id, `REJECT_DUPLICATE`, native describe on duplicate; request waits at most 5 seconds | Retain direct Temporal start and DB start intent. No additional outbox/bus. Prove commit-before-start and duplicate start; no paid retry. |
| `workflows/attempt.workflow.ts`, `writer/run.ts`, `@offscreen/agents/turn` | Attempt Workflow coordinates its Activity operations through `runTurn`; the registered factory also exposes reconciliation. Controls have bounded retries, paid/tool calls use one Activity attempt; model retry only after proven unsent release; stored seal determines publication | Keep native orchestration and deterministic core subject to existing DUR guarantees. SDK loop is not a demonstrated equivalent. Preserve history bounds, exact registration and native replay. |
| `activities/index.ts` (`currentRuntime`, `facts`, `owned`, `mission`, `alive`) | Gets native Run identity, reads attempt/Usage actor, composes writer, caches promises, heartbeats, maps errors, delegates actual operations | Existing 419-line factory/barrel mixes responsibilities. Split meaningful runtime/owner/composition operations, not a wrapper per callback. Cache carries tracker; investigate cross-process continuity. |
| `attempts/bind.ts`, `attempts/close.ts`, `steps/recover.ts`, `steps/release.ts` | Atomic exact Run binding, close and held classification, read back a lost model result or release an unsent reservation | Keep distinct owner operations; lost ACK or possible dispatch is not a fresh send. Never infer clearance from a workflow outcome. |
| `activities/generate-step.ts` (about 400 lines), `steps/reserve.ts`, `steps/authorize.ts`, `steps/settle.ts`, `@offscreen/models/execution` | Capture input, verify wire, reserve (T1), authorize (T2), consume permit on exact bytes, call provider once, store result and settle (B) | Preserve these irreversible-effect phases. Existing generic Models interface requires unused callbacks, ignored parameter, placeholder caps/counters and duplicate result mapping. Compare a smaller one-send contract with actual consumers and all negative witnesses, not a direct unguarded provider call. |
| `packages/ai/models/src/execution/execute-generation.ts` (~1,629 lines) | Contains older `executeGeneration`, `stepOperation`, `openProposalLane` and classification/types. Public execution barrel exports the latter two; older function not exported there | Possible legacy/generic excess at a real counterpart boundary; complete runtime/test caller search before claiming unused or retiring anything. Do not broaden DOM into AI reconstruction. |
| `writer/compose.ts`, `writer/file-reads.ts`, `working/read-observations.ts` | Native Mastra workspace/mounts, per-call effect buffers and served-revision read tracker. The tracker supports `seed`, but current `composeWriter` does not provide it | Process-local cache is not durable; a cold composition can lack prior reads. No cross-worker behavioral proof; verify DB write guards and prove cold restart/eviction, stale/revoked/erased negatives. |
| `reconcile/reconcile.ts`, `reconcile/schedule.ts`, `reconcile/executions.ts` | Native scheduled pass over pending starts, due openings, held attempts, ended unclosed Runs and erasure markers, with isolated row failures | Five real purposes; random selection and sequential row processing warrant bounded-capacity comparison. `LIMIT` bounds returned rows, not query effort or completion latency. Preserve ordering, exact Run and finance/erasure rules. |

**Existing witnesses:** `test/unit/execution-activities.test.ts` checks ordered capture/reserve/authorize/send/settle, unknown cost, T2/settlement ACK loss, cap and erasure; `test/unit/reconcile.test.ts` checks filtered batches, duplicate start, closure, erasure and Schedule comparison; `test/unit/read-observations.test.ts` proves seed equivalence for a tracker, not production cold recomposition. Native DUR and Story Play integration obligations remain; these test bodies were located, not executed or exhaustively compared. No provider, native or performance experiment run in this inspection. Current open alternatives and their proof criteria belong to [E3 §7](E3-STORY-PLAY-RECONSTRUCTION.md#writer-execution-keep-the-job-understandable).

### 3a. Workspace and retrieval source allocation

This is the planner's preferred local organization from source inspection, to be reconciled into the complete E3-06 map, not a dispatch packet. Paths are relative to Play `src/`. The retained `working/` and `drafts/` groups total 105,927 bytes; not all are generic workspace code. `working/filesystem.ts` (799 lines, 26,508 bytes), `working/grep.ts` (610 lines, 19,917 bytes) and `writer/search-overlay.ts` (510 lines, 17,599 bytes) alone total 1,919 physical lines / 64,024 bytes (~9.4% of Play). Splitting by what they do is more useful than moving these three large files unchanged to another package.

| Current file(s) | Recommended destination / behavior to retain |
| --- | --- |
| `working/filesystem.ts` | `workspace/filesystem.ts` native provider assembly; cohesive `read-files.ts` and `edit-files.ts` implementation modules around existing read/observe and mutate/write/delete/move phases. One private shared transaction. Preserve actual SDK options/errors, read budgets, quotas, published passage checks, revision and receipt order. Exact helper signatures in E3-06. |
| `working/views.ts`, `resolve.ts` | `workspace/` effective document view, logical paths, current revision and document resolution. Existing read-only collection base join stays single-owner and documented; no new view implementation. |
| `working/revisions.ts`, `receipts.ts`, `quotas.ts`, `refusals.ts` | `workspace/` existing revision/receipt/quota/native error responsibilities, no global helper bucket. |
| `working/changes.ts`, `discard.ts`, `move.ts`, `capture.ts` | `workspace/` list, discard, move and capture exact changes; preserve passage protection and explicit scratch exclusion. `move.ts`'s shared `publishedPassageIds` / `refuseIfPublishedPassage` belong with the common protection used by edits, not only move. |
| `drafts/active.ts`, `capacity.ts`, `provider.ts`, `settle.ts` | `workspace/drafts/`; load, limits, read-only mount, publication-time retention/release on the original caller tx. |
| `working/grep.ts`, `writer/grep.ts` | `writing/retrieval/grep.ts`, `grep-mounts.ts`; scan all selected mounts on one bounded snapshot, reuse Collections' matcher and edition grep; keep current disclosure and refusal recording. |
| `writer/search-overlay.ts` | `writing/retrieval/search.ts`; masked base + working rank/merge and settled read. Keep paging, incompleteness, cancellation and authorization behavior. |
| `working/tools.ts`, `working/read-observations.ts` | `writing/tools/workspace.ts`, `read-observations.ts`; the actual binding of file/change tools and read tracking. No stored workspace authority moved out of Play. |
| `writer/file-reads.ts`, `file-writes.ts`, `research-tools.ts`, `submit-tool.ts` | `writing/tools/`; actual bindings and effect/disclosure handling. `writer/seal.ts` remains authoritative submission (publication area), not a public writer bypass. |
| `content/content.ts`, `content/policy.ts` | `content/` cohesive read/write/erase operations and policy; relocate `lockContentScopeShared` / lock class to this owner. Native recursive query and erasure checks remain distinct from collection store. Shared private helpers only for existing common rule. |
| `effects/*`, `attempts/tools.ts`, `at-hand/convert.ts` | Recorded effects under `writing/tool-effects/`; attempt checks under writing attempt owner; `at-hand/convert` with publication's writer references. Do not move those state transitions into filesystem adapter. |

Representative proof already has real owners: `working.integration.ts`, `grep-native.integration.ts`, `search-overlay.integration.ts`, `writer-joint.integration.ts`, `content.integration.ts`, `publication.integration.ts`, `publication-relations.integration.ts`; units `working.test.ts`, `working-tools.test.ts`, `search-overlay.test.ts`, `content.test.ts`, `writer.test.ts`, `publication.test.ts`. Exact test import relocation and whether any existing path assertion must change remain E3-06. Do not invent a new test per moved helper. The unequal logical-path validators noted in E3 §5 are not authorized for convergence; no runtime comparison was run.

#### Working documents and retrieval: operation-level evidence

At `c05b33b0`, actual source is unchanged from the preceding inspection. `working/filesystem.ts:mutate` (289–337) and `working/discard.ts:discardChange` (100–162) repeat one transaction protocol. Compare their complete refusal mapping; factor the shared SQL sequence only. `working/views.ts:effectiveDocuments` uses an identity-based masked base plus working `UNION ALL`; `listChanges` and `selectChanges` are separate projection/selection operations, not a second filesystem. `writeFile` checks the SDK-provided `expectedMtime` against the revision in the transaction; `ReadObservationTracker` uses exact document identity/revision. `writer/compose.ts` constructs it without a seed. `writer/file-reads.ts` records only successful working body observations after settlement. `story_play_tool_effect` has attempt/effect identity, ordinal, tool name/version, status, served observations and result digest; grep/search also record observations, so a generic query of successful rows is not a safe edit authorization source. `run-turn.ts` invokes tool calls serially and the Workflow treats a lost read Activity as failed; a successful SQL row does not by itself establish the returned Activity result. Existing read-before-write native test checks listing vs read in one writer; seed unit test checks the tracker in isolation. Cold reconstruction remains an open proof with no selected new persistence. See E3 §5.

`working/grep.ts:collectHits` opens one read-only REPEATABLE READ snapshot, uses one bounded matcher, savepoints, aggregate deadline and statement cancellation. `grepSnapshot` merges and calls `settleRead` on the actual output. `writer/grep.ts:grepAcrossMounts` is the production composition entry; one-area `overlayGrep` remains a retirement candidate pending exact caller proof. `writer/search-overlay.ts:createOverlaySearch` also uses a read-only snapshot, masks base identities, ranks the working bodies with Collections, merges the first page, and records only returned items in `createSettledSearch`; later pages are base only with explicit incompleteness when cut. Do not erase the existing semantic differences. `effects/settle-read.ts:settleRead` validates and bounds the output, checks live source digests under the content lock/attempt fence, writes the result content and one effect before returning. Distinguish this durable disclosure record from read-before-write permission. Native tests `file-reads.integration.ts`, `grep-native.integration.ts`, `search-overlay.integration.ts`, and `durable/attempt.integration.ts` were located, not run; the cold handoff needs new explicit positive and negative witnesses. No runtime, capacity or compiler proof was run. No new package, dependency, schema or behavior approved.

### Publication and history mechanism inventory

Inspected main `97f3b9f10bbbafa6a539ac74726fc608f849a178` (previous workspace handoff and updated agent rules integrated; no Story Play executable diff). Source facts, not qualification:

| Actual source | Evidence / design implication |
| --- | --- |
| `writer/submit-tool.ts`, `writer/seal.ts:sealProposal`, `working/capture.ts:selectChanges` | Tool binds the seal. Exact selected revisions, passage and drafts frozen in attempt under set lock; no final edition collision preflight. Existing digest, receipt and effect must remain atomic. |
| `publication/prepare.ts:editionChanges`, `prepareEdition`, `preparePublication`; Collections `documents/changes.ts:prepareBatch`, `documents/edit.ts:commitEdit` | Maps captured changes and IDs, reads exact body digests, validates paths/batch, then commit checks final path collision. Parallel arrays and post-preparation ID substitution are explicit current seams, not reasons to build another adapter. Example rename A/create B at former A path/select B only: seal can accept while edition commit refuses; colon-path and direct-passage aggregate limits are additional discriminators. No native reproduction. |
| `attempts/publish.ts:publishAttempt`, `publication/generated.ts`, `publication/commit.ts` | Exact executor, financial clearance, no regeneration; commit owns managed edition, passage/choices, document rows, at-hand, drafts and terminal state; generated wrapper just checks attempt ID and delegates. `PreparedPublication.removed` is not used by this commit; `edition.removed` is. Verify full reachability before deleting. |
| `attempts/close.ts`, `progress/player-phase.ts`, `reconcile/reconcile.ts`, `admission/retry.ts` | Sealed status remains on refusal; recovery repeats publish, player phase awaiting publication, ordinary retry requires known-cleared failed attempt. Proposed early deterministic validation and safe permanent-refusal disposition in E3 §5. |
| `prepared/verify.ts`, `publication/prepared-opening.ts` | Verified held release bytes/pin, strict intentions, authored no-attempt predicate, same transaction body. Not legacy. |
| `at-hand/convert.ts:loadObservations`, `computeAtHand`; `writer/context.ts` | Reads only successful body-read effect observations; resolves versions at committed edition/captured adoption; scratch excluded, cap after resolution. Distinct from editing authority and read tracker continuity. |
| `reads/publications.ts` (235 lines), `reads/story-view.ts` (169), `archive/read.ts` (479), `reads/home.ts`, `reads/story-list.ts` | Journal vs exact archive DTO, read membership, separate missing-content outcomes, current view shares eligibility. Actual API `story-play/reads.controller.ts` and `story-archive/story-archive.controller.ts` use Journal and three archive document/history functions, not old `readArchive` or `readArchiveEntry` on those paths. Root still exports both. Full repo caller check remains. |
| `archive/read.ts:readArchiveEntry`, `readDocumentHistory`; `progress/player-phase.ts:readStoryStates` | Full exact-edition enumeration then filter, per-version first-publication query, joined latest-state DISTINCT ON. Workload-dependent cost, no measured query plans. Prefer native exact metadata reads and indexed latest-row selection; no speculative cache or projection store. |

**Existing witnesses located (not run):** `test/integration/publication.integration.ts` has replay, concurrent publish, stale base, codec saturation rollback, erase race, generated/authored, at-hand, archive membership and decision/publication overlap; `seal.integration.ts` has lost ACK replay, rollback, concurrent edit/seal, passage protection, retain and draft bounds; `publication-relations.integration.ts`, `prepared.integration.ts`, `story-view-revocation.integration.ts` and `unit/{archive,publication,reads-publications,seal}.test.ts` retain their actual assertions through the refactor and legacy fixture transition. New focused discriminator is selected-subset collision before/after sealing (plus path and direct-passage constraints), not a broad new proof harness. No provider spending. Archive activation remains POC-only under PLIB, not enabled by this dossier.

### 3b. Inspection: concrete extraction boundary

Actual candidate files (46,206 bytes before table declarations and shared type adjustments): `inspection/{audit,config,designation,events,index,manifest,providers}.ts`, `progress/{dev-stream,preview-publisher}.ts`, `schemas/{inspection,dev-stream}.ts`. Preserve the existing operations, not a new generic diagnostic API. Exact destination roles are in E3 §5. `db/tables.ts` declarations `storyDiagnosticDesignation`, `storyDiagnosticAccess` move once to Inspection `/db`; all other declarations stay Play. `storyDiagnosticDesignation` references Stories; access audit deliberately has no FK to possibly absent/denied story.

| Cross-package edge | Actual source basis / selected proposal |
| --- | --- |
| Inspection → Play `/db` | `manifest.ts:readAttempts/recordedRows`, `events.ts:readSteps/readEffects`: explicit read-only metadata projections from admission, attempt, step, effect and publication. Document these queries; no raw content/digest or served-observation selection. |
| Inspection → Play proposed `/commands` type | `inspectionLaunchDeps` uses `Pick<LaunchDeps, 'designate' \| 'holdPermitted'>`; API already supplies it. Designation stays in the same launch transaction and refuses as before. |
| Inspection → Play `/progress` | Existing exports `hintChannel`, `PlayerStreamDeps`; additionally expose existing pure `playerPhaseOf` and `StoryState` used by manifest. |
| Inspection → Play proposed `/activities` type | Existing optional `PreviewPublisher` / `PreviewTarget` contract moves to Play-owned writing side; Inspection publisher implements it. Worker host installs; absence emits nothing. No new writer→inspection dependency. |
| Inspection → Play `/schemas` | `schemas/inspection.ts` uses `playerPhaseSchema`; `schemas/dev-stream.ts` Zod-only. |
| Inspection → Play root | `inspection/config.ts` uses existing `offscreenDeploymentSchema`; maintain one definition. |
| API / Worker → Inspection | Actual config readers, `CommandDependencies`, Dev Stories providers/controllers and Worker role use existing inspection operations. No product orchestration moves to apps. |
| Workbench web → Inspection `/schemas` | Move inspection DTO imports, not ordinary Play DTOs; preserve browser closure. |
| Migration registry → Inspection `/db` | `tools/db-migrations/src/registry/story-play.ts` currently exports the two declarations from Play `/db`. Rebind without SQL change, verify registry identity and unchanged aggregate schema. |

`inspectedRead()` checks deployment, allowlist, current membership and designation, reads and inserts audit in one REPEATABLE READ transaction; a successful disclosure comes only after commit. Denied probes get a separate audit attempt and concealed response. `openDevStream` preserves its existing authorized stream/replay/preview path. `installPreviewPublisher` returns undefined outside development-poc or without explicitly installed Redis. Unit test owners: `inspection-authority.test.ts`, `inspection-reads.test.ts`, `dev-stream.test.ts`; API `dev-stories.test.mjs` and existing first-story HTTP proof; workbench web `workbench-screen.test.tsx`. Keep shared integration fixtures in their meaningful owning proof rather than create a package cycle. Full manifest/dependency graph, exact test imports, schema/registry proof and runtime qualification remain open. No new authority or raw write export selected.

## 4. External callers and enforcement to reconcile

Observed public subpaths of `@offscreen/story-play`: `.`, `/db`, `/admission`, `/worker`, `/workflows`, `/reads`, `/schemas`, `/inspection`, `/progress`. The `/admission` barrel already exports unrelated inspection config/providers, Temporal start/reconcile schedule, writer policy and Usage context. This is a concrete discoverability problem. The final API must be curated; not a wide forwarding barrel preserving every previous private path by default.

| Current caller / mechanism | What it imports or requires |
| --- | --- |
| `apps/api/src/modules/story-play/story-play.providers.ts` | Admission/quote/status and read operations; progress dependency types |
| `apps/api/src/bootstrap/story-runtime.ts` | Synthetic funding, writer admission policy and hint publisher |
| `apps/api/src/modules/dev-stories/dev-stories.providers.ts` | Inspection reads and dev stream |
| `apps/api/src/modules/story-play/command-dependencies.ts`, controllers | Existing host command composition and post-commit start; verify exact final wiring |
| `apps/worker/src/roles/story-play.ts` | Writer policy, reconcile schedule, hint/preview, createActivities; actual registered workflow entrypoint and production bundle also need reconciliation |
| Web feature packages and route hosts | Browser-safe schemas; preserve accepted API payloads, owner-tag/session behavior and strict server/browser graph |
| `tools/db-migrations/src/registry/story-play.ts` | Current table declarations via `/db`; update exact identity and schema proof |
| `.dependency-cruiser.cjs` | `@offscreen/usage/composition` currently only accessible to Play/Usage; package cycles, workflow and browser closures; do not weaken rules to make extraction compile |
| `scripts/repo-tools/module-graph.mjs`, dependency rule fixtures, ESLint, package manifests, pnpm lockfile, workspace/Turbo build, packaging/Worker bundle | Verify actual affected paths and native build closure before freeze; not yet complete |
| Wave V/VI, DUR, WSP, CAM, DWB, LWP, Usage and evaluation designs/Changes | Current references, qualification and counterpart ownership; reconcile in place at accepted design, never rewrite historical evidence |

Use [architecture laws](../../../../.agents/rules/architecture-boundaries.md), [data conventions](../../../../.agents/rules/stack-data.md) and [server conventions](../../../../.agents/rules/stack-server.md). Cross-owner writes forbidden; explicit owner operation or documented read-only join, not exporting internal SQL to bypass ownership. Build an actual dependency graph and compare proposed boundaries before ratification. No new packages or exports are authorized here.

## 5. Evidence and limits

The consolidation receipt reported 305/305 Story Play, 186/186 Document Collections, 13/13 Text Versioning and 135/135 Agents unit tests (639 total), frozen install and Story Play typecheck PASS. Not independently rerun. Native Story Play integration on combined revision, full workspace build/typecheck, browser, infrastructure and financial qualification were not run; preserve the inherited Workbench typecheck issue pending revalidation. WVW-R02 independent corrective acceptance, Wave V and VI joint proofs remain open. DOMAIN-CRAFT-01 has since integrated at source scope; see the [archive record](../../../changes/archive/2026-12/other/2026-12-08--domain-craft-01-database-domain-craft/CHANGE.md). It reports 51 build/typecheck tasks passing, 305 Story Play unit tests passing, and identical emitted JavaScript for the T01 type edits; these are custodian receipts, not an independently rerun Story Play native proof. The older unused worktree remains untouched. Other held lanes stay frozen. Do not use these source-level receipts as post-refactor proof.

`test/integration/writer-joint.integration.ts` exercises actual writer bindings and `runWriterTurn` without the production Temporal Workflow. This supports distinct internal responsibilities, not necessarily a separate package. It also uses the old provider-free `admitInTransaction`; do not lose lifecycle, exact history, concurrency, refusal, replay, publication and erasure witnesses when retiring legacy. Path-level test allocation and legacy witness disposition are in [E3 file map §§3–5](E3-FILE-MAP.md). Exhaustive caller and one-to-one behavioral coverage reconciliation remain open. No native experiment, local checkout, compiled graph, or schema-equivalence proof was performed by the designer in this workshop.
