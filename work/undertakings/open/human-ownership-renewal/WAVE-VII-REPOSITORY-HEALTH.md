# Wave VII | Repository health, human ownership and legacy retirement

Status: bounded Wave VII repository-health checkpoint, held pending material successor outcomes; RH-LEG closed at integrated source scope by HOR-LEG-01. RH-TXT is retained and transferred to STOR-INV-1. Other findings are owner-bound or conditional follow-up, not a new construction commission. Owner: repository-health investigation; existing domain and tooling owners retain their decisions.

## Projected-main assessment (current dispositions and revision-bound historical evidence)

**Owner direction:** assess surviving debt against integrated main, actual branch construction and the selected design target, not a frozen main-only snapshot. Keep observed source, selected unbuilt work and unratified scenarios distinct. Check actual ownership and semantic overlap before each material action, not before every incidental commit; a moving HEAD is normal. Distinguish an obsolete implementation from a necessary responsibility, a dormant legitimate capability, and a real recovery obligation. Absence of consumers and large files are investigation signals, not deletion or split criteria. Optimize for human comprehension, correctness and credible production capacity, resource efficiency, recoverability and operational cost, not minimum LOC. No duplicate Change on a path already owned by a successor; close or transfer the finding when the owner takes responsibility. Preserve historical evidence and guarantees. Do not claim a synthetic merged checkout.

**Current coordination checkpoint, 2026-12-06:** inspected main `baab6829d29e4b37128cd98f9e402491eed37d2b` and `implementation/domain-wave-v` `26a3e2d2ff14b8e6140b3ddc5ffcf17d5308ae39`. DOM-E2-D3 and LIB-E2-D2 are reopened by STOR-INV-1: retain Text Versioning; proposed shared zstd delta-chain codec and current-only search projection are not ratified. Storage-dependent WVW-07/08/09 work is held. DUR-INV-1 is concluded at candidate scope (DUR E2 §9; reported native E1–E6), not ratified; review B and counterpart reconciliation remain. MONO C/D and B2 reassessment have an active owner; INFRA A/B1 review is selected, B2/E gated; Worker and Administration are at their own predecessor/owner-directed holds. No new standalone cleanup assigned. Owner-supplied caller census on main and Wave V found no executable Text Versioning consumer outside the deliberate negative lint fixture; two local Kind contexts and no matching named Docker volumes were reported, not bucket-content proof. Existing designs own the next changes, not this dossier.

**Historical source comparison:** refreshed remote main `3d2ab3a0058d6f6e3fb5290aa704c2e11aa4c612`: two commits after `69133af48da127172d9d618db491411dfdee315f`, four design-document paths changed only (central convergence, ADM README/E1 draft, SCP E1). Earlier main source measurements remain valid. Current AGENTS and CHATGPT reread; FND/DUR/DEL/LWP, WVW group, MONO and DEV records checked. At this refresh `implementation/domain-wave-v` is `99bc9b8db097ae26528bc101de5d36f2a459662c`, 17 ahead / 8 behind main. Actual comparison adds Stories, Collections search/history/grep, migration 0004 and registry wiring, changes Storyteller table constraint and Collections adapter. WVW-02 and WVW-04 are **Done at source scope on that branch**, not merged to main at the refresh; earlier main-only planned status below is historical. WVW-07/08/09 remain planned/not commissioned in branch group README. No independent native proof or joint qualification performed by this investigation. Central convergence §16.6 records CF-2 resolution via finance lock then existing createStoryInTransaction; no extra Stories successor for F2/F4, but step-5 native proof and other settings/provenance amendments remain. §16.5 now investigates shape 4 (activity-side context reconstruction) first, with resumable-core split as a fallback comparison, not adopted replacement. The DEV corrective branch remains divergent (8 ahead / 227 behind); named DEV/UI integration refs returned 404 and are not assumed active or absent solely from that result.

### Incoming actual source: measured review triggers

| Path on `99bc9b8db` | Lines | Implication |
|---|---:|---|
| packages/platform/document-collections/src/search/search.ts | 520 | New structural-review candidate; do not prematurely split. Review bounded query, masks, cursor and working-body rank with actual WVW-07 consumer. |
| packages/platform/document-collections/src/adapters/mastra-filesystem/grep.ts | 400 | New bounded scan implementation; upstream Mastra incomplete-result reporting/fallback is a reported High candidate, route to WSP/FND/WVW-02 owner, not an independent cosmetic refactor. |
| packages/platform/document-collections/src/adapters/mastra-filesystem/edition-filesystem.ts | 342 (was 306) | Incoming modification, use new baseline; keep read authority and frozen edition semantics. |
| packages/domain/stories/src/stories/create-story.ts | 205 | Newly constructed; preserve single tx-scoped creation, replay, savepoint rollback and deterministic identity; central CF-2 proof is at launch composition, not new independent Stories refactor. |
| packages/domain/stories/src/configuration/save-configuration.ts | 182 | New coherent module, no size-based Change proposed. |
| packages/domain/stories/src/db/tables.ts | 254 | Protect schema and migration 0004. |

