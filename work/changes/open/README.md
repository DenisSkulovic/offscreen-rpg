# Open Changes | current sprint / execution horizon

**Development pause (owner direction 2026-12-07):** all construction except this consolidation is paused while the owner and ChatGPT run the Story Play package-architecture review. `QUEUE.md` stays `Current work: none`. No new commissions follow from the frozen baseline alone.

**Frozen engineering baseline (2026-12-07):** `main` `3876988b4a767c11478beff15d44ed5ff8e8a66a` publishes Wave VI checkpoints, craftsmanship joins through WORKER-CRAFT-01, WEB-SESSION-01 and the WVW-R02 retrieval correction (selective merge, not wholesale domain-wave-v). Native qualification, activation and architectural acceptance remain open on their existing owners.

**Construction visibility on main (owner direction 2026-12-07):** commissioned, partly built source from Wave VI, WVW-R02, UI-D01, GRAF-D01 and MONO-D01-07 is on main for inspection. It is nonfinal: no Change is Done, no gate is released, and nothing is accepted or activated by it. The lane branches and registers remain the execution authority. [Sources, failures and carried defect](../../sessions/entries/2026-12-07/repo--construction-visibility-checkpoint--9f1d135a0bd2405ba09ead85032a849c.md).

**Wave III portfolio (2026-12-04):** [handoff](../../designs/committee/foundation-wave-iii/portfolio-handoff.md) to one independent committee; serial construction schedule and shared custody there.

**USG-D01:** [construction group](usage/README.md), [USG-D01-01](../archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md) Done at source scope on `implementation/usage`; native SQL G03/G04 NOT RUN. Native/funded proof held.

**LLM-D01:** [construction group](llm-execution/README.md), complete generation owner-ratified at `e2c486663` (option A); streaming amended for LLM-PF-H01 (native low-memory stream), focused review REVISE→doc fixes applied, owner ratification/commission of streaming pending; LLM-D01-01 PROPOSED-DRAFT.

**DEV-D01 E2:** [construction group](development-platform-services/README.md), accepted architecture; DEV-D01-04 Done at source scope on `implementation/development-platform-services` (native two-checkout proof NOT RUN); DEV-D01-05 Redis and -07 Temporal proposed, -06 object store proposed and evidence-gated (C-G01); all at portfolio committee. No direct-main exception, commission, consumer binding, live or deployment activation.

**ENT-D01:** [ENT-D01-01](../archive/2026-12/other/2026-12-04--ent-d01-01-pure-eligibility/CHANGE.md), Done at source scope (`implementation/entitlements`); no native/consumer proof assigned. AUTHZ source-free; operation-grants and funded integration held.

**UI-D01:** [construction group](ui-foundation/README.md), E1 source on main, bounded G04/G05 recorded. E2 owner-ratified; UI-D01-02–05 and 06 source including M03/T12 on main as a nonfinal checkpoint, 06 and the Design open, P1–P4 acceptance incomplete; P5 separate. No direct-main Change exception; G06 held.

**WEB-CRAFT-01:** [compact Change](web-craft-01/CHANGE.md), commissioned 2026-12-07 from `origin/main` `eca77533e`. Registers Story Workbench in the host Tailwind sources and reconciles the current web conventions. P5 consumer migration held. Owner directed the `main` join; independent focused review was not performed. Not qualified or architecturally accepted.

**WEB-HTTP-01:** [compact Change](web-http-01/CHANGE.md), commissioned 2026-12-07 from `origin/main` `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`. One shared native JSON transport for Stories, Library, Story Play and Story Workbench. Owner directed the `main` join; independent focused review was not performed. Next production build passed on `change/web-session-01`. Not qualified or architecturally accepted.

**WEB-SESSION-01:** [compact Change](web-session-01/CHANGE.md), commissioned 2026-12-07 from local `main` `64049eaeb`. Session fence, native read ordering, readable recovery pointers and a proven `command_not_admitted`. Source on `main` after independent review; acceptance pending.

