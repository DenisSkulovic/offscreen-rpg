# DWB-E3-01 | Independent readiness receipts

**Current disposition: READY** at `25766f59479945d956c98a2ad75d5c2e34252909` (pass 02, 2026-12-09); H01/H02/M01 resolved. Commission remains separate. Original receipts below preserved unchanged.

---

# DWB-E3-01 | Independent corrective readiness, pass 02

**Verdict: READY.** Critical 0; High 0; Medium 0 remaining within the corrective scope. H01, H02 and M01 resolved. Release for immediate implementation commission; readiness is not itself commission, activation, deployment or spending permission.

## Identity and evidence

- Repository: `DenisSkulovic/offscreen-rpg`; integration branch `main`; published HEAD and corrected candidate `25766f59479945d956c98a2ad75d5c2e34252909`, `docs(workbench): correct E3 readiness browser and worker boundaries`.
- Original reviewed candidate `5b39a1383584b4f1b11078e1353c942eaa5d068d`; refreshed packet source baseline `009a4b7d8a4cb6b62b72cda2b0c65c595b70767c`. Date 2026-12-09. Independent read-only reviewer.
- Corrective commit changes seven planning files: story-workbench group README and E3 CHANGE/TASKS/PROOF, W6-10 PROOF and W6-11 TASKS/PROOF. Compare with original candidate: seven commits ahead, with the original pass-01 receipt among the affected records. No affected harness/launcher source change in that comparison.
- Candidate blobs: E3 CHANGE `ff182a5753e578a455f90c4d880b1a7670984928`, PROOF `ef35c49355445cff7c917229fd12d71d3ec02ebc`; W6-10 PROOF `713ec1e36666d87cf7ea85b671669da5c0f1a0cf`; W6-11 PROOF `6064f2a7c558731bef0ce7e794f4f34dde05cc10`.
- Read current root instructions, ChatGPT adapter, review rules, architecture/readiness route, worksheet, persisted pass 01, actual corrective diff and affected current packet/proof records. W6-11 CHANGE explicitly COMMISSIONED for fixture/test authorship; E3 commission remains separate. No reopened design or repeated framework specimen.

## Corrective findings

| ID | Prior severity | Disposition | Evidence |
| --- | --- | --- | --- |
| H01 | High | RESOLVED in plan | W6-11 T01/T04 owns one existing harness, profile-specific entry/transport, real predeclared synthetic inspector users and funding, explicit TLS and teardown, ordinary release and positive local controls, N03/G03 shared receipt. |
| H02 | High | RESOLVED in plan | T05 explicitly unsets all three inherited inspection/preview keys before Worker role load; no preview projection; public and internal launcher witnesses assigned. |
| M01 | Medium | RESOLVED | T02 filter now names `@offscreen/story-workbench-web`; actual manifest declares `test: vitest run`. |

H01: `apps/web/e2e/support/stack.ts` currently builds/starts `main.js`, Next production and HTTP gateway, owns process and DB teardown; `producer-env.ts::serviceEnvs` builds explicit child env with guard preload and ordinary host alias. `next.config.ts` requires HTTPS loopback for development rewrite. `infra/development/host-identity.mjs::{setupIdentity,validateIdentity,derivedEnv,waitForApi}` supplies private leaf identity, separate role key/trust projection and bounded verified HTTPS readiness. The selected temporary directory/namespace is compatible with those helpers. Adapt void-success `waitForApi` to the existing boolean `ManagedProcess.ready` contract without weakening error handling. `fixtures/auth.ts::createSessions` already saves real generated users and mints cookies for the browser origin; `support/funding.ts::fundUser` claims preset account IDs with existing Usage operator commands. Split createUser/signInKnown, use actual TestUser.userId, fund exactly once before API startup and close the fixture DB. The new private state fields, global profile validation, build filter and profile-specific specs are explicit T01/T04 responsibilities. Preserve ordinary callers, guard preload and no provider keys, never use real owner state or production test hooks. `deployment-gating.spec.ts` currently treats timeout as a positive control on main.js; correction replaces that with successful local dev-main readiness and cleanup, then tests fixed release preflight refusal with either forbidden key including empty under forged development-poc. The API test is separately responsible for pre-import/no-connect witness. Release artifact absence still requires N01/N02. `access.spec.ts` positive fixmes are enabled only for actual metadata/embedded coverage; sensitive exact bodies, expense, revisions, preview and real revocation are not claimed from route fault simulation. W6-10 G02 native authority and audit witnesses remain mandatory. No second stack implementation.