### Survival matrix: after the full currently selected construction/design horizon

| Area | Incoming evidence | Expected disposition after landing | Cleanup scheduling |
|---|---|---|---|
| Models execute-generation.ts (1662, historical) | DUR E2 production Activity adapter; LWP preview; FND/DEL per-step baseline; DUR-INV-1 concluded at candidate scope | Actual retained lane and module map remain owner decisions; no automatic retirement. | RH-MDL routed to Models/DUR for exact source disposition and guarantee mapping before production binding; no parallel Change. |
| Usage large operations/dispatch/settlement/admin | DUR tx-scoped cores, Usage-owned Run binding, trusted composition, custody windows/lease epoch; ADM protected support/finance operations | Survives, gains responsibility; no wholesale replacement planned. | RH-USG inside Usage/DUR; verify transaction/refusal equivalence, preserve financial invariants and test evidence. ADM consumes owner APIs. |
| Agents run-turn/context/manifest | FND retains core; DEL invokes runTurn; DUR E2 §9 proposes Workflow-side loop with Activities and encrypted/claimed payloads; WVW-08 real writer consumer held | Retained role; exact code shape and first consumer remain pending. | RH-AGT reassess after DUR and writer source settle; preserve actual guarantees. |
| Agents old skill runtime/discovery | WVW-06 already removed; native Mastra used by incoming writer | Retired, no separate cleanup Change. | Closed as existing successor outcome; verify no reintroduction. |
| Collections edit and reads/adapter/search | WVW-02 constructed on branch; STOR-INV-1 proposes changed physical body storage/current projection and historical search; storage-dependent WVW-07/08/09 held | Substantial storage/search change proposed; existing atomic edit guarantee retained. | RH-COL transfer affected storage/search disposition to STOR/LIB; revisit only surviving readability debt after successor joins. |
| Storyteller profile operations | WVW-04 incoming FK/constraint change; SCP adds built-in profiles and prepared-content composition; WVW-08 writer uses selected profiles/skills | Existing operations remain, no explicit replacement. | RH-STO later targeted readability only. |
| Text Versioning | DOM-E2-D3/LIB-E2-D2 reopened; STOR-INV-1 proposes repurposing as shared zstd delta-chain codec for Collections and Story Play | Package explicitly retained; old object-storage/COPY-ADD implementation may be replaced after ratification and proof. | RH-TXT transferred to STOR-INV-1; no retirement Change, data operation or independent codec rewrite. Retain Object Storage. |
| Entitlements legacy subpaths | ENT E1 explicitly preserves; DUR/ADM need eligibility, not proven legacy consumers | Still present unless explicit successor retires them. | ENT owner determines actual necessary policy; RH-ENT conditional, no deletion now. |
| Old gameplay CLI/report/repair scripts and report test | FSX/PLIB/DWB build new player/dev surfaces; ADM owns new inspection | Retired on main by HOR-LEG-01 (`50184adf6e`). | RH-LEG closed at integrated source scope; no recovery or data operation performed. |
| Cache and content packages | LWP proposes native cache subscriber; SCP narrative-start validators | Dormant does not equal dead; named incoming use. | Retain, no speculative deletion; native proof remains separate. |
| Worker shell | DUR E2 first real native Temporal host; WRK E2 explicitly waits for integrated predecessor | Intentional inactive shell replaced by incoming host if ratified and constructed. | No parallel cleanup or Worker design; WRK reviews real DUR source shape. |
| Tooling/infra legacy and analyzers | MONO C/D and B2 investigation; INFRA A/B1 review selected, B2/E held; DEV recovery custody | Exact successor/removal lists remain owner work; preserve named recovery. | No competing implementation, analyzer or operational deletion. Revisit only unowned residual debt. |

This matrix is a projected scenario, not proof that all candidate designs are accepted, commissioned, compatible or landed. Missing counterpart evidence stays open. Do not treat newer main source as proof of an incoming target, or a proposed target as implemented. Any further material source or owner-decision drift requires a focused refresh of affected rows rather than a blanket re-audit or rigid HEAD pin.

