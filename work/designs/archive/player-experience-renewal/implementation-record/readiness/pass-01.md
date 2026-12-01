# Independent Implementation-Readiness Committee | PX-D01 E1 | Pass 01

**Date:** 30 November 2026. **Verdict: PARTIAL READY.** Read-only, independent, source-level readiness review; not a commission, implementation receipt or architecture review.

## 1. Identity and authority (G0)

| Identity | Verified value |
|---|---|
| Repository | `DenisSkulovic/offscreen-rpg` |
| Planning/integration branch | `main` |
| Observed remote HEAD | `410edccc8b91853f9cc0c6ca9bf1a350bc57abae` |
| Frozen construction candidate | `5bafaf4ba7d06cbac192cda4502c3b9c2fff2392` |
| Owner-ratified architecture | `202af89fe0efb0678ec48c106405ab8e10bf4ae1` |
| Packet planning baseline | `008f39122f0be8e8f1452cb9727ab26e1698cfd6` |
| Construction target after separate commission | `implementation/player-experience-renewal` |
| Review destination | `work/changes/open/player-experience-renewal/readiness/pass-01.md` |

[Candidate tree](https://github.com/DenisSkulovic/offscreen-rpg/tree/5bafaf4ba7d06cbac192cda4502c3b9c2fff2392) · [Architecture-to-candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/202af89fe0efb0678ec48c106405ab8e10bf4ae1...5bafaf4ba7d06cbac192cda4502c3b9c2fff2392) · [Candidate-to-observed-main comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/5bafaf4ba7d06cbac192cda4502c3b9c2fff2392...410edccc8b91853f9cc0c6ca9bf1a350bc57abae).

Architecture is an ancestor of candidate (5 ahead, 0 behind); candidate is an ancestor of observed main (2 ahead, 0 behind). No affected PX packet/dossier, application/package source or governing agent instruction change was found in the latter comparison. Freeze the verdict to the construction candidate; future relevant drift invalidates affected conclusions.

Retrieved current AGENTS.md and CHATGPT.md, the independent readiness procedure and applicable portions of planner investigation, packet construction, task execution, artifact quality, verification and Git lifecycle standards. Read group README, READ-AUTHORITY, LAUNCH, SURFACES, JOINT-PROOF and PLANNER-AUDIT; inspected all 31 actual checkpoint cards, per-Change front doors, source-map/proof material and relevant retained source census. Repository-relative source references below denote files at the frozen candidate unless explicitly stated otherwise. Evidence is remote Git blob inspection, not a local checkout, installed dependency inspection or fresh exhaustive local grep.

Verified persisted `work/designs/open/player-experience-renewal/OWNER-RATIFICATION.md` and `committee/pass-02.md`. Architecture pass 02 DEFENDED, both original High findings closed, owner ratified the exact architecture SHA. Reuse that authority, including 7 inherited Medium and 2 Low dispositions. Do not commission another architecture review. README declares proposed construction, NOT READY, NOT commissioned. No implementation, queue mutation, repository write, runtime start, provider call, deployment or native qualification was performed here. Local worktrees, dirty state and current process/resource ownership are unobservable.

## 2. Overall and individual verdict

4/10 construction-ready (3 initial, 1 dependency-gated), 6/10 planner-blocked. 31/31 actual checkpoints individually assessed, including one owner/coordinator-only evidence checkpoint. Findings newly raised by this readiness pass: Critical 0; High 8; Medium 3; Low 1. Counts exclude inherited architecture findings. Readiness means bounded construction may proceed after explicit commission and verified prerequisites, not that behavior has passed tests. A blocked Change cannot dispatch its otherwise well-formed cards on the authority of this verdict.

| Change | Checkpoints | Disposition | Blocking findings / prerequisites |
|---|---:|---|---|
| PX-E1-01 | 3 | PLANNER-BLOCKED | H01: marked public transport proof |
| PX-E1-02 | 4 | PLANNER-BLOCKED | H02: selected-passage commit eligibility |
| PX-E1-03 | 2 | READY | None; independent root |
| PX-E1-04 | 3 | READY (dependency-gated) | Joined 01 and 03; no own High |
| PX-E1-05 | 3 | READY | None; independent root |
| PX-E1-06 | 4 | PLANNER-BLOCKED | H03, H04, H05, H06; joined 02 |
| PX-E1-07 | 3 | PLANNER-BLOCKED | H02, H05; joined 02 |
| PX-E1-08 | 3 | READY | None; independent root |
| PX-E1-09 | 3 | PLANNER-BLOCKED | H04, H05, H06; joined 02, 06, 07, 08 |
| PX-E1-10 | 3 | PLANNER-BLOCKED | H01, H07, H08; joined 01–09 |

## 3. G0–G7 independent assessment

| Gate | Result | Evidence / limiting condition |
|---|---|---|
| G0 Authority and baseline | PASS (review authority) | Exact identity/ancestry and persisted owner decision verified. No commission implied. |
| G1 Source truth and physical dependencies | PARTIAL | Existing legacy choke, Query writer, owner fence, command hooks, route composition, storage and list/frame seams substantively corroborate the selected construction. Public HTTP proof and settings lifetime/fixture interfaces are incomplete. Remote source access is not exhaustive local consumer discovery. |
| G2 Decisions / bounded algorithm | PARTIAL | Storage and launch admission, collection and frame contracts sufficiently decided. H02–H05 unresolved authority, retry and lifetime details. |
| G3 Task readiness | PARTIAL | 31 cards assessed individually below. Ready cards identify writes, actual or predecessor-produced anchors, ordered edits, proof and stop. Blocked cards need corrections, not worker exploration. |
| G4 Dispatch contract | PASS for ready roots / gated 04 | Existing isolated worktree, named write ownership, sequential task dispatch, concise receipts and no authority expansion. H06 changes task order/custody for affected scope. |
| G5 Dependencies and concurrency | PARTIAL | Change-level graph acyclic and legitimate; incomplete within-06 order and unowned test adaptation. Shared Storybook write serialized. No independent cutover to main. |
| G6 Proof ownership and discrimination | PARTIAL | Focused tests and final P1–P6 joint owner assigned; H01/H07/H08 indispensable missing proof mechanisms; H02/H04 need strengthened discriminators. All execution NOT RUN. |
| G7 Economy, closure and acceptance | PASS for ready scope / partial overall | No broad child investigations, no premature join/activation, no duplicate full review. Correct affected packets and proof owners before dispatch; coordinator-only T03 of 10. |

## 4. Individual checkpoint assessment (all 31)

Legend: R = construction-ready checkpoint subject to its Change and predecessors; C = correction required; D = otherwise bounded checkpoint downstream of unresolved correction. R never authorizes isolated execution of a blocked Change. Task titles are those in actual TASKS.md cards.

### PX-E1-01 | Scripted opening refusal before admission

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Share actual opening content and preflight it | R | `launch-put.ts::openingParagraphs/buildOpeningProposal/putLaunch` and actual `passageContentSchema` make the exact one-paragraph legacy constraint testable. Extract one shared content builder, safeParse after existing input/URL/owner check, before durable admission. No public schema shrink. |
| T02 Discriminate durable side effects | R | Existing `wr07b-launch-put.integration.test.mjs::withDisposable/seedLaunchGrant` and local document storage give real service fixture. 6000 positive; 6001/15000/24000 negative, both prompt and customized preset, 24001 parser rejection; exact rejected ID absent, prior status unchanged, before/after durable tables and store objects. M01 strengthens observation; actual execution by owner. |
| T03 Verify exact error crosses real route boundary | C | Existing seam fixture exercises controller and internal HTTP rather than marked public application HTTP. Required assertion not executable as specified; H01. |

Actual `apps/game-authority/src/launch-put.ts` ~121–158 constructs a single opening paragraph from either prompt source; ~310–366 parses public input, checks URL/body identity and owner scope, admits operation, then proceeds toward storage/launch. `packages/story-interface/src/story-launch.ts` 5–20 permits 24000; `stories.ts` 44–48 limits each passage paragraph to 6000. Guard must use actual passage schema, not independently duplicated input limit. Earlier parse/URL/foreign-owner precedence remains; do not require preserving a downstream admission conflict for an unsupported request that must never reach admission. `packages/story-engine/src/storyteller/launch-source.ts::stageLaunchPromptLibrary` has document/node/root writes after admission. The proposed source ordering prevents these effects from the rejected request. No full-range legacy generation requirement.

### PX-E1-02 | Exact resource refusal and committed GET recovery

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Single counter and exact refusal ledger | R | Existing client-scoped epoch map and owner capture are appropriate extension seams. Local/inherited high-water, monotonic external-store notification and original render gate token are specified. No global resource authority or content mirror. |
| T02 Guard actual snapshot GET and Query return | R | Actual Query GET and W03 writer path identified. Trusted returned 404 only; read/mutation source preserved, old epoch rejected even with higher viewVersion. W03 false cannot masquerade as fresh recovery success. Existing normal reconciliation remains. |
| T03 Guard exact chronology and checkpoint GETs | C | Story/sequence/schema/canRespond checks named, but selected passage identity deferred to renderer after generic recovery eligibility; H02. |
| T04 Prove explicit committed observer recovery | C | One exact-key flight, awaited cancel/refetch, post-barrier evidence, actual current observer result, dataUpdateCount and cursor chain are concrete construction hypotheses. H02 requires exact selected passage eligibility at commit. Locked Query behavior remains mandatory execution proof; M02 adds concurrency discriminator. |

`apps/web/src/shared/api/story-snapshot-write.ts` owns the WeakMap counter and applied-epoch metadata, W03 write; `story-snapshot-reconcile.ts` implements domain viewVersion/epoch ordering; `story-snapshot-query.ts` uses real queryFn and returns cache after reconciliation. `web-owner.ts` validates exact fence/client/activation; same-tag resume is a new activation. `web-transport.ts` ~384–404 and 430–472 distinguishes marked guarded domain response from protocol refusal. `story-history-query.ts` default infinite query cursor and `story-historical-query.ts` exact sequence key are real seams. The ancestor watermark intentionally outlives parent recovery; cached data cannot restore a gate. `apps/web/package.json` pins TanStack React Query 5.107.1. Installed Query core source and actual commit/cancellation behavior were not inspected or executed. Do not infer success from a `setQueryData` event; distinguish final observer commit. Future precisely specified Query tests are legitimate construction, not a standalone blocker merely because unrun.

### PX-E1-03 | Explicit launch storage slot and compare-reserve

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Implement explicit read/reserve/compare-remove | R | `story-launch-intent-store.ts` currently conflates failure and absence, allows write and clears on hash mismatch. LAUNCH A specifies explicit absent/present/expired/invalid/unavailable outcomes, exact compare-remove and read-back, never reserve over uncertain or replaced pointer. Existing storage key and canonical digest retained. |
| T02 Prove storage outcomes and refusal paths | R | Existing store test seam can exercise thrown read/write/remove, malformed/foreign/expired entries, replacement, read-back mismatch and absent-only admission. Exact bytes/pointer identity distinguish successful reservation from wishful success. |

Ready independently. Scope is client-local storage custody, not cross-tab distributed locking. An unavailable slot is a fail-closed outcome, not an empty slot. No backend work or production write needed.

### PX-E1-04 | Launch controller and explicit ready handoff

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Synchronous admission and status flight | R | `use-story-launch.ts::useStoryLaunch/beginLaunch/putLaunch/getLaunchStatus`; predecessor store interface. Shared sync phase lock before digest, frozen ID/body/hash, reserve and verify before PUT, exact current owner/generation/slot after await; one follow-up GET and conservative 404, no resend. |
| T02 Wire actual form, status and scoped creation shell | R | Actual form and status components, private `stories/new/page.tsx`, scoped CSS. 24000 maxLength, no fabricated presets, actual custom/preset canSubmit, ready Link prefetch=false and onNavigate acknowledgement only; modifier/new-tab not consume. Keep redirect and owner boundary. |
| T03 Exercise real controller and form negatives | R | Existing deferred digest/transport and hook fixtures; exact method/body/ID/storage, 15000 and 24000 unchanged, invalid 24001 no PUT, direct 400 then missing GET stays locked, mismatched ID/hash and replacement, one poll, explicit ready only. Real Next link behavior belongs 10, not unit mock. |

Ready only after 01 and 03 accepted/joined. `apps/web/package.json` pins Next 16.3.5 and local-compat scripts. Existing launch controller already owns status calls and form uses it; no new route or admission surface. A failed navigation after an acknowledged ready pointer is inherited M01 architecture disposition, not permission to restore pointer or auto-resend. No renewal of obsolete backend required.

### PX-E1-05 | Home and My Stories collection composition

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Extract existing list query owners | R | Actual live-story-list and draft-list each own infinite query. Extract real owners once, preserve compatibility wrappers, cursor and dedup semantics; synchronous page admission. |
| T02 Build Home/My Stories actual-data shell | R | Compose actual query projections, distinguish loading/error/empty, no invented story state. Collection row uses real story identity and explicit no-prefetch link; no story-detail/history query on this surface. |
| T03 Wire private route and preserve entry contracts | R | `apps/web/app/(authenticated)/stories/page.tsx` already performs authorized parallel list reads and hydration. Retain boundary and query keys, update canonical creation source-scan under exclusive 05 ownership; preserve draft, preview and new entry. |

Ready independently. Source proves construction route, not absence of real browser/server fanout. Final observational proof is 10/H08; the collection design can be implemented without resolving how owner measures it. Optional M03 query collision coverage below.

### PX-E1-06 | Play command authority and stable campaign attempt

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Fence resolution submit, retry and settlement | C | Exact gate token and existing first-submit digest lock are correct. Retry lacks synchronous per-attempt ownership; independent terminal receipt is currently coupled to snapshot GET, and refused completion needs explicit disposition. H03/H04. |
| T02 Fence control commands and embedded preset admission | C | Actual control/preset retry guards are render-time only; embedded campaign consumer depends on new T03 interface and guard before T03 runs. Controller lifetime incomplete. H03/H05/H06. |
| T03 Keep one campaign attempt across offer changes | C | Synchronous matching attempt ref is specified correctly for campaign; reorder or split prerequisite before T02 consumes it; complete stale-result disposition per H04/H06. |
| T04 Extract offer-only presentation and persistent feedback | D | Stable command owner and offer-keyed presentation are correct separation. Existing wrapper retained for inert fixture; actual parent 09. Must coordinate new named exports with actual parent tests (H06). |

Actual source: `use-resolution-command.ts` ~290–340 first submit ref/digest, ~343–370 retry via `intent` and `mutation.isPending`; ~211–216 paired receipt/snapshot Promise.all. `use-control-command.ts::retryFrozen` and `use-preset-save.ts::save/retry` depend on render-time pending, not attempt locks. `api/use-campaign-command.ts` has its own envelope/feedback and is presently consumed inside both campaign UI and settings; separate owners remain mandatory. Exact root fence must apply at invocation, before storage/digest-completion/transport and after await; never reacquire a new gate for a captured stale click.

### PX-E1-07 | Historical reader and exact checkpoint/fork lifetime

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Separate history mode, query eligibility and selection | C | Existing StoryHistoryView owns opened/selection and infinite queries. Active gating, partial/error retention and distinct checkpoint/prose authority are sound; generic checkpoint restoration and root-refusal lifetime conflict with exact selection contract. H02/H05. |
| T02 Fence fork and preserve standalone handoff | D | Actual `ForkHistoricalScene` and `useForkHistoricalScene` use deterministic UUID, existing mutation shape and router push. Card supplies synchronous attempt guard, original root/history/checkpoint tokens, exact selected mount, returned ID, explicit renewed Open and legacy auto navigation. Requires corrected T01 and 02 contract; no independent hash proof claim. |
| T03 Exercise real history and fork Query lifetimes | D | Actual Query marked response fixture plus deferred ACK negative cases sufficiently bounded. Add wrong-passage-not-restored and parent refusal/selection retention per H02/H05; standalone Chamber compatibility is mandatory. |

`apps/web/src/features/play/history.tsx` ~207 is fork caller; `use-fork-historical-scene.ts` derives ID, parses result and presently navigates, so late/foreign completion protection is substantive. `apps/web/src/features/developer-tools/chamber/scene.tsx` existing standalone history invocation (story/revision key) and Chamber history re-export are retained compatibility surfaces; no global legacy migration. Selection must survive non-definitive history absence; only complete authorized result can remove it. Renewed mode hides commands, historical prose is distinct from checkpoint-derived actions.

### PX-E1-08 | New player frame and safe paint

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Implement measured safe paint resolver | R | Existing ResolvedPresentation and contrast helpers are real inputs. Preserve actual appearance where safe; opaque fallback when backdrop unknown; foreground/focus/control contrast, neutral system states, no fictional data. Existing `readableInk` candidates need not guarantee 4.5 at all luminances; black/white fallback is justified. |
| T02 Extend reusable leaves without changing legacy defaults | R | Existing narrative flow/passage/arrival and semantic choice leaves provide reuse seams. Opt-in identity/arrival changes, no legacy default or consumer regression, no global restyling. |
| T03 Construct player frame and actual fixture | R | New frame, CSS, actual Storybook fixture and focused tests have exclusive ownership. Scoped paint, mounted mode panels, accessible controls, current passage/choice identity and reduced motion. Real measured rendered proof assigned 10. |

Ready independently. `apps/web/src/features/play/ui/story-frame.css` custom property family and current appearance path corroborate use of one resolved paint copy for both campaign and legacy choices. This is component construction, not actual route activation. Preserve demo, preview and existing frame consumers.

### PX-E1-09 | Actual story route composition and stable ownership

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Hoist actual command owners and root gate | C | Unconditional story-keyed campaign owner is correct. Neutral refusal branch currently specified without controller/Journal lifetime arrangement; stale cached no-resolution effect is not independent settlement. H04/H05. |
| T02 Wire exact story-keyed route lifetime | R | Actual private route validates UUID, requires viewer, SSR authorized snapshot/hydration, existing boundaries. Key by story not offer/passages; keep route error boundary and actual A-error→B proof in 10. No new C2 work. |
| T03 Prove actual parent command and reader integration | C | Real Query/transport and parent tests required. Existing resolution-double-submit test mocks old campaign module exports and is run but not assigned as a write; H06. Add parent refusal retention/terminal receipt tests per H04/H05. |

`apps/web/src/features/play/view.tsx` ~98–119 mounts CampaignSettingsEditor under details; ~303–308 currently clears admitted envelope based on absence of resolution in story snapshot. Actual private route is `apps/web/app/(authenticated)/play/[id]/page.tsx`. Preserve SSR vs mounted recovery distinction and do not replace authorized hydration with client-only approximation. Refused root must suppress all story-derived content and admission without discarding unresolved custody.

### PX-E1-10 | Joint source and built-browser evidence

| Task | Disposition | Independent assessment |
|---|---|---|
| T01 Construct actual built Next collection and route proof | C | Actual integration/browser helpers and list schema/queries support the 150-row fixture and separate real scripted story. Ready launch requires a different actual seam/grant/store fixture not selected, public marker coverage missing, server-side fanout observation unspecified. H01/H07/H08. |
| T02 Construct actual rendered frame/accessibility proof | R | 08 actual fixture plus private route; exact fixture/width/zoom/long prose/six choices/focus/contrast, reduced/forced colors and manual assessment fallback. Sequential write to browser test and existing 08 Storybook file. No new dependencies. |
| T03 Collect integrated source and evidence receipts | D | Coordinator/owner checkpoint only; integrate all actual receipts and P1–P6 after corrected mechanisms and authorization. Do not dispatch paid no-diff child, treat skip as pass or join main without actual acceptance. |

`tools/api-integration/test/helpers/app-integration.ts::withAppIntegration`, `helpers/browser-session.ts::withBrowserSession`, `web-e1-qualification.integration.ts::v1/bootstrapTag/startScriptedStory` are actual source seams. `packages/story-persistence/src/stories.ts` permits inline passage fixture and actual `packages/story-engine/src/stories/reads.ts::listStories` ~724–800 uses 20-item paging with descending cursor and UUID tie break. Seed rows are list evidence, not launch/campaign readiness. Separate provider-free real story positive is necessary. Local-compat build script explicitly supplies OFFSCREEN_WEB_PROFILE, so profile selection itself is not a blocker. Storybook/manual evidence must be labeled as such.

## 5. Finding register (new readiness findings)

### High (8)

#### PX-E1-IR-H01 | Direct controller proof cannot establish marked public HTTP result
**Affected:** 01/T03 and 10/T01. 04 waits for corrected 01. **Evidence:** `apps/api/test/game-authority-seam.test.mjs` creates `StoriesCommandsController` and `StoriesReadsController` with fixture identity, calls controller methods directly, and starts the internal Game Authority HTTP server; `game-authority-client.test.mjs::withFetch` tests transport mapping. `apps/api/src/modules/stories/story-http-context.ts` ~17–24,43–63 maps invalid with reason to 400 and only not-admitted to 403. `apps/api/src/app.ts` ~241–282 owns actual public web marker/owner middleware. 01/T03 specifically demands marked public 400; JOINT-PROOF A and 10/T01 do not explicitly own this rejected guarded launch assertion. **Consequence:** internal seam tests may pass without the required marked public response observed by Web transport. **Required correction:** select existing actual guarded HTTP integration harness, assign exact test file and fixture bootstrap/owner marker, assert status 400, protocol/owner marker and exact code/reason for valid 24000 input reaching guard; 24001 parser rejection, wrong URL/owner, no remapping, unchanged GET. Keep direct seam mapping checks and actual durable service proof distinct. Update 01/10 proof assignments and dispatch gate; if reassigned to joint proof, clearly distinguish source readiness from final proof. No change to 24000 contract or guard architecture.

#### PX-E1-IR-H02 | Checkpoint recovery may restore gate before selected passage identity is established
**Affected:** 02/T03–04, 07/T01–03. **Evidence:** READ-AUTHORITY B says checkpoint matches story, sequence, hash schema and canRespond:false; explicitly defers chosen passage identity to renderer. Section C generic `recoverResource(client,ref,capture,refetch)` clears latch from exact sequence-key observer result, without selected passage identity eligibility. Section D and 07/T01 require exact selected story/sequence/passage/hash before checkpoint projection/actions. Actual `story-historical-query.ts` keys by story/sequence and `history.tsx` selection is passage identity. **Consequence:** schema-valid wrong passage for same sequence can satisfy generic committed recovery and restore checkpoint gate before renderer rejects it; subsequent consumer admission could treat the barrier as recovered. A render-only negative is not proof that authority remained refused. **Required correction:** planner specify exact current selected passage eligibility for the checkpoint recovery evidence and commit decision, without adding new public query keys or changing selected architecture. Define how selection change during flight invalidates restoration; test wrong passage at correct sequence leaves gate refused, no fork, old selection completion no restore, then exact valid current recovery commits. Keep actual Query cancel/commit proof, ancestor and independent descendant rules. Do not turn schema-valid hash into independent cryptographic verification.

#### PX-E1-IR-H03 | Same-tick retries not guarded across all real command owners
**Affected:** 06/T01–02. **Evidence:** `use-resolution-command.ts` ~290–340 only initial submit uses synchronous pre-digest ref; ~343–370 `retryFrozen` reads intent and `mutation.isPending`. `use-control-command.ts::retryFrozen` and `use-preset-save.ts::save/retry` similarly use render-time pending. 06/T01 only says keep existing pre-digest lock; T02 requires no duplicate test but does not settle synchronous per-attempt algorithm. T03 explicitly defines the matching ref for campaign alone. **Consequence:** rapid retries or embedded preset saves before a rerender can launch multiple transports with the same envelope; a stale finally can release newer custody. Root resource token by itself cannot prevent concurrent dispatches under the same valid barrier. **Required correction:** specify per-owner synchronous attempt reservation for all affected submit/retry/save entry paths, exact existing frozen identity, release only matching attempt after all asynchronous effects, and retry eligibility. Include actual hooks/deferred tests for two same-tick calls, refusal during await, current retry after recovery and obsolete settlement versus newer attempt. Preserve independent settings/account ownership; no global command lock.

#### PX-E1-IR-H04 | Independent receipt settlement and post-refusal retry transition not fully specified
**Affected:** 06/T01–03, 09/T01/T03. **Evidence:** `use-resolution-command.ts` ~211–216 reads receipt and snapshot in Promise.all; snapshot 404 rejects the aggregate and can discard independently valid terminal receipt. `view.tsx` ~303–308 uses cached `story.resolution == null` to clear admitted envelope. Existing resolution retry eligibility checks awaiting_ack/blocked, control/campaign retry flags depend on completion. READ-AUTHORITY D and 06/T01 correctly prohibit stale writes/clears and permit independent terminal receipt, but no exact transition for an attempt that settles after refusal while callback is suppressed. **Consequence:** genuine terminal evidence can be lost or an ambiguous frozen command can remain submitting/nonretryable indefinitely after Check; conversely clearing merely from a recovered snapshot absent resolution can lose unresolved custody. **Required correction:** specify independent validated receipt processing even when companion GET refuses, exact receipt identity/digest/terminal predicates and what may clear; explicitly decide every refusal/stale completion disposition for admitted/uncertain command and fresh retry eligibility after committed GET. Preserve same envelope, no auto-resend or cancellation of server operation. Assign real tests for simultaneous terminal receipt + refused snapshot, stale higher-version success, refusal then recovery then deliberate same-ID retry, wrong/nonterminal receipt and stale cached snapshot. No future receipt protocol design or D09/PX-D06 implementation.

#### PX-E1-IR-H05 | Neutral refusal branch conflicts with controller and selection retention
**Affected:** 06/T02, 07/T01, 09/T01/T03. **Evidence:** `view.tsx::playFrameDetails` ~98–119 renders CampaignSettingsEditor inside existing frame; `campaign-settings.tsx` ~58–59 owns its own campaign/preset hooks. `history.tsx::StoryHistoryView` owns selected passage locally. 09/T01 says refusal renders neutral Check without story data/embedded settings, explicitly keeping only resolution/control and hoisted campaign hooks mounted. READ-AUTHORITY D says keep controller hooks mounted; 07/T01 says partial/error/refusal cannot clear selection. **Consequence:** returning a replacement neutral tree can unmount settings owner and Journal, lose frozen retry/envelope/selection, or tempt hidden unauthorized content retention. A mode CSS fix alone cannot preserve this state or stop stale callback admission. **Required correction:** specify precise component/controller lifetime under root refusal and recovery, and active-mode admission token ownership across parent/frame/Journal. Keep retained custody separate from any refused narrative rendering, preserving independent settings owner and same-story selection. Explicitly map actual hook and component props/write files; ensure current root/ancestor tokens and mode are checked at real invocation. Tests actual parent: freeze settings/preset and select historical passage, root 404, no story content or new admissions, late completion safely handled, exact fresh Check, retained eligible custody/selection; A→B resets and old completion cannot affect B. No cross-story persistence requirement.

#### PX-E1-IR-H06 | Within-Change API order and parent test write custody inconsistent
**Affected:** 06/T02–04, 09/T03. **Evidence:** 06/T02 changes `CampaignSettingsEditor` to pass verified viewer/story/root token and exercises real settings hook before T03 adds these inputs and the actual campaign mutation guard. T02 proof is immediate focused test. 06/T04 extracts `CampaignPlayContent` and `CampaignCommandFeedback`, 09/T01 consumes both; `resolution-double-submit.test.tsx` 48–49 mocks campaign module with only `CampaignPlay` and imports/renders actual PlayScene at ~234,271,293. 09/T03 runs this test but its named writes omit it; 06/T01 also runs it without write ownership. **Consequence:** T02 cannot meaningfully prove actual campaign gate before that API exists; final parent mock can lack required named exports. A paid child must either violate allowed writes/order or weaken the test. **Required correction:** reorder/split 06 so actual hook interface/guard precedes consumer and focused consumer test, keeping dependencies exact; explicitly assign existing resolution-double-submit test adaptation to one owner (natural 09/T03 after parent composition), preserve original admission assertions and real-gate test. Update task index, source map and proof commands, not broad test rewrite. Do not manufacture simultaneous writers.

#### PX-E1-IR-H07 | Built-browser real ready launch has no selected fixture construction route
**Affected:** 10/T01. **Evidence:** `tools/api-integration/test/helpers/app-integration.ts::withAppIntegration` ~96–134 can forward storytellerRuntime.documentStore into lab app; `apps/api/src/app.ts` ~173–200 constructs embedded launch seam according to authority config. `apps/game-authority/src/launch-put.ts` resolves required document store and can throw unavailable (~286). Existing `web-e1-qualification.integration.ts::startScriptedStory` ~846–913 builds a draft/open/start via scripted completion, not a launch operation or ready receipt. Real launch service fixture `apps/game-authority/test/wr07b-launch-put.integration.test.mjs` ~90–122 seeds specific grant/account/run and uses isolated LocalDocumentStore. JOINT-PROOF A and 10/T01 demand ready link behavior but say stop if fixture API/authority unavailable, leaving indispensable setup unresolved. **Consequence:** test author cannot construct a valid actual ready status with current specified helpers; list seeds, fabricated ready response or old draft/start are not proof of launch custody. **Required correction:** planner select exact provider-free embedded authority, owned DB/grant/account/run and local document store setup, config/env ownership, real launch operation/status sequence, cleanup including partial failure, and fixture owner/write paths. Establish explicit ready Open, modifier/new tab, pointer acknowledgement and no second PUT on actual built Next. Use existing fixture construction recipes where verified; no provider, worker or runtime activation of external resources. Owner runs only on authorized disposable target.

#### PX-E1-IR-H08 | Zero server detail fanout lacks an actual server-side discriminator
**Affected:** 10/T01; final P3 collection evidence. **Evidence:** JOINT-PROOF A uses browser request observation with actual server request observations 'where supported'. `withAppIntegration` returns captured output via webE1 mode, but this does not establish a precise counter covering Next server-side requests to API. Browser Playwright events observe browser-origin requests, including visible RSC/detail URLs, not arbitrary server-to-server reads. Actual `stories/page.tsx` SSR uses readNestJson; an accidental per-row SSR detail call would not necessarily produce browser detail traffic. **Consequence:** zero browser requests can falsely pass an end-to-end zero-detail-fetch claim; 150-row scenario needs actual server observation. **Required correction:** planner select exact existing server instrumentation or bounded test-only observation seam (name owner/write paths), request classification for list/detail/RSC and background traffic, reset/window and positive deliberate Open control, record counts/path classes not secrets. Assert no server detail requests as well as no speculative browser/RSC requests prior to Open; list pagination only. Preserve real authenticated route, no new production route or provider work. 05 construction remains independently eligible; final joint acceptance waits.

### Medium (3, deferred; do not block construction)

**PX-E1-IR-M01 | Durable negative evidence granularity.** 01/T02 calls for before/after row counts plus prior GET and store objects. Counts alone do not distinguish an in-place mutation. Durable owner: legacy guard Change proof and JOINT-PROOF C; add exact owned rejected-ID/related-record predicates or row snapshots and document-object identities where inexpensive. Trigger before actual disposable proof acceptance. Existing source insertion point is clear; do not broaden backend scope.

**PX-E1-IR-M02 | Competing Query flight diagnostic.** `use-story-live-updates.ts` invalidates snapshot on open/hints and visibility; actual Query default focus/reconnect and `story-snapshot-query.ts` polling remain. READ-AUTHORITY C includes current observer commit, exact flight evidence, cancellation and no SSE restore. Strengthen diagnostic to distinguish a concurrent ordinary/SSE-triggered GET or direct conflict GET from the explicit Check flight, including same-data structural sharing and synchronous W03 setQueryData event. Durable owner: exact read authority proof 02/T04, joint P3/P4. Trigger when implementing corrected 02 proof. If locked behavior disproves discriminator, stop and return to planner; no acceptance on ambiguous evidence. This is not a claim that unobserved upstream internals fail the proposed mechanism.

**PX-E1-IR-M03 | Collection background refresh/pagination interaction.** Actual infinite-query owners already page and dedup. Add focused case where focus/reconnect refresh coincides with a deliberate next-page action, preserving stable identity/cursor and avoiding needless cancelled/repeated requests. Durable owner: 05/T01 list-query tests, joint P1/P3 observation. Trigger on focused test authoring or later joint regression. No new cache family or redesign.

### Low (1, deferred)

**PX-E1-IR-L01 | Evidence vocabulary across source-only checkpoints.** Keep planned/author-only/source-checked/actual execution distinctly labeled; actual `wr07b-launch-put.integration.test.mjs::withDisposable` can diagnostic NOT-RUN and return on provisioning failure. Existing cards explicitly prohibit counting skip as PASS, so no new missing decision. Durable owner: 01 PROOF and 10/T03 receipt; report actual disposable prerequisite and body execution, not merely exit 0. Trigger at receipt preparation.

## 6. Validated dependency graph and legal dispatch

Declared DAG (arrows mean required accepted/joined predecessor):

```mermaid
graph TD
  C01[01 Legacy guard] --> C04[04 Creation]
  C03[03 Launch slot] --> C04
  C02[02 Read authority] --> C06[06 Command custody]
  C02 --> C07[07 Journal]
  C02 --> C09[09 Play composition]
  C06 --> C09
  C07 --> C09
  C08[08 Reader frame] --> C09
  C01 --> C10[10 Joint proof]
  C02 --> C10
  C03 --> C10
  C04 --> C10
  C05[05 Collection] --> C10
  C06 --> C10
  C07 --> C10
  C08 --> C10
  C09 --> C10
```

Independent declared roots: 01,02,03,05,08. Following this verdict only 03,05,08 are legal first Changes **after separate explicit commission**, actual target/branch guard and worktree/dirty-state verification. First dispatches: 03/T01 storage contract, 05/T01 list owners, 08/T01 safe paint. Their named writes are disjoint; their focused checks have no assigned shared runtime mutation. Coordinate resource cost and serialize joins; do not start all tasks within a Change in parallel. 04 is ready to dispatch T01 only after both 01 and 03 are corrected where necessary, commissioned, accepted and joined. 06/07 depend on accepted 02; they may form separate tracks after corrections and commission, but 09 is the integration owner of actual parent and must wait. 10 waits for all nine accepted/joined Changes; 10/T01 then T02 then coordinator T03. No source-only or proof-only bypass around any required predecessor.

Cross-Change custody: 04 owns actual creation route/form/status, 05 owns list route and canonical creation source-scan; 06 owns command hooks/offer UI, 07 owns history/fork, 08 owns frame/leaves/fixture, 09 owns actual PlayScene and private play page. 10 may extend 08 Storybook fixture only after 08 joins; both 10/T01 and T02 write same browser test sequentially. H06 explicitly corrects the omitted parent-test writer and intra-06 prerequisite. No other collision found in the declared named write sets. Existing local dirty worktrees and generated build output conflicts must be checked by actual coordinator before execution. Do not infer a clean local state.

Safety boundary: do not promote 02 alone, 06 alone, 07 alone or 09 alone to main or serve incomplete authorization boundary. Source-only isolated construction and intermediate joins on implementation/player-experience-renewal are legal under existing lifecycle; no deployment/runtime activation is implied. Whole scope acceptance requires 02+06+07+09 integrated, all corrections closed and joint P1–P6 actual evidence. No parallel route takeover from D08; if actual base diverges from frozen source, stop affected scope rather than reconcile by assumption.

## 7. Proof boundary and evidence limits

| Proof | Assigned custody | Current status / indispensable boundary |
|---|---|---|
| P1 | Honest Home/creation/reader/Journal and copy | NOT RUN. 04/05/07/08/09 construction; 10 actual private routes and truthful projections, no mandatory-character fiction. |
| P2 | Actual paint and semantic choices, no art | NOT RUN. 08/09 actual presentation and semantic identity; 10/T02 rendered fixture and real private page; neutral Journal. |
| P3 | Existing routes/commands/launch/fork and real prefetch | NOT RUN. 01/03/04/05/06/07/09 and 10/T01; real launch/status/ready link, route preservation, exact commands/fork, no speculative browser or server detail fanout. H01/H03/H06/H07/H08. |
| P4 | Owner/exact resource and durable refusal/receipt/late completion | NOT RUN. 01 actual service and public HTTP, 02 actual Query and W03, 03/04 slot and launch custody, 06/07/09 exact gate/receipt/fork and parent lifetime. H01–H06. |
| P5 | Accessible real layout/motion/focus | NOT RUN. 08/09 frame and 10/T02 actual rendered contrast/keyboard/viewport/motion/forced colors; separate owner visual/keyboard assessment. |
| P6 | Exact source/fixtures/import checks, branch receipts, deferred proof transfer | NOT RUN. 10/T03 coordinator/owner; no main cutover on incomplete acceptance. |

P1–P6 labels follow the explicit JOINT-PROOF C mapping; listed contributing Changes are reviewer cross-references, not replacements for normative acceptance criteria. Apply exact JOINT-PROOF and dossier criteria after corrections. Focused test commands remain those in actual cards, unless corrected for H06; 01 actual service test requires authorized disposable DB; direct client/controller proof is not public HTTP or durable side-effect proof. 10/T01 author/build: `pnpm --filter @offscreen/api-integration build`. T02 build: `pnpm --filter @offscreen/web storybook:build`; built private Next uses existing local-compat build/start. T03 owner runs exact corrected JOINT-PROOF C command set and records observed evidence, not assumed pass. Heavy tests and owner visual/keyboard assessment separate. No new dependencies, schema, public routes, worker start or provider calls to satisfy readiness.

Pinned manifest observed: React Query 5.107.1, Next 16.3.5, React 19.3.0, Storybook 10.6.7, Vitest 3.2.7. Installed dependency source, lock resolution on actual machine, local toolchain, browser/DB/fixture availability and real Query commit behavior were not inspected locally; all runtime claims remain unverified. Existing precise future proof is not itself a High finding. The actual installed Query cancellation, structural sharing, observer commit and old-write rejection must pass; if not, stop and bring exact evidence to planner, not change dependencies or invent alternate cache authority. The confirmed blockers above are missing selected mechanisms/contracts or ownership inconsistencies, not failures of unexecuted tests.

No execution observed: source tests NOT RUN; durable disposable service proof NOT RUN; built browser proof NOT RUN; Storybook rendering/accessibility proof NOT RUN; owner visual/keyboard acceptance NOT RUN; native C2 outstanding. No local repo verification beyond remote source. This pass does not claim exhaustive source coverage or discovery of every latent bug; it records all findings identified in inspected material. Retained census is supporting evidence, not a substitute for an actual checkout or runtime observation. Some source-map/proof material and governing standards were inspected in relevant portions, not independently re-enumerated line-by-line. If an indispensable unseen dependency arises during construction, stop affected task and return exact evidence. No new architecture design or unauthorized decision.

## 8. Inherited dispositions and separation

Carry existing architecture pass-02 dispositions without reopening them: M01 failed launch acknowledgement (client state, P3/P4, later D07/D09/PX-D06 settlement); M02 checkpoint hash schema only (Return/Journal and state proof); M03 initial SSR versus mounted recovery (client architecture and native C2); M04 neutral Journal (presentation P2/P5); M05 mandatory-character copy (play/navigation/entry); M06 route-level error lifetime (client architecture, actual A-error→B); M07 reading route economy (dossier front door); L01 undertaking OVERVIEW progress wording; L02 original consultation receipt unavailable (historical dossier). Refer to persisted OWNER-RATIFICATION for normative owners and exact proof IDs. No new severity escalation merely because inherited evidence is still pending.

FPC remains separate. D07 owns renewed full-range launch and retirement of the narrow legacy guard. D08 owns its selected authenticated API/Web integration boundary, D09/PX-D06 future receipt settlement. Native C2 qualification remains outstanding and separately owned. Unselected Player Experience successors PX-D02–D06 remain unselected; no deployment or live activation. Preserve authorization and historical/command identities, do not add general appearance/authoring/history features or new receipt protocol.

## 9. Required planner action and closure

Correct H01–H08 together in affected packets/shared contracts, task order, actual test ownership and joint proof setup. Do not reopen defended product architecture. Preserve ready independent roots and 04's dependency-gated readiness unless material source/contract drift changes them. A focused corrective readiness review should verify exact revised SHA and each High closure plus direct introduced regressions; no duplicate full committee required. Explicitly commission eligible Changes only after owner decision; record actual branch and accepted source receipts. Final integrated acceptance remains with owner/coordinator.

**Final SHA-bound disposition:** PARTIAL READY at `5bafaf4ba7d06cbac192cda4502c3b9c2fff2392`. 03/05/08 READY; 04 READY (dependency-gated); 01/02/06/07/09/10 PLANNER-BLOCKED. No Critical. 8 High, 3 Medium, 1 Low. All 31 actual checkpoints assessed. No tests executed or repository mutation performed. No authorization granted by this verdict.