H02: `scripts/dev-actions.sh::run_worker` presently loads role without clearing ambient values. `infra/development/config.mjs::playWorker` projects no preview authorization. `apps/worker/src/config/env.schema.ts` accepts inspector and preview publisher configuration in development-poc; T05 now prescribes explicit unset of `DEV_INSPECTORS`, `PREVIEW_REDIS_URL`, `PREVIEW_SUBSCRIBER_REDIS_URL` before role load, no projection from API role, no change to Worker source or capture. `infra/development/launcher.test.mjs::{withPlayWorker,appRun,mainKeys}` provides existing process key witnesses. Test both public clean re-exec and hostile internal action in owned fixture; no secret values in receipts; retain role keys, normal API/Web scrub and Admin isolation. Update existing API launcher stub to match planned dev-main entry as part of T05's existing launcher test adaptation. P03 explicitly consumes these witnesses. Preview stays held.

M01: `packages/web/story-workbench/package.json` name and test script inspected. Correct `pnpm --filter @offscreen/story-workbench-web test` in T02, no further action.

## Review dimensions

| Gate | Result | Diagnostic |
| --- | --- | --- |
| G0 | PASS | Exact published candidate and ratified authority; local custody unobserved, guard before dispatch. |
| G1 | PASS | Former H01/H02 source and caller omissions are mapped to actual symbols. Focused scope, not a new complete caller inventory. |
| G2 | PASS (reused) | No design change; original defense and pass-01 compatibility evidence retained. |
| G3 | PASS | Corrected T02/T03/T04/T05 and W6-11 T01/T04 are sufficiently determined for execution. |
| G4 | PASS | First dispatch T01, T02 behavior and T04 core after commission and custody check; W6-11 already commissioned fixture authorship proceeds under one custodian. |
| G5 | PASS | One harness owner, one sequential disposable stack at a time; T03 consumes T01/T02, T05 consumes T04; no unrelated W6-10 wait. |
| G6 | PASS for proof assignment | P03, N03, W6-10 G02/G03 and W6-11 G02 aligned; actual proof NOT RUN. |
| G7 | PASS (reused/affected delta checked) | No new Change/harness or duplicate run; revised test estimate +220–450 lines, shared work counted once; existing measured footprint and archival obligation retained. |

## Dispatch and proof ownership

| Task | Owner / dependency | Release |
| --- | --- | --- |
| E3 T01 | UI manifest/lock custodian | After commission, parallel |
| E3 T02 state | Workbench shared-view custody; T01 for final layout | After commission, parallel |
| E3 T04 core | API/INFRA custody; preflight negative in API tests | After commission, parallel |
| E3 T03 | T01/T02 exports; W6-11 owns browser specs | Dependency-gated source |
| E3 T05 | T04 entry names; DEV launcher/config custody | Dependency-gated source |
| W6-11 T01/T04 | Existing commissioned harness/spec custodian; E3 parent coordinates one joint N03/G02 receipt | Independent fixture authorship; execution after producer postconditions |
| W6-10 T05/T07 | Actual typed heartbeat, replay/queued authorization and audit | Existing authorized construction proceeds independently; proof before activation |

First implementation action: record READY and owner commission in existing front doors; verify actual local branch/worktree/dirty paths and shared-write custody; dispatch first source wave on `implementation/story-workbench` / `change/dwb-e3-01-embedded-workbench` under repository Git rules. No repeated architecture defense or full readiness review. Existing W6-10 scope remains independent. Actual sensitive-detail, exact-body and preview holds stay with their owning proofs; no preview publisher/subscriber grants, real owner data, paid provider calls or deployment.

Replaced code, placement, readability, documentation and archive obligations remain as pass 01; corrected footprint estimate and native proof priorities are appropriate. No material regression identified in affected diff and source seams. Ordinary source baseline and local development entry are intentionally distinct; ordinary browser control is not proof of final shipped image. No new material design decision or deferred finding identified in this corrective scope.

Evidence limits: GitHub source inspection only. No local worktree, dirty files or resource state inspected. No tests, builds, Docker image inspection, provider call or native application/browser qualification performed. All P01-P03/N01-N03 and relevant W6-10/W6-11 execution evidence remains NOT RUN here. No claim of whole-repository regression audit. Independent reviewer has read-only GitHub access. Persistence artifact delivered for local custodian to preserve pass 01 and record pass 02 in existing READINESS.md and reconcile current standing; no remote write or publication performed.

---

# DWB-E3-01 | Independent packet readiness, pass 01