## Revision and evidence boundary

Repository DenisSkulovic/offscreen-rpg; integration branch main. Full source tree pinned at `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6`. Refreshed main `69133af48da127172d9d618db491411dfdee315f`: compare establishes one intervening commit, 13 design documents, no source changes. The R1 correction in `work/designs/committee/first-playable/CONVERGENCE.md` section 16 controls over the earlier DUR convergence. Findings are historical evidence at these revisions, not claims about future HEAD.

Read AGENTS.md, CHATGPT.md, applicable architecture/code-quality rules, human-ownership undertaking and replacement records, package manifests, source hotspots, representative callers and tests, relevant Changes and Design evolutions. Full recursive tracked-tree enumeration (2,404 files, untruncated), all 21 workspace manifests (3 apps, 16 packages, 2 tools); 147 ordinary app/package code paths after excluding named test/fixture/generated/migration directories and test/declaration filenames. Byte-size triage across these 147 and targeted direct source reads. Tools tree 178 files, scripts 128, infrastructure 526. Not a complete semantic reachability or per-file line-count audit: connector code search returned no useful results; a bulk count exceeded tool-call limits. No local worktree, lockfile resolution proof, live data inventory, test execution, or native/provider proof. No source deletion, remote mutation or active construction modification.

### Branch/custody snapshot

At a86e04ecc, compare with main: implementation/domain-wave-v c9e0bc0df (0 ahead, 5 behind), implementation/agent-foundation c8179dd4f (0 ahead,154 behind), implementation/development-environments 6155a2728 (0 ahead,480 behind), implementation/application-deployment 2d11b4b01 (0 ahead,480 behind), implementation/api-app-foundation 44644ef11 (0 ahead,476 behind), implementation/web-app-foundation d4436540e (0 ahead,482 behind), implementation/database-runtime 2778288ec (0 ahead,476 behind), implementation/observability 5894c3417 (0 ahead,487 behind). These comparisons do not authorize cleanup or removal of any branch. Usage and Entitlements historical implementation refs returned 404; rely on integrated source and receipts, not an assumed surviving branch. At refreshed main, change/dev-d01-08-desktop-bind-identity diverges (8 ahead,225 behind): adds docker-identity.mjs and tests, touches launcher test, dev-actions.sh and runbooks. Leave all its files to DEV owner. Remote refs do not reveal dirty local work. No merge/branch cleanup recommendation.

Wave V group README records WVW-01/03/05/06/R01 source joined; WVW-02/04/07/08/09 remain planned/not commissioned in inspected packets. Revalidate each before scheduling. UI-D01 commissioned separately. DUR E2 remains a candidate; R1 withdraws ids-only/no-codec assumption, restores Usage-owned Run binding, reset/transfer/continue-as-new/versioning comparison and trusted composition boundary, custody windows and lease epoch. DUR-INV-1 unresolved; no production binding or spending authorization implied.

## Census and disposition

Measured physical lines (terminal newline not a line), paths relative to root. P0 = priority of investigation before production binding, not a severity finding of a proven vulnerability.