**WEB-CRAFT-02:** [compact Change](web-craft-02/CHANGE.md), commissioned 2026-12-07 from `main` `c333f679e`. Clarifies launch selection, uses the host alias in route files, and stops Story Play command mutations from replaying on reconnect. Source on `main` with WEB-SESSION-01; acceptance pending. Not qualified or architecturally accepted.

**API-CRAFT-01:** [compact Change](api-craft-01/CHANGE.md), commissioned 2026-12-07 from local `main` `64049eaebd542b29d9a2c2808f1c6791e96c2e61`. Behavior-preserving Nest provider renames and `apps/api` README/stack-server reconciliation. Owner directed the `main` join; independent focused review was not performed. Not qualified or architecturally accepted.

**WORKER-CRAFT-01:** [compact Change](worker-craft-01/CHANGE.md), commissioned 2026-12-07 from local `main` `0a50790a5efc28fa12c3a0ea509eb739eea02e35`. Behavior-preserving extraction of Temporal hosting into `apps/worker/src/transports/temporal.ts`. Owner directed the `main` join; independent focused review was not performed. W6-07 native Worker qualification (T06/T07) still owed. Not qualified or architecturally accepted.

**MONO-D01:** [register](monorepo-engineering/README.md). -01 to -08 are source-complete and archived; -07 is on main as a non-final source checkpoint. Joint acceptance is outstanding.



**WIKI-D01 (2026-12-04):** archived; [group](../archive/2026-12/other/knowledge-architecture/README.md), both Changes Done at source scope.


**Foundation Wave II direct-main exception (owner commission 2026-12-04):** OBJ-D01-01, CACHE-D01-01, AI-D01-01, DOC-D01-01, WIKI-D01-01/-02 and MONO-D01-01/-02 were constructed by serialized coherent commits pushed directly to `main`, superseding branch-per-Change and Design-branch integration for these scopes only; no branches or worktrees were created. OBJ, CACHE, AI and DOC are archived ([catalog](../README.md)); native, funded, activation and production qualification remain NOT RUN. The exception does not extend to other work.

**Foundation batch status (2026-12-04, main):** source-complete: DB-D01, OBS-D01, API-D01, WEB-D01 (H4 minimal fixture; legacy `web-e1-artifact-*` retirement deferred), AUTHN-D01 (Better Auth 1.7.5; 1.7.29 upgrade, provider-deadline fix and `onAPIError.throw` deferred), WRK-D01, TMP-D01, DEV-D01 (host dev; legacy Tilt/stack refused, recovery commands kept), INFRA-D01 (native chart, two Dockerfiles, deploy runbook). All native proof (Docker, Helm install, kind/CNPG, migration, OAuth, DB-backed tests, revocation/transaction proof) is NOT RUN. Known failing offline tests, baseline-equal: ~90 stale `tools/dev-environments` tests, 2 INF-MOVE-MAP atlas tests, one object-storage case in `check-lab-manifests`. Open: owner decision on legacy clusters/images/data, then delete `tools/dev-environments`, `infra/images/{development,distribution}`; reconcile `local-development.md`; dev API port fixed at 3001.

**Foundation construction on `main` (owner decision 2026-12-04):** for the nine-Design foundation batch (DB-D01, OBS-D01, AUTHN-D01, API-D01, WEB-D01, DEV-D01, INFRA-D01, WRK-D01, TMP-D01) the owner authorized a temporary simplification: the `implementation/*` branches were merged into `main` (620c905df), and the remaining construction is done sequentially directly on `main` with coherent commits pushed to `origin/main`. No Design branches, Change branches or linked worktrees are required for this batch, and routine approvals are not requested. This supersedes branch-per-Change and final Design integration policy for this batch only. Construction-first verification: cheap relevant checks at boundaries; one bounded repair attempt for a stubborn nonessential check, then record the failure and obligation and continue; native qualification, recovery, performance and production hardening stay deferred; source completion is not operational acceptance. Safety (authn/authz, privacy, financial, migration, data integrity) is not relaxed; no paid calls, destructive database operations or production activation.