**Verdict: PLANNER-BLOCKED (affected scope only).** Critical 0; High 2; Medium 1; Low 0. Ratified architecture remains closed. No implementation commission, deployment, preview activation or supplier spend authorized by this receipt.

## Identity

- Date: 2026-12-08; independent read-only reviewer, not packet author.
- Repository: `DenisSkulovic/offscreen-rpg`; published integration branch `main`; reviewed HEAD/candidate `5b39a1383584b4f1b11078e1353c942eaa5d068d` (`docs(workbench): ratify E3 and release readiness review`).
- Packet source baseline `3aa368fa751a2d75694070c6df266a2baf94709b`; proposed integration `implementation/story-workbench`, Change branch `change/dwb-e3-01-embedded-workbench`.
- Packet blobs: CHANGE `ec0817c44e4a23f25d8900a7fce95e7831253de0`; TASKS `929c37cbb92cbe6f019007bdff00034df76eee80`; PROOF `1f2954a2e83a98100351b1b6ab1d64a647e3be92`; group README `2aea7ad82467f6d8bda64667acd6a38ce5de133d`. W6-10 TASKS `10ae6c9b7c7af202fed16132f2da57ea437ff068`; PROOF `e9482792f82fa82cc3f15009f468dba301b7a704`.
- E3 defended at `f3906232293f444bbe3b204d263a75bb77eb2e2c`; current ratified dossier blob `6c7c47759ca289d1444298b662fc6c51e7fb9d6f`. Commission pending. Existing W6-10 commission retains its own boundaries.

## Evidence and limits

Read current AGENTS/CHATGPT/CLAUDE, root README, readiness manual, review policy, architecture laws, worksheet, packet/group and affected E3/W6-10 records. Inspected candidate-bound source:

- Web: `apps/web/next.config.ts`, `tsconfig.json`, `package.json`, `app/globals.css`, both story pages and dev story page; `packages/web/stories/src/screens/launch-status-screen.tsx`, `use-launch-status.ts`, `components/launch-status.tsx`; Workbench screen, query key/options, SSE hook, index, manifest and MSW test; design-system manifest and ScrollArea; inspection DTO. Existing Next 16.3.5 / React 19.3.0 / TS 5.9.3 pins match the recorded mechanism evidence. Proposed `react-resizable-panels@4.27.1` exact pin is a construction postcondition, not an installed or executed dependency. No alternative framework selection required.
- API: `app.module.ts` (`buildAppModule`), `app.ts` (`createApp`), `server.ts` (`run`), `start-api.ts`, `main.ts`, `admin-dev-main.ts`, `bootstrap/story-runtime.ts`, env schema, `DevStoriesModule.register`, `DevEventsController.messages`, package/tsconfig and Dockerfile. Existing dev-stories HTTP tests, library fixture and admin startup tests. Logger forwarding is real and explicitly preserved. Existing Nest 12.0.3 pins match recorded evidence. Native module callback and explicit compiler roots are proportionate; full image currently copies `/app`, so the planned image pruning is indispensable, not redundant.
- Launcher: `infra/development/config.mjs` `readRole`, `readPrivateNamed`, `emit`, `playShared`, `playApi`, `playWorker`; `scripts/dev-actions.sh` `load_role`, `api-start|api-watch`, `web`, `run_worker`; Worker env schema and Story Play Redis composition. Role projection uses exact key sets, existing derived identity and TLS.
- W6-10: `inspection/{config,audit,events}.ts`, `inspection/live/stream.ts` `replay/pull/heartbeat`, diagnostic tables, dev controller, W6-10 tasks/proof. Source confirms metadata-only DTO and audited HTTP reads, replay-page audit omission and queued delivery without fresh check, 15-second heartbeat and comment-only SSE mapping.
- Browser callers: `apps/web/e2e/support/{stack,producer-env,funding}.ts`, `fixtures/{auth,test,first-story}.ts`, `workbench/{access,deployment-gating}.spec.ts`. Known existing synthetic funding support makes some old blocker comments stale. The fixture still cannot generate the positive inspector profile as written.

No local checkout or dirty paths visible; repository-wide connector code search returned no matches and does not establish a complete caller inventory. Actual test execution, installation, Docker/Next build, original local native specimens and live resource state NOT RUN/NOT INSPECTED. Reuse recorded mechanism evidence, do not claim final application qualification. Known blocking contradictions suffice for this negative verdict; no claim that uninspected callers pass. Refresh affected source and custody before dispatch.

## Findings

### DWB-E3-01-H01 | High | T03/T04/N03: stale positive browser harness and entry callers