| Path | Lines | Disposition / ownership / evidence |
|---|---:|---|
| packages/ai/models/src/execution/execute-generation.ts | 1662 | P0; Models/DUR. Private logical generation and proposal-lane implementations combined. No public runtime export or app consumer. Production adapter proposed, not automatic retirement. |
| packages/commerce/usage/src/operations.ts | 988 | P0; Usage/DUR. Admission, reserve/release, close, inspect, transaction/result handling. Existing wrappers retained by candidate. |
| packages/commerce/usage/src/settlement.ts | 935 | P0; Usage. Native observation and recovery, shared admin caller. Protect financial custody; refactor. |
| packages/commerce/usage/src/admin.ts | 824 | P0; Usage. One finance transaction for many operator operations. Protect authority/audit. |
| packages/commerce/usage/src/dispatch.ts | 708 | P0; Usage. Permit vault, authorization, exact digest/commit gating. Refactor with owner. |
| packages/commerce/usage/src/db/tables.ts | 530 | Protect coherent schema/migrations; not a line-count violation. |
| packages/commerce/usage/src/db/queries.ts | 467 | Review owner cohesion, preserve lock/queries. |
| packages/commerce/usage/src/schemas.ts | 423 | Coherent contracts; retain absent semantic overlap. |
| packages/ai/agents/src/context/message-window.ts | 404 | P2; Agents/FND. Retained by FND, simplification candidate. |
| packages/ai/agents/src/turn/run-turn.ts | 329 | P2; Agents/FND. Retained by FND; actual first consumer needed for comparison. |
| packages/ai/agents/src/tools/local-tool.ts | 331 | P2; Agents. Raw input validation, invocation and effect custody. |
| packages/ai/agents/src/tools/workspace-tools.ts | 291 | Newly constructed native Mastra adapter; monitor boundary not automatically replace. |
| packages/platform/document-collections/src/documents/edit.ts | 561 | P2; Collections. Native transaction and change planning; preserve atomicity. |
| packages/platform/document-collections/src/editions/read.ts | 319 | P2; Collections. WVW-02 overlap. |
| packages/platform/document-collections/src/adapters/mastra-filesystem/edition-filesystem.ts | 306 | Retain native adapter; read authorization and immutable adoption. |
| packages/domain/storyteller/src/profiles/operations.ts | 542 | P2; Storyteller. Shared mutation transaction, member and revision operations. |
| packages/commerce/entitlements/src/eligibility.ts | 434 | P2; coherent pure decision, review actual consumer. |
| scripts/repo-tools/module-graph.mjs | 1593 | Tooling owner. Retired-package bans are not compatibility paths. |
| scripts/repo-tools/affected-check.mjs | 726 | Tooling owner. Native Turbo planner and fallback; existing deferred MONO-D01-04. |
| scripts/repo-tools/code-health.mjs | 622 | Tooling owner. Launcher; code-health-core.mjs 1220 lines. Stale DESIGN_POINTER references absent work/designs/open/code-architecture-health/README.md. |
| scripts/repo-tools/story-play.mjs | 541 | Historical measurement; retired by HOR-LEG-01. |
| scripts/repo-tools/story-session-report.mjs | 513 | Historical measurement; retired by HOR-LEG-01. |
| scripts/repo-tools/plan-storyteller-saved-repair.mjs | 211 | Historical measurement; retired by HOR-LEG-01. |

### Workspace-level coverage and incoming dependencies

| Workspace | Current manifest / observed role | Disposition and successor |
|---|---|---|
| apps/api | authn, db, observability; Nest/Express; only auth/identity/health modules mounted | retain thin host; FSX/PLIB new modules, not restored old routes |
| apps/web | authn, authn-web, design-system, observability; home/sign-in/account | retain, incoming UI/FSX/PLIB/DWB |
| apps/worker | no dependencies; two-line entry refuses workload | intentional shell; DUR native worker composition later |
| ai/agents | AI SDK, Zod, Mastra; ./turn, ./composition; Models dev/test consumer | retain selected guarantees, WVW-08 real writer consumer; review native substitution |
| ai/models | @ai-sdk/provider dependency; AI SDK/OpenRouter/Temporal and Agents dev dependencies; only package.json export | private test qualification, not funded runtime; DUR prospective binding |
| commerce/usage | db/Drizzle/Zod; inspectOperation and ./db; migration registry | retain financial authority, restructure with DUR |
| commerce/entitlements | Zod; new root and three legacy exports; no other runtime manifest edge | reconcile with actual ENT/DUR consumer; ratified preservation prevents immediate deletion |
| domain/content-packages | Zod, world/rules/start validators/importers, no current runtime manifest edge | retain content formats pending SCP narrative-start; obsolete README link to Library needs reconciliation |
| domain/storyteller | DB/Drizzle/Zod/Mastra; migration registry | retain, WVW-04/08 and SCP; profile operations review |
| foundation/cache | node redis, Zod; no observed runtime consumer | dormant legitimate foundation candidate, not auto-delete; native proof held |
| foundation/config | shared TypeScript configuration | retain dev/build ownership |
| foundation/db | pg/Drizzle/Zod; migration entry | protect single DB owner, migration/role history |
| foundation/object-storage | native AWS SDK, local fixture export; historical Text Versioning consumer | retain for legitimate media/storage and DUR candidate encrypted claim-check; DEV/OBJ native qualification separate |
| foundation/observability | Pino and OTel; API/Web | retain native implementation |
| foundation/text-versioning | object-storage dependency; no observed incoming runtime edge at census | retain per reopened DOM-E2-D3; STOR-INV-1 owns proposed codec replacement and old-object custody |
| platform/authn | Better Auth, Drizzle, Zod; API and web schemas, migration registry | retain native auth, no broad browser exposure |
| platform/document-collections | DB/Drizzle/Zod/Mastra; migration registry | retain; STOR-INV-1 reopens body/search representation and may introduce shared codec dependency; storage-dependent WVW work held |
| web/authn | authn schemas, design-system, Better Auth | retain |
| web/design-system | base-ui, class-variance-authority, cn | retain native UI composition |
| tools/api-integration | app/db/authn; test consumer | retain current AuthN tests; distinguish old D08 specimens |
| tools/db-migrations | authn, usage, collections, storyteller schema registry | protect existing migrations and journal; future story tables follow existing owner |