**Foundation renewal convergence (2026-12-03, from main `0bd05d4e3`):** nine foundation designs (WEB, API, WRK, TMP, AUTHN, OBS, DB, INFRA, DEV) reconciled after [committee pass 02](../../designs/committee/foundation-renewal/pass-02.md). Active proposals are the Change records above plus the DB, INFRA, DEV, AUTHN and OBS dossiers; withdrawn TMP-01/02/03, WRK-02/03, API R1-02/R1-03 and WEB H1/H3 records are history, not dispatch. Dependency order (no commission implied): (1) in parallel: DB runtime, API R1-01, WEB H2, INFRA chart/Collector, retirement R1 (smoke runner with the DB inference suite, atomic), R3 (WRK-01 with INFRA/DEV worker-binding closure) and R5 per [DB CONSUMERS §3a](../../designs/archive/database-foundation-renewal/CONSUMERS.md#3a-converged-retirement-join-order-corrected-2026-12-03-tracked-census-at-aee84903a); (2) R2 AGT harness, then R4 temporal-runtime deletion; R6 paid path and custody and R7 only after the inactive-custody verification gate; (3) AUTHN A1 (with API A1-01 and WEB A1) after R1-01 and H2, sole writer of schema registry, identity-interface/terminal schema retirement and `packages/web/*` activation; (4) OBS O1 after R1-01 and H2; (5) DEV cutover (sole Tiltfile/dev-tooling writer; API R1-01 sole `dev` script writer; INFRA sole dev Dockerfile/chart writer); (6) INFRA release path (N → N+1 on one owned database) after A1. Single writers: `pnpm-lock.yaml` regenerated by the custodian inside every join, `tools/verification/package.json` DB custodian, chart/Dockerfiles INFRA, Tiltfile DEV. Genuine gates unchanged: construction commission, native process/Helm/capacity proof; none are architecture blockers.

**Application foundation batch commission (owner, 2026-12-03, main `b06bf0574`):** owner ratified the independently supported application architecture of WEB-D01, API-D01, WRK-D01, TMP-D01, AUTHN-D01, DB-D01 and OBS-D01 (supported application targets only; not superseded infrastructure contracts, INFRA-D01/DEV-D01 or unresolved activation evidence) and commissioned their bounded source construction as one named multi-Design batch, subject to readiness, dependency, ownership, custody and proof gates. Targets: `implementation/<design-slug>` per Design, created from verified main; Change joins to those targets; no merge to main without Design-level acceptance. INFRA-D01, DEV-D01 and platform simplification belong to another agent and are not touched. Held: db-operations and paid-path/custody retirement until protected-state gates pass; identity exports stay while consumers import them. No live deployment, OAuth, paid call, destructive DB operation or protected-state mutation. Batch progress: [batch record](../../sessions/README.md) entries and each Design register.

**INFRA-D01 / DEV-D01 first construction wave:** [deployment register](../archive/2026-12/application-deployment/REGISTER.md) and [development register](../archive/2026-12/development-environments/REGISTER.md). Owner-ratified target at `65840316`, promoted at `dc7a29ca`; two independent proposed source-only configuration packets, remaining cutover/closure planning held as explicitly recorded. R3 atomic application-batch convergence remains a coordination and source-census gate; no commission, branch creation, native operation or queue change.

**API-D01:** [proposed construction scope group](../archive/2026-12/api/REGISTER.md). Seven pre-ratification Change boundaries; no Ready status, construction packet, commission, selection or live authorization.

**TMP-D01 / WRK-D01:** [Temporal runtime](../archive/2026-12/temporal-runtime/REGISTER.md) and [Worker pod](../archive/2026-12/worker-pod/REGISTER.md) proposed batch registers; owner cross-design reconciliation, independent readiness and commission pending. Held consumer/telemetry/registration scopes are not dispatchable. No queue or live permission change.

**WEB-D01 E1:** [consolidated construction register](../archive/2026-12/web/REGISTER.md). H2/A1/H4/O1 proposed or held; H1/H3D/H3E superseded. No commission, selection or live authorization.

**D07/D09 playable campaign integration E1:** [register](playable-campaign-integration/README.md), compact framing 01 READY, fixed route grammar 02 PROPOSED; remaining source/physical gates held; no commission.

**Durable Story Execution E1:** [construction batch](durable-story-execution/README.md), owner-ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. Pass 03: 16/16 READY (01/02 roots, 03–16 dependency-gated) at `410edccc8b91853f9cc0c6ca9bf1a350bc57abae`. No commission, queue change or live authorization; A1–A8 NOT RUN.

**Authenticated API & Web Integration E1 (D08):** archived at bounded inactive source scope, 2026-12-02, `3786ec56b6f54bed48a22947154a4a9d0861aa51`. 12 Changes / 37 cards plus three corrective Changes / 12 cards, the R02 continuation and both D08-SA-H01 corrections joined; [retired register](../../designs/archive/authenticated-api-web-integration/implementation-record/README.md), [acceptance](../../designs/archive/authenticated-api-web-integration/ACCEPTANCE.md), [permanent proof](../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1). Native NOT RUN; no active batch or live permission.

**Inference Foundation E1:** [IF-E1-01–16](inference-foundation/README.md); owner-ratified at `54718c9bf7fd12dec1b4ce768d927915d4f03d19`, DEFENDED pass 02. Commissioned 2026-11-30 onto `implementation/inference-foundation`. IF-E1-01 through IF-E1-16 source Done; joint proof NOT RUN. Remaining Changes stay in the open group. No live operation or queue change.

**Whole-wiki integration E5:** closed 2026-11-30 at `24c180ca5b9dd807727090b1068c55854305a83c`; PWR-E5-01–03 are [archived](../archive/2026-11/README.md) and the Design is in [the Design archive](../../designs/archive/whole-wiki-integration/README.md). No queue change.

**Document Versioning Foundation E1:** Done; all four Changes archived, owner-accepted at bounded component scope. [Retired register](../../designs/archive/document-versioning-foundation/implementation-record/README.md); [qualification evidence](../../../evidence/runs/2026-11-30-document-versioning-e1.md). No new commission or queue change.

**API Foundation E1:** [API-E1-01–18](../../designs/archive/api-foundation/implementation-record/README.md); owner-ratified at `52fafa61558bc6b85077da0c174498f07ce59ace`, DEFENDED pass 02 persisted. All 18 READY (56 tasks) at `91c269948179acb7f0932783bd9ca1c4741ff10b`, independent pass 03; DER and native proof gates as recorded. No commission, live mutation or queue change.

**Developer Environment Reliability E1:** archived. [Implementation record](../../designs/archive/developer-environment-reliability/implementation-record/README.md). The open group is retired; native qualification is the deferred [TASK-WR-NATIVE](../../tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md); DER-E1-05 stays deferred planner-held.

**Next.js Foundation E1:** [NEXT-E1](../../designs/archive/nextjs-foundation/implementation-record/README.md) archived at bounded source scope 2026-11-30 (`ab4cff1c6093994d655ea2a7e82ad5fa9c7d5ad7`); native qualification deferred to the [permanent proof owner](../../../docs/technical/platform/verification-programmes.md#nextjs-foundation-e1-deferred-native-qualification). No commission, live mutation or queue change.



**Storyteller and Player Experience Refoundation E3:** archived. [Group](../archive/2026-11/other/storyteller-and-player-experience-refoundation/README.md). The open group is retired.

**Worker Runtime E1:** archived. [Implementation record](../../designs/archive/worker-runtime/implementation-record/README.md). The open group is retired; native qualification is the deferred [TASK-WR-NATIVE](../../tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md).

**Gameplay Knowledge Refoundation E2:** archived. [Group](../archive/2026-11/other/gameplay-knowledge-refoundation/README.md). The open group is retired.

**Database Foundation E1:** [DBF-E1-01–04 runtime/lifecycle batch](../../designs/archive/database-foundation/implementation-record/README.md); all four constructed and archived on `implementation/database-foundation`; joint source rebuild and bounded native PostgreSQL component proof passed at `746115b614e017df76490c5bfe47fbf5a4c0e118`; staged scope integrated into main; wider joint acceptance pending. G1 technical PASS at `ca70eeb6fc3062efbea6f7a55b84cb26ed020d94`; 100-connection baseline source PASS at `8595b3317af25d280cb50378418415d715bd0406`. G2 credential authority, occupied maintenance and wider VER04 qualification remain open; no full E1 acceptance. No live authorization or queue change.

**Product and Wiki Refoundation E1** is archived: [dossier](https://github.com/DenisSkulovic/offscreen-rpg/blob/89a7405f2576ac504b2eeb5f32d93d7bc257de69/work/designs/archive/product-and-wiki-refoundation/README.md) and [retired register](https://github.com/DenisSkulovic/offscreen-rpg/blob/89a7405f2576ac504b2eeb5f32d93d7bc257de69/work/designs/archive/product-and-wiki-refoundation/implementation-record/README.md). Editorial and scoped navigation acceptance PASS (documentation only). The [Durable Execution](../../designs/archive/durable-execution/implementation-record/README.md) group is closed and its register retired (native qualification PASS 2026-11-29); [Observability E2](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c82c257dc98825e320a3acf6f45123fbff162d1/work/designs/archive/observability-infrastructure-visibility/implementation-record/README.md) is closed. Native platform foundation Changes remain archived; residual qualification and cutover gates stay with permanent owners. No queue change or new commission.

**Documentation renewal E1:** [product](https://github.com/DenisSkulovic/offscreen-rpg/blob/582deb7cfac7d3ace3e6b8207ed27c692aa426a1/work/designs/archive/product-documentation-renewal/README.md) and [technical](https://github.com/DenisSkulovic/offscreen-rpg/blob/bb91d0a9da25d374ce565582639ddc91101281b3/work/designs/archive/technical-documentation-renewal/implementation-record/README.md) — both owner-accepted. Technical: TD01–TD08 and TD10 archived, technical joint semantic acceptance PASS (see the retired group's [implementation record](https://github.com/DenisSkulovic/offscreen-rpg/blob/bb91d0a9da25d374ce565582639ddc91101281b3/work/designs/archive/technical-documentation-renewal/implementation-record/README.md)); TD09 protected no-op. Product: PD01–PD07 archived and product joint semantic acceptance PASS (see the retired group's [implementation record](https://github.com/DenisSkulovic/offscreen-rpg/blob/582deb7cfac7d3ace3e6b8207ed27c692aa426a1/work/designs/archive/product-documentation-renewal/implementation-record/README.md)). Runtime, native and live qualification NOT RUN; no queue change.

## Database platform redesign

[Ten prepared Change packets](../README.md#database-platform-redesign) · [Dependency DAG and ownership](../../undertakings/archive/storyteller-workshop/DB-PARALLEL.md). DB01–DB09 are Done source-only and archived. DB10 source scope Done and archived; outstanding live SQL proof transferred to VER04. All new Changes branch from and join main. No further planner promotion for dependency-gated successors. Check predecessor source receipts and active ownership before dispatch. VER04 live SQL proof requires explicit disposable permission. No global queue change.

**Final-wave conditional commission (2026-11-24):** Owner commissioned DO06 and DO07 now. DO06 may execute after DO05 integrates (DO03 already integrated); DO04 need not land first. DO07 may execute only after all six extractions integrate and no live residual module remains. Each assigned parent checks predecessor receipts and exact source/export postconditions on latest undertaking HEAD before editing; if they pass, no further planner release or approval is needed. Genuine semantic contradictions remain stop conditions. Coordinate joins with DO04 wave B custodian while active; otherwise the sole remaining parent owns its join. No global queue change, no new proof or completion credit.

## Cache platform parallel waves

[Full catalog](../README.md#cache-platform-redesign) · [Frozen contracts and ownership](../../undertakings/archive/storyteller-workshop/CACHE-PARALLEL.md). All eight owner-commissioned; DO07 and Documents predecessors verified. CACHE01, CACHE02, CACHE03, CACHE05, CACHE06A, and CACHE06B are Done source-only. CACHE04 source is joined and its SQL suite remains NOT-RUN. CACHE07 source harness is implemented; live proof remains NOT-RUN until explicit disposable local Docker Redis authorization. No further release required when gates pass. No queue change.

## Near-term domain ownership sequence (2026-11-24)

**Wave B release (2026-11-24):** DO01–DO05 integrated source-only. DO04 was the wave B custodian. Wave B is joined. Separate linked worktrees, local lockfiles, no independent undertaking pushes. Shared files: residual contracts manifest, lockfile, ESLint config, graph rules and shared docs; merge by owned keys/rules, regenerate lockfile and run combined affected proofs. No mapped direct consumer file overlap. DO05 must remove its two remaining Storyteller old imports and manifest dependency before adding the transitional reverse edge from residual evaluation. DO04 owns private protocol guard; DO05 owns narrow residual evaluation exception. DO06 and DO07 are integrated source-only. The contracts workspace is removed. No cluster, provider, DB mutation, Documents or CACHE scope.

| Change | Dependency | Status |
| --- | --- | --- |
| [DO01 Cache port](../archive/2026-11/platform-operations/2026-11-24--do01-cache-port/CHANGE.md) | None | Done, source-only |
| [DO02 Admin / identity / usage](../archive/2026-11/platform-operations/2026-11-24--do02-admin-identity-usage/CHANGE.md) | None | Done, source-only |
| [DO03 Story interface](../archive/2026-11/platform-operations/2026-11-24--do03-story-interface/CHANGE.md) | Documents settled | Done, source-only |
| [DO04 Authority protocol](../archive/2026-11/platform-operations/2026-11-24--do04-authority-protocol/CHANGE.md) | DO03 | Done, source-only |
| [DO05 Storyteller / engine](../archive/2026-11/platform-operations/2026-11-24--do05-storyteller-engine-ownership/CHANGE.md) | DO02 + DO03 | Done, source-only |
| [DO06 Lab ownership](../archive/2026-11/platform-operations/2026-11-24--do06-lab-ownership/CHANGE.md) | DO03 + DO05 | Done / source-only |
Historical, superseded coordination: [Retirement program](https://github.com/DenisSkulovic/offscreen-rpg/blob/e1e7dd68862a2e282894f395726a97b8bebc7ce3/work/designs/open/code-architecture-health/DOMAIN-OWNERSHIP-RETIREMENT.md) · [Parallel execution rules](https://github.com/DenisSkulovic/offscreen-rpg/blob/e1e7dd68862a2e282894f395726a97b8bebc7ce3/work/designs/open/code-architecture-health/DO-PARALLEL-EXECUTION.md). No current dispatch authority.

**Purpose:** All Changes intended for the current sprint belong here, including Proposed, planner-blocked, dependency-gated, Ready, commissioned, in-progress and acceptance-pending Changes. There is no arbitrary cap on the number of current Changes; keep each Change bounded. A folder in open is not necessarily Ready or automatically commissioned. The one global default selector is [work/QUEUE.md](../../QUEUE.md); explicit owner commissions can exist separately.

[Backlog by domain](../backlog/README.md) · [Change catalog](../README.md) · [Terminal archive](../archive/README.md) · [Storyteller undertaking](../../undertakings/archive/storyteller-workshop/OVERVIEW.md)

## Current / immediate work

- Observability E2: closed at bounded owner-accepted scope; [qualification](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c82c257dc98825e320a3acf6f45123fbff162d1/work/designs/archive/observability-infrastructure-visibility/INTEGRATION.md#obs-e2-13--joint-qualification-and-owner-acceptance-2026-11-29). No new commission.

**2026-11-23 source-only commissions:** [TURN03-R2C scripted player-smoke composition](../archive/2026-11/storyteller/2026-11-23--turn03-r2c-scripted-smoke-composition/CHANGE.md) is archived Done at injected-trace tier, 9/9. [TURN03-R2D](../archive/2026-11/storyteller/2026-11-23--turn03-r2d-causal-sql-observer/CHANGE.md) is archived Done at injected-query tier, 6/6. Neither produces cross-Pod PASS. R2A and R2B remain archived Done at source-only tier. Parent TURN03 cancelled; legacy operator not commissioned.

**2026-11-23:** [TURN03-R2A secure HTTP transport](../archive/2026-11/storyteller/2026-11-23--turn03-r2a-secure-http-transport/CHANGE.md) is Done as an injected fake-fetch check. It is not a live login or cross-Pod PASS. [TURN03-R2B pinned fixture verifier](../archive/2026-11/storyteller/2026-11-23--turn03-r2b-pinned-fixture-verifier/CHANGE.md) is Done as an injected read-only check. [TURN03-R2D causal SQL observer](../archive/2026-11/storyteller/2026-11-23--turn03-r2d-causal-sql-observer/CHANGE.md) is Done as an injected read-only query check, 6/6. It is not a live database read or cross-Pod PASS. Parent [TURN03](../archive/2026-11/distributed/2026-11-19--turn03-full-distributed-forkable-turn-proof/CHANGE.md) is cancelled (legacy acceptance retired).

## Existing incomplete or terminal-reconciliation obligations

**Promotion:** move a deferred [backlog](../backlog/README.md) Change here as soon as the owner makes it part of the current execution horizon, even before source/readiness review or commission. Refresh source/dependencies and verify readiness before dispatch. **Retirement:** only verified Done/Cancelled moves to [archive](../archive/README.md) with evidence/ledger. Move unfinished work back to backlog only when genuinely deferred by owner decision, not simply because it is blocked or later in the current sprint.

- [LIB08 bounded local object reads](../archive/2026-11/platform-operations/2026-11-24--lib08-local-object-bounded-read/CHANGE.md): Done, source-only.

## Infrastructure ownership cleanup (INF01–INF05)

Sequential source-only batch; INF01–INF05 Done. Live cluster NOT-RUN. [Plan](../../undertakings/archive/storyteller-workshop/INF-PARALLEL.md).
- [INF01](../archive/2026-11/platform-operations/2026-11-23--inf01-infra-ownership-map/CHANGE.md): Done. Ownership atlas guard; no runtime moves.
- [INF02](../archive/2026-11/platform-operations/2026-11-23--inf02-dev-environment-manager-boundary/CHANGE.md): Done. Dev manager under tools/dev-environments. Live cluster NOT-RUN.
- [INF03](../archive/2026-11/platform-operations/2026-11-23--inf03-application-workload-layout/CHANGE.md): Done. Cluster, workload and environment layout. Live cluster NOT-RUN.
- [INF04](../archive/2026-11/platform-operations/2026-11-23--inf04-image-and-tilt-ownership/CHANGE.md): Done. Image build and Tilt ownership. Live cluster NOT-RUN.
- [INF05](../archive/2026-11/platform-operations/2026-11-23--inf05-platform-and-verification-separation/CHANGE.md): Done. Platform and verification separation. Live cluster NOT-RUN.

- [INF06](../archive/2026-11/platform-operations/2026-11-24--inf06-cluster-foundation-normalization/CHANGE.md): Done. Shared Kind create primitive and explicit release destroy. Live cluster NOT-RUN.

## Unified verification programme (2026-11-25)

[VER01–VER05 execution program](../../undertakings/archive/storyteller-workshop/VERIFICATION-PROGRAMME.md) · [Normative verification contract](../../../docs/technical/platform/verification-programmes.md). [VER01](../archive/2026-11/platform-operations/2026-11-25--ver01-unified-verification-runner/CHANGE.md) source Done (live NOT-RUN). [VER02](../archive/2026-11/platform-operations/2026-11-25--ver02-owned-postgres-verification-resource/CHANGE.md) source Done (live Docker NOT-RUN). [VER03](../archive/2026-11/platform-operations/2026-11-25--ver03-db-admission-workloads/CHANGE.md) source Done (live admission/stress NOT-RUN). [VER06](../archive/2026-11/platform-operations/2026-11-25--ver06-cache-resource-and-harness/CHANGE.md) source Done (owned Redis + harness migration; live Redis NOT-RUN). VER04 and VER05 deferred to platform-operations backlog; no current commission. VER05 retains VER04 source prerequisite. DB work continues; live resources separately authorized. No global queue change.

## Infrastructure reconciliation (2026-11-25)

INF38 deferred to platform backlog. [INF49](../archive/2026-11/platform-operations/2026-11-24--inf49-monitor-composition/CHANGE.md) composition source Done (live install NOT-RUN). [INF50](../archive/2026-11/platform-operations/2026-11-24--inf50-infrastructure-correctness/CHANGE.md) residual regression source Done (live NOT-RUN). [INF47](../archive/2026-11/platform-operations/2026-11-24--inf47-historical-observability-queries/CHANGE.md) historical CLI source Done (live query NOT-RUN). [INF52](../archive/2026-11/platform-operations/2026-11-25--inf52-owned-lifecycle-verification/CHANGE.md) source Done (live NOT-RUN); INF38 gates selective scenarios only. INF29 superseded; residual proof in capability catalog. INF51 archived source-only. INF48 backlog. See [consolidation](../../undertakings/archive/storyteller-workshop/CONSOLIDATION.md). No live permission or global queue change.

## Cache reconciliation (2026-11-25)

Original CACHE01–07 eight Changes archived; CACHE08 source Done and archived. CACHE04/CACHE08 source Done; CACHE07 superseded; live acceptance remains NOT-RUN. [Verification programme](../../undertakings/archive/storyteller-workshop/VERIFICATION-PROGRAMME.md). [VER06](../archive/2026-11/platform-operations/2026-11-25--ver06-cache-resource-and-harness/CHANGE.md) source Done; VER07 and VER08 deferred to platform-operations backlog; no current commission. VER08 retains VER07 source prerequisite and CACHE04 application acceptance obligations. Use current cache package tests and separately authorized disposable-loopback integration proof; retired verification runner subject is historical; no legacy live command, no global queue change.

## Redis infrastructure source wave (2026-11-25)

- [INF58 Redis chart configuration and rollout identity](../archive/2026-11/platform-operations/2026-11-25--inf58-redis-chart-configuration/CHANGE.md) — Done (source); live NOT-RUN.
- [INF59 Redis installer safety and readiness](../archive/2026-11/platform-operations/2026-11-25--inf59-redis-reconciliation-safety/CHANGE.md) — Done (source); live NOT-RUN.

[Decisions and dependency graph](../../undertakings/archive/storyteller-workshop/REDIS-INFRASTRUCTURE.md). No live authorization or global queue change.

## Cache craftsmanship wave
CACHE09, CACHE10, CACHE11 and CQ06 archived Done (source). CACHE12 held for planner migration; no global queue change.

## Database craftsmanship wave
- DB11 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--db11-db-navigation/CHANGE.md).
- DB12 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--db12-db-transaction-outcomes/CHANGE.md).
- DB13 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--db13-db-migration-runner/CHANGE.md).
No live authorization or queue change; DBOPS01 remains separate.

## Database operations wave
- DBOPS03 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--dbops03-db-operation-catalog/CHANGE.md).
- DBOPS04 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--dbops04-db-operation-ledger/CHANGE.md).
- DBOPS05 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--dbops05-db-batched-operations/CHANGE.md).
- DBOPS06 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--dbops06-schema-change-review/CHANGE.md).
No global queue change or live permission; DBOPS01 metadata and release proof remain separate.

## Temporal infrastructure (2026-11-25)

- INF61 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--inf61-temporal-chart-ownership/CHANGE.md).
- INF62 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--inf62-temporal-bootstrap-verification/CHANGE.md).
- INF63 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--inf63-temporal-explicit-ownership/CHANGE.md).

[Programme and later gates](../../undertakings/archive/storyteller-workshop/TEMPORAL-INFRASTRUCTURE.md).

## Temporal corrective wave
- INF70 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--inf70-temporal-sql-authentication/CHANGE.md).
- INF71 archived Done (source): [packet](../archive/2026-11/platform-operations/2026-11-25--inf71-temporal-execution-refusals/CHANGE.md).