`apps/web/e2e/support/stack.ts:232-235,269-280` launches API `dist/src/main.js` and Web `next start`. `producer-env.ts` creates a production Web environment and an HTTP service alias, not the HTTPS loopback origin required by `next dev` in current `next.config.ts`. `fixtures/auth.ts` creates randomly minted users after stack startup; `workbench/access.spec.ts` explicitly marks positive inspector cases fixme. `deployment-gating.spec.ts:51-85` starts `main.js` and expects a positive development-poc control with DEV_INSPECTORS to keep running. The selected E3 release entry must refuse those flags, and production Web must not contain the route or panels. The assigned N03 proof and old positive controls therefore cannot establish required native behavior as written. A general instruction to modify corresponding tests leaves actual support/fixture decisions and custody to the executor.

Required planner correction: map `support/{stack,producer-env}.ts`, `fixtures/auth.ts`, affected workbench specs and any needed harness state/identity/TLS fixtures to explicit owners. Use the existing disposable stack and funding support (`support/funding.ts::fundUser`), with a known synthetic inspector identity established before API startup, local `dev-main.js`, opt-in `next dev` with valid loopback HTTPS API rewrite and the same browser origin/auth boundary; do not enable preview or use owner data. Decide the concrete setup and cleanup route (including resource and TLS custody) and how the predeclared identity obtains the real fixture session and funding. Keep ordinary release path and refusal tests separate; update positive control to local entry and explicitly test release entry even under forged development-poc. Align the expected failure witness with the chosen preflight and prove it occurs before connection attempts. Replace only metadata/embedded fixmes that this profile can actually establish; exact content and preview cases stay held. Assign N03 and W6-10/W6-11 shared harness ownership, avoid duplicate builds or resource contention. This is an affected proof/caller correction, not an architecture change; independent T01/T02 state source and W6 transport construction need not wait on browser execution.

### DWB-E3-01-H02 | High | T05: inherited Worker preview variables

`scripts/dev-actions.sh::run_worker` calls `load_role worker` without clearing inherited environment. `config.mjs::playWorker` projects no preview authorization. `apps/worker/src/config/env.schema.ts` accepts `DEV_INSPECTORS` and `PREVIEW_REDIS_URL` in development-poc, with distinct Redis user; `roles/story-play.ts` creates preview Redis when configured. T05 only unsets the API variables. Thus inherited Worker preview config can reach a local Worker despite the packet's explicit preview-disabled guarantee. A distinct Redis username is not evidence that the held ACL/disclosure gate has been satisfied.

Required correction: in the existing launcher, before `load_role worker`, clear inherited `DEV_INSPECTORS` and `PREVIEW_REDIS_URL` (also keep API subscriber flag out of the Worker projection); keep role projection without preview credentials and preserve current Worker behavior/source. Add a launcher test with hostile inherited variables proving neither inspector nor preview credential reaches the Worker, without printing values. Check ordinary/local Admin paths and existing API/Web scrubbing. No preview provisioning or capture-policy change. W6-10 preview hold remains. T05 is not ready as a whole; no unrelated task waits on it except the affected qualification/activation boundary.

### DWB-E3-01-M01 | Medium | T02 focused command

`TASKS.md` says `pnpm --filter @offscreen/story-workbench test`, but `packages/web/story-workbench/package.json` names `@offscreen/story-workbench-web`. A no-match filter can provide no meaningful evidence. Parent P01 calls for actual package scripts, so this is not independently blocking. Reconcile T02 to `pnpm --filter @offscreen/story-workbench-web test` before execution; packet-local disposition, no separate review cycle.

## Review dimensions

| Gate | Result | Diagnostic |
| --- | --- | --- |
| G0 | PASS | Published candidate, recorded design authority, proposed branch and pending commission verified; local worktrees/dirty state unobserved and dispatch guard required. |
| G1 | FAIL | H01 identifies actual incompatible browser callers; H02 identifies inherited environment not mapped. Full code-search inventory unavailable. |
| G2 | PASS | Selected native mechanism and source compatibility remain determined; no new package architecture, authority or business decision. H02 is a launcher implementation omission, not architecture. |
| G3 | FAIL | T03/T04/N03 fixture ownership and T05 environment scrub incomplete. T01/T02 source anchors support bounded implementation, subject to candidate refresh. |
| G4 | FAIL | Complete Change not ready for commission; affected correction needed. First safe potential dispatch remains T01, T02 state, T04 core registration after scoped authority. |
| G5 | PASS | Real edges T01→T02 layout, T01/T02→T03, T04→T05; shared manifest/lock, Workbench views and API tests serialized. Existing W6-10 stream and metadata authorship are independent; H01 requires harness resource ownership to be explicit. |
| G6 | FAIL | P01–P03 and N01/N02 appropriately distinguish source and actual artifact evidence, but N03 positive profile is not mapped. W6-10 replay and metadata native proof is retained, no hold waiver. |
| G7 | PASS | One outcome and five bounded tasks; existing package/launcher, no extra framework. Parent batches expensive tests and measures footprint. Archive through existing Change lifecycle after actual acceptance. |