Manifest edges are not complete symbol reachability. Build/test/config, runtime entry points and data custody need negative proof before any retirement.

## Historical source findings and conditional owner follow-up (not commissioned)

### RH-MDL: Models, before production execution binding

Source anchors: execute-generation.ts executeGeneration L248, lane types L786, native classifier/validation L977+, stepOperation L1244, openProposalLane L1556. Two different orchestration levels share a 1662-line module: a logical operation (limits, retries, deadlines, reserve/authorize/send/settle, semantic validation, preview and cleanup) and proposal-lane per-step custody. stream-guard.ts 270 lines. Tests import private dist: execute-generation.test.mjs, proposal-lane.test.mjs, generation-policy, proposal-lane integration, agent-turn/fixtures.ts, durable/activities.ts. Durable activities copy native invocation fixture machinery; no current production export. Models README/LLM-D01 older work and DUR E2 do not explicitly remove logical generation. FND E2 section 5a concerns Agents rather than wholesale Models replacement. R1 retains recovery requirements. DUR-INV-1 is now concluded at candidate scope; current E2 §9 owns the proposed Workflow/Activity and payload lifecycle. The historical source anchors are not a new module-map decision.

Decision needed from Models/DUR: whether a distinct standalone logical-generation product consumer is selected. If not, do not promote the standalone logical owner merely because tests exist; preserve its useful retry/cleanup/validation evidence in Git and retire only after the actual retained requirements are mapped to the production lane. If needed, separate logical policy from physical step. Preferred conditional destination (not final interface ratification):

```
packages/ai/models/src/execution/
  proposal-lane.ts       # openProposalLane, stepOperation, exact step ordering
  classify-native.ts     # native response/proposal normalization and validation
  stream-guard.ts        # one stream ownership and bounded buffering
  generation-policy.ts   # executeGeneration ONLY for a selected real consumer
```

Keep native generateText/streamText provider adapter rather than second SDK; no direct provider access from domain. Usage is financial truth, not Models' local counters. Preserve monotonic limits, cancellation before accepting result, exact step identity, schema validation, positive evidence of effects, preview boundaries, no hidden SDK retry, no resend on uncertainty, lease/Run binding, one-use permits. Do not copy fixture orchestrators into production. Steps: Models owner chooses retained lane/consumer and maps existing tests; extract pure classifier/guard, move lane core with unchanged private APIs; remove redundant logical runtime only after approved replacement; then production composition under DUR. Proof: existing offline unit/proposal/generation-policy/agent-turn suites (only retained behavior), unshare/env-i provider isolation, positive successful one-step and stream; negative stale lease, wrong digest, unknown commit, cancellation, duplicate submit, late output and double consumption, no provider send on refusal. Native Temporal and finance integration remain gates, no paid calls. Stop on unresolved semantic differences, R1 custody/codec or financial seam. Not ready to delegate architecture choice.

### RH-USG: Usage transaction and authority core, in DUR owner scope

Four implementation files total 3,455 lines (operations, settlement, dispatch, admin). Direct duplicate: operations.ts admissionOf L266 and dispatch.ts admissionOf L317 independently reconstruct stored admission/digest; compare timestamp normalization before unifying. Native transaction wrappers operations.ts runTransaction L219, settlement.ts L86, dispatch.ts runTransition L289 duplicate database-code/cause traversal and unknown-commit handling. Do not assume their refusal mapping identical. Operations openOperation L467, reserveAttempt L618, releaseReservedAttempt L735, closeOperation L793, inspectOperation L903. Dispatch DispatchPermit L70, createPermitVault L141, consumePermit L222, authorizeDispatch L543; permit creation only after commit acknowledged. Settlement planFinal L218, applyObservation L696, observeAttempt L892. Admin executeAdminCommand L423; reconcile calls same applyObservation L665. Finance lock in db/queries.ts L34, totals L191, projections L295. Seven DB tables are coherent and protected.

Target shape proposed for Usage owner (private modules, not broad root exports):
```
usage/src/
  db/transaction.ts          # one native transaction completion/unknown classification primitive
  db/queries.ts              # existing lock and read queries
  admission/stored-admission.ts # single exact row reconstruction and digest
  operations/{open,reserve,close,inspect}.ts
  dispatch/{authorize,permit}.ts
  settlement/{plan,observe}.ts
  admin/                     # bounded operator-operation groups, shared audited transaction
  db/tables.ts               # retain existing schema owner
  schemas.ts                 # existing contracts
```

Keep current wrappers and deliberate operation-specific response semantics; use one native transaction primitive only after demonstrating equivalent rollback/unknown classification. No generic repository or transaction framework. R1 requires a Usage-owned trusted composition boundary, not unrestricted root exports of mutations. DUR tx-scoped core extraction must be the same owner sequence, not competing Change. Explicitly preserve lock-first order, authoritative Run binding, fresh authority/exact identity, one-use permit and ACK gating, rollback on failure, no provider in transaction, fixed-point/exact integer accounting, append-only observation, sticky holds, no retry after unknown effect, audit receipt and denial. Keep migrations untouched for a behavior-only refactor. Positive existing successful admission/reserve/authorize/settle and reconciliation. Negative stale authority/Run, wrong digest, duplicate request/permit, lost commit ACK before and after server commit, lock contention, expired permit, unknown recovery and admin unauthorized/replay. G03 historical PG17/18 14/14 and DB 12/12 proof reported, not rerun here. Run applicable source tests, native PostgreSQL suites and DUR finance proof in existing lifecycle; no paid calls. Stop on new public authority or transaction-semantic decision. 

### RH-TXT: disposition transferred to STOR-INV-1; retain

The owner reopened LIB-E2-D2 and DOM-E2-D3. [STOR-INV-1](../../../designs/open/library/STORAGE-INVESTIGATION.md) proposes a shared bounded zstd delta-chain codec inside `foundation/text-versioning`, with PostgreSQL storage owned by Collections and Story Play and current-only eager search indexing. The previous retirement premise no longer holds. At the coordination checkpoint the proposal requires independent re-review and explicit owner ratification; no source or schema construction follows from this dossier. The storage lab reports 2.8–4.8 times logical bytes for constructed bodies plus historical indexes, versus 4.0–73 times compression for the proposed history policy; fleet projections are assumption-dependent, not independently reproduced here. Performance and storage efficiency are required outcomes, not optional complexity.

The prior source census found zero external runtime dependents, no Text Versioning tables/migrations; owner-supplied refresh found historical/design references and deliberate negative lint fixtures, not a current executable caller. The two Kind contexts and absence of matching Docker volume names do not prove that `text-versioning/v2/` or historical `document-versioning/v1/` objects are absent. DOC-D01-01 offline exact-text tests (150 historical) are not native S3 proof. Preserve package, source, tests, lockfile, all existing migrations and evidence now. STOR/LIB/Story Play owners must decide the retained/replaced implementation and exact hash, Unicode, bounded reconstruction, data/recovery custody and erasure guarantees in their accepted cutover. No further storage inventory solely for retirement, no data deletion, no independent refactor or replacement abstraction. Reopen RH-TXT only if the selected successor leaves a concrete unowned residual or recovery obligation.

### RH-LEG: closed executable retirement

[HOR-LEG-01](../../../changes/archive/2026-12/other/2026-12-06--hor-leg-01-retire-gameplay-tools/CHANGE.md) retired the three obsolete scripts and exclusive report test (1,415 lines) at main source squash `50184adf6ed5658e88868c4d43150c84b42ec47c`. Independent source review accepted exact candidate `57ccd501bed0efa75512a9347ff87ab82e25e19a` (0 Critical/High); local caller and overlap guards plus candidate and integrated root-command regression 2/2 PASS. Four negative absence checks protect the removed entrypoints. Git preserves exact predecessor `d2e64f579caf2ed30db7c9b09b980fc54affc7f9`. No historical data custody inspection, recovery, migration or runtime qualification performed. New diagnostics belong to Administration/DUR/Story Play; MONO's dated inventory remains historical evidence. No successor cleanup assigned here.

### RH-ENT: reconcile old policy surface with actual commerce consumer