## Dispatch and owner checks

| Task | Actual anchors | Dependencies / custody | Disposition |
| --- | --- | --- | --- |
| T01 | design-system manifest/index/ScrollArea | UI lockfile custodian; exact pin, keyboard/ref tests | Construction plan supported; independent after commission |
| T02 | Workbench screen, query options, SSE hook, inspection DTO | T01 for final layout; W6-10 shared views serialized; typed heartbeat plus replay/queued authority proof for activation | State authorship supported; metadata-only; no sensitive or preview activation |
| T03 | Now/launch pages, LaunchStatusScreen, next config, tsconfig | T01/T02 exports; Web artifact proof | Core host source determined; H01 blocks complete task/proof mapping |
| T04 | app.module/app/server/start-api/main/admin entry, DevStoriesModule, Docker | API/INFRA custody; shared W6 HTTP tests serialized; retain logger injection | Core native registration and release source determined; H01 affected caller/proof mapping |
| T05 | readRole/emit/playApi/playWorker, launcher | T04 names; DEV custody; config/launcher tests | H02 correction required |

Replacement: delete redundant standalone-only layout and static dev module import; preserve deep-link as selected dev route; no old API release dist/source in shipped image. Footprint: planned +250–500/-50–150 product/config, +120–250 tests, +100–180 docs, excluding W6-10; likely underestimate of browser fixture adaptation, measure actual delta with existing tool, not an arbitrary quota. Placement/readability: native design-system primitive, Workbench-owned diagnostic state, thin Web adapters, local Nest registration and current launcher; no duplicate feature, drag engine or package. Tests: prioritize actual positive authorized center and negative release/identity/preview/financial mutation boundaries. Parallelism: T01/T02 state/T04 core disjoint, T03/T05 after their source dependencies; no competing writes or test stacks. Docs: existing app/infra runbooks and group/design records; preserve defense M01/L01 as already owned. Closure: group/catalog/status reconciliation and ordinary archive after accepted result, no extra gate. Existing standalone layout, old release import/compile path, and stale browser fixture assumptions are observed replacement targets; no unrelated retirement hunt.

## W6-10 affected transport and metadata disposition

The existing commission can continue independently on the frozen metadata DTO and actual domain stream. `openDevStream` replay currently changes shared backlog/cursor inside the transaction, later replay lacks page audit, and `pull` yields queued rows directly. Current controller maps heartbeat to a comment, invisible to typed EventSource listeners. The corrected W6-10 task requires local page/cursor preparation, authorization and bounded audit in one transaction, postcommit publication only, fresh session/designation before each queued private frame and close/clear on refusal; retain closed-state check after awaited authorization, preserve cursor and caps. Typed heartbeat repeats the last timeline cursor; no advance. This is a sufficiently determined construction correction against existing `recordAccess` (action and object are bounded text, no migration required). Existing positive/negative audit, revocation and heartbeat witnesses remain indispensable before activation. Correct actual test callers under named shared custody. W6-10 T07 metadata, designation/launch replay and authority/audit witnesses are independent of exact body-read and preview qualification; use current disposable resources. The broader G02 and W6-11 acceptance remains pending. E3's shell can be authored against current metadata; no activation claim before transport corrections and their focused proof. RH-04/H02 exact served evidence and sensitive detail, erasure/withdrawal and preview ACL/capture holds are neither waived nor propagated to unrelated source authorship. No new supplier call or grant.

## Disposition

PLANNER-BLOCKED for complete E3 packet commission. First action: persist this candidate-bound receipt unchanged, planner corrects H01/H02 in current packet/group/proof and affected W6-10/W6-11 mapping; correct M01 without extra process. Focused confirmation only of the corrected findings, actual affected caller/fixture/launcher maps, dependencies and proof. Release upon satisfactory confirmation without another design or full readiness review. T01/T02 state/T04 core are technically independent; no dispatch authorization is granted here. Existing commissioned W6-10 work proceeds within its exact authority, with preview and detail holds retained. Read-only reviewer; no repository write, test, build or local resource operation performed. Persistence pending local custodian. No new architecture decision made.