Three explicitly legacy exports: policy.ts 264 lines, resolution.ts 176, dispatch-authority.ts 197 (637 total). New eligibility.ts 434 lines. No runtime manifest consumers outside self observed. Legacy limits/windows, min/intersection and storyteller route authority overlap with emerging real Usage and eligibility ownership. ENT E1 explicitly retains three legacy subpaths; no unilateral deletion. Compare actual accepted ENT/DUR policy and present callers, decide one source of truth. Preserve default denial, restriction narrowing, exact limits, grant scope and distinction between balance/policy snapshot and dispatch entitlement. The two constant-false functions in dispatch-authority.ts are illustrative invariants, not executable authorization. Prefer actual negative contract tests. Proposed root eligibility evaluator plus only necessary policy modules; remove obsolete subpaths and fixtures only on owner acceptance. Positive accepted grant and narrow intersection; negative wrong user/capability, expired grant, widened grant, balance-only authorization, stale policy/Run. Verify all real consumers migrated and package graph; no billing semantics invention. Stop on unresolved ownership and accepted contract conflict.

### RH-AGT: first-consumer-driven native comparison

runTurn L56-307 actually has phases: admit, limits/soft-final, whole-batch preflight/reserve, serial effects, cancellation before acceptance; deterministic effect keys and distinct outcomes. message-window.ts validates JSON/size/tool pairs and window selection; includes provider-specific continuation marker. local-tool.ts L99 duplicate-key validator, L162 prevalidateRaw, L199 settleInvocation, L265 bindLocalTool; record effect before model projection. workspace-tools.ts native pinned Mastra binding, raw/effective args and intent version, auth marker, trackWrites L147, bindMastraTool L181. FND E2 removes custom skill runtime and capability discovery (WVW-06), explicitly retains turn/context/manifest with deletion test. WVW-08 composes actual writer through assembleAgent/runTurn; WVW-09 scripted model proof. After these, Agents/FND compares native SDK step loop/stop conditions and native Mastra tools against accepted per-step guarantees. Do not substitute native multi-step auto execution if it bypasses durable authorization or atomic batch preflight. Conditional small extraction message-validation.ts vs message-window.ts; turn/proposals.ts only if coherent. Keep clear algorithm phases rather than numerous one-function files. Positive scripted actual writer, workspace read/write, complete tool pairs; negative malformed/duplicate keys, wrong effect intent, oversized batch, stale authority, cancellation and no repeated effects. No parallel modification of active WVW source. Stop if native mechanism cannot meet accepted guarantee or consumer is not yet real.

### RH-COL and RH-STO: bounded readability, after incoming owner work

Collections documents/edit.ts: applyBatch L67/editDocument L81, commitEdit L143+, loadOpenVersions L272, planChanges L297, insert bodies/chunks L419/447, close intervals L502, readCommitted L528. Keep atomic edit transaction under root lock/current grant/version CAS, path-set collision validation, immutable bodies/dedupe/edition receipt/no-op semantics. Prefer documents/plan-changes.ts for coherent pure planning if possible; keep edit.ts transaction orchestration and owner-local SQL helpers. editions/read.ts and edition-filesystem.ts overlap WVW-02; STOR-INV-1 now owns physical body/search correction. Reassess the actual surviving edit/read/search/adapter source after its selected correction, not the pre-correction layout. Positive atomic multi-edit, replay and historical edition; negative stale version, path conflict, unauthorized edit, rollback/no partial body/edition, frozen adoption after revoke. Native integration with same schema, no migration rewrite.

Storyteller profiles/operations.ts: mutateExisting L53 common authority before replay/CAS and receipt; create root L154, save L271, restore L312, setProfileMember L414, remove L462, availability L522. Candidate profiles/membership.ts vs revision operations, but maintain one shared mutation/locking primitive and existing exports. clone/profile-use and future WVW-04/08 consumers must be preserved. Positive create/save/restore/member/replay; negative revoked role before receipt read, stale revision, last owner, wrong skill pin, partial rollback. Native qualification historical only. No change before incoming owner seam is clear. These are readability opportunities, not evidence that new WVW source is broken.

### Tooling and infrastructure owner handoff (not detailed architecture review)

Tiltfile is a 5-line retired entry that fails explicitly and points to dev:legacy:status / dev:legacy:stop. Root offscreen CLI still advertises/dispatches legacy dev verbs; actual verb behavior/recovery reachability needs its owner. tools/dev-environments/src/application/dev-lifecycle.mjs 137747 bytes, legacy/workloads/render.mjs 24912 bytes. D08 scripts and old infra verification contain likely obsolete construction, but retain real legacy resource observation/stop and ownership checks until inventories establish no need. Distinguish retained recovery from recreating old estate. No destructive cluster/PVC action. DEV-D01-08 branch is active/diverged; no scope collision. module-graph.mjs explicit bans for removed packages are legitimate negative controls, not evidence of live dependencies. MONO-D01-04 deferred stale dist-test and Turbo overlay issue: don't delete repeated tsc or claim clean test execution until clean outputs/direct callers proven. Existing code-health-core scope covers TS family apps/packages/tools, not .mjs/.py/.sh estate; report this as visibility gap, not commission for new analyzer. Fix stale DESIGN_POINTER within tooling owner's scope.

## Projected source state (scenario, not delivered)

Historical integrated baseline: thin API/Web with auth; worker intentionally inactive; 16 package owners, Models private test runtime, Usage durable ledger without funded app composition, new Collections/Storyteller and dormant Text Versioning. HOR-LEG-01 has since removed the four named obsolete files; no claim that all legacy recovery estate is retired.

If Wave V completes after the STOR-INV-1 decision and affected construction hold is released: Collections search/history + grep; domain/stories, domain/story-play with working custody and writer/publication composition and scripted qualification; Agents remains current core unless the selected successor changes it. Physical storage and codec shape follow ratified STOR decisions. Models and Usage not magically retired. No production admission inferred. UI work belongs to its separate commissioned owner.

If Wave VI is accepted and commissioned after R1 gates: thin API/web first-story and library/workbench adapters; native Temporal worker host and Story Play orchestration, trusted Models production execution and Usage tx-scoped composition; content-packages narrative-start; evidence/inspection surfaces. Exact package names for unratified UI/admin work not assumed. HOR-LEG-01 retired the named gameplay tools; no automatic deletion of Entitlements or Text Versioning. No history ids-only claim, no codec decision, no paid activation without proof.

Desired residual state after separately authorized owner work: obsolete executable paths retired at accepted cutover; justified compression/storage/recovery responsibilities retained with conventional implementations; one coherent Entitlements policy surface if owner-approved; coherent Models execution and Usage row-admission/commit classification ownership. Preserve existing app/package ownership, data and migration history. No numerical LOC savings or package count targets.

## Policy disposition

Current AGENTS.md already binds in-place current-state editing, preproduction retirement at accepted cutover, standard-first engineering and credible production capacity/resource efficiency. Existing code-quality rules require scan-first narration, structural review of large/mixed functions and advisory file/directory growth checks. The earlier proposed duplicate legacy-retirement amendment is withdrawn. Around 300–500 lines merits a human responsibility review, above 500 challenge cohesion and above 800 strongly challenge continued growth, but these are investigation heuristics rather than new lint gates or a mandatory refactor quota. Keep coherent transactions, schemas, tests and algorithms intact when that is clearer and safer. No new rule, analyzer, ledger, scoring system or process proposed at this checkpoint.

## Recommended sequence and next checkpoint

1. RH-LEG is closed by HOR-LEG-01. RH-TXT is retained and transferred to STOR-INV-1. No source retirement or data check solely for this stream is assigned.
2. Route RH-MDL/RH-USG to the existing Models/Usage/DUR owners for their selected production binding and concrete retained/replaced/deleted source maps; preserve financial and provider-effect guarantees. RH-ENT stays with ENT and actual DUR/ADM consumer reconciliation; current approved legacy exports cannot be removed unilaterally.
3. Hold RH-AGT/RH-COL/RH-STO until the relevant first consumer and storage/durable correction source actually land. MONO, DEV, INFRA, Worker and Administration retain their own lifecycle and remaining findings. Do not duplicate their tests, designs or implementations.
4. Hold the independent repository-health stream here. Resume on a material successor milestone (STOR disposition/correction, DUR source integration, first playable construction, MONO/INFRA replacement) or a concrete new unowned correctness/maintainability finding. Compare actual integrated and incoming source for only the affected scope. Close resolved findings, route owned debt, commission only proven residual work. Do not wait for all parallel designs to finish if an independent useful bounded Change becomes evident.
5. Keep the larger Human Ownership Renewal undertaking and its formatting/API discoverability goals intact; this checkpoint is not a programme-wide acceptance, percentage recalibration or source-mutation commission. Reassess readable source and route discoverability against stable actual product contracts, not temporary skeletons.

Use existing Change lifecycle for any subsequently authorized residual work. Owner-bound or unresolved findings are not implementation-ready merely because they appear here. No new construction, policy promotion, schema, live resource operation, test or paid call is authorized by this checkpoint. The local caller census and HOR-LEG-01 integration proof are reported evidence; no new tests or storage inspection were run by this reorientation. The original source measurements and decisions are recoverable from the previous immutable dossier revision `15548caef600584a48e15e5c48b33bb13c37e2e5`.
