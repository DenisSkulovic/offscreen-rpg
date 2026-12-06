# Wave VII | Repository health, human ownership and legacy retirement

Status: investigation evidence and proposed work, not ratified, ready or commissioned Changes. Owner: repository-health investigation, with domain decisions retained by their existing owners.

## Projected-main refresh (2026-12-06, second pass; controls over older standing below)

**Owner direction:** assess surviving debt against integrated main PLUS actual branch construction PLUS the full selected design target, not a frozen main-only snapshot. Maintain three distinct overlays: observed branch source, authorized/selected but unbuilt work, and unratified candidate scenarios. Only explicit removal or a proved cutover counts as replacement; "MOD" or addition is not removal. No duplicate Change on a path already owned by a successor. Revalidate this overlay before each commission; if a successor already removes a finding, close that finding rather than refactor it. Unresolved design and unverified branch/source/data state remain explicit; do not pretend to have a synthetic merged checkout.

Refreshed remote main `3d2ab3a0058d6f6e3fb5290aa704c2e11aa4c612`: two commits after `69133af48da127172d9d618db491411dfdee315f`, four design-document paths changed only (central convergence, ADM README/E1 draft, SCP E1). Earlier main source measurements remain valid. Current AGENTS and CHATGPT reread; FND/DUR/DEL/LWP, WVW group, MONO and DEV records checked. At this refresh `implementation/domain-wave-v` is `99bc9b8db097ae26528bc101de5d36f2a459662c`, 17 ahead / 8 behind main. Actual comparison adds Stories, Collections search/history/grep, migration 0004 and registry wiring, changes Storyteller table constraint and Collections adapter. WVW-02 and WVW-04 are **Done at source scope on that branch**, not merged to main at the refresh; earlier main-only planned status below is historical. WVW-07/08/09 remain planned/not commissioned in branch group README. No independent native proof or joint qualification performed by this investigation. Central convergence §16.6 records CF-2 resolution via finance lock then existing createStoryInTransaction; no extra Stories successor for F2/F4, but step-5 native proof and other settings/provenance amendments remain. §16.5 now investigates shape 4 (activity-side context reconstruction) first, with resumable-core split as a fallback comparison, not adopted replacement. The DEV corrective branch remains divergent (8 ahead / 227 behind); named DEV/UI integration refs returned 404 and are not assumed active or absent solely from that result.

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
| Models execute-generation.ts (1662) | DUR E2 footprint MOD execution/** and production adapter; LWP preview sink; FND per-step baseline; DEL child generation uses same Models step | Survives in some form; no explicit retirement of either generation lane found. | RH-MDL belongs in Models/DUR convergence, not an overlapping standalone construction. Reassess after owner selects exact source map. |
| Usage large operations/dispatch/settlement/admin | DUR tx-scoped cores with existing wrappers kept; R1 restored Usage-owned Run binding, trusted composition, custody windows/lease epoch; ADM needs protected support/finance operations | Survives, gains responsibility; no wholesale replacement planned. | RH-USG inside Usage/DUR owner work; preserve actual financial invariants and test evidence. ADM must consume owner APIs, not copy ledger. |
| Agents run-turn/context/manifest | FND explicitly retains; DEL E2 invokes existing runTurn for research child; DUR-INV-1 may reconstruct context or split core; WVW-08 real writer consumer | Retained for now, potential targeted change not yet selected. | Hold independent RH-AGT until DUR shape and first consumer settle; preserve actual guarantees. |
| Agents old skill runtime/discovery | WVW-06 already removed; native Mastra used by incoming writer | Retired, no separate cleanup Change. | Closed as existing successor outcome; verify no reintroduction. |
| Collections edit and reads/adapter/search | WVW-02 constructed on branch; WVW-07/08 use managed collection, search and working overlay | Existing edit transaction remains; search/adapter evolve. | RH-COL review on post-WVW branch; no independent churn now. |
| Storyteller profile operations | WVW-04 incoming FK/constraint change; SCP adds built-in profiles and prepared-content composition; WVW-08 writer uses selected profiles/skills | Existing operations remain, no explicit replacement. | RH-STO later targeted readability only. |
| Text Versioning | LIB E2 uses full immutable PostgreSQL bodies; DOM-E2-D3 conditional retirement | Intended to disappear after consumer/dependency/data custody proof and owner decision. | Fold RH-TXT into DOM/Foundation retirement, not refactor or duplicate successor. Retain Object Storage. |
| Entitlements legacy subpaths | ENT E1 explicitly preserves; DUR/ADM need eligibility, not proven legacy consumers | Still present unless explicit successor retires them. | ENT owner determines actual necessary policy; RH-ENT conditional, no deletion now. |
| Old gameplay CLI/report/repair scripts | FSX/PLIB/DWB build new player/dev surfaces; ADM explicitly rejects restoring historical admin/chamber machinery | No evidence old scripts themselves are scheduled for deletion. | RH-LEG candidate subject to actual caller and recovery custody proof; new inspection functions belong to their product owners. |
| Cache and content packages | LWP proposes native cache subscriber; SCP narrative-start validators | Dormant does not equal dead; named incoming use. | Retain, no speculative deletion; native proof remains separate. |
| Worker shell | DUR proposes native host | Intentional inactive shell replaced by incoming host. | No cleanup Change; verify owner composition on integration. |
| Tooling/infra legacy and analyzers | MONO and infrastructure Wave VII owners plus DEV existing corrective work | Exact successor/removal lists unresolved, recovery may survive. | Forward evidence; wait for counterpart source maps; no duplicate implementation or operational deletion. |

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
| scripts/repo-tools/story-play.mjs | 541 | P1; old gameplay CLI references removed API routes and obsolete campaign flow; no current story:play root command. |
| scripts/repo-tools/story-session-report.mjs | 513 | P1; direct SQL old gameplay tables and obsolete chamber help; assess old-data recovery before retirement. |
| scripts/repo-tools/plan-storyteller-saved-repair.mjs | 211 | P1; imports absent packages/story-engine/dist/storyteller/saved-repair-apply.js and plan. Disconnected executable. Preserve actual recovery obligations. |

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
| foundation/object-storage | native AWS SDK, local fixture export; Text Versioning consumer | retain legitimate future media/storage target; DEV native qualification separate |
| foundation/observability | Pino and OTel; API/Web | retain native implementation |
| foundation/text-versioning | object-storage dependency; no observed incoming runtime edge | conditional retirement under DOM-E2-D3, stored-data/caller census first |
| platform/authn | Better Auth, Drizzle, Zod; API and web schemas, migration registry | retain native auth, no broad browser exposure |
| platform/document-collections | DB/Drizzle/Zod/Mastra; migration registry | retain, WVW-02/04/07/08; no delta engine dependency |
| web/authn | authn schemas, design-system, Better Auth | retain |
| web/design-system | base-ui, class-variance-authority, cn | retain native UI composition |
| tools/api-integration | app/db/authn; test consumer | retain current AuthN tests; distinguish old D08 specimens |
| tools/db-migrations | authn, usage, collections, storyteller schema registry | protect existing migrations and journal; future story tables follow existing owner |

Manifest edges are not complete symbol reachability. Build/test/config, runtime entry points and data custody need negative proof before any retirement.

## Proposed work (not yet commissioned)

### RH-MDL: Models, before production execution binding

Source anchors: execute-generation.ts executeGeneration L248, lane types L786, native classifier/validation L977+, stepOperation L1244, openProposalLane L1556. Two different orchestration levels share a 1662-line module: a logical operation (limits, retries, deadlines, reserve/authorize/send/settle, semantic validation, preview and cleanup) and proposal-lane per-step custody. stream-guard.ts 270 lines. Tests import private dist: execute-generation.test.mjs, proposal-lane.test.mjs, generation-policy, proposal-lane integration, agent-turn/fixtures.ts, durable/activities.ts. Durable activities copy native invocation fixture machinery; no current production export. Models README/LLM-D01 older work and DUR E2 do not explicitly remove logical generation. FND E2 section 5a concerns Agents rather than wholesale Models replacement. R1 retains recovery requirements and opens DUR-INV-1.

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

### RH-TXT: conditional Text Versioning retirement

`packages/foundation/text-versioning` no incoming workspace runtime manifest edge observed. LIB E2 selects immutable full PostgreSQL bodies deduped by digest, explicitly drops TextRevisionRef, 512 KiB cap, delta reconstruction and object-store document bodies. DOM-E2-D3 calls for actual consumer/dependency/stored-data census before retirement; separate owner approval. DOC-D01-01 offline exact-text v2 tests (150 historical) are not reason for perpetual package retention. Object keys: text-versioning/v2/<textId>/genesis.bin and revisions/..., plus historical document-versioning/v1/. No assertion they are empty.

After owner authorization: inventory tracked references, runtime exports, CI, verification suites, manifests/lockfile, and read-only inventory of every relevant bucket/local store plus consumers and recovery needs. If data exists, explicitly approve narrow reader/export/migration with integrity readback before removing any capability. If no required consumer/data custody, remove package and its exclusive tests, references, workspace lockfile entries, documentation links (including content-packages stale dependency reference) in one bounded Change; keep object-storage, all migrations/history, and evidence Git SHA. No data or bucket deletion. Positive native Collections read/edit/version/hash proof, existing object-storage consumers/tests. Negative old export unavailable and no stale test artifacts or imports; clean checkout build/graph/lockfile; verified old-object recovery if applicable. Stop on any unknown custody or live consumer. Retain the ideas: exact UTF-8/BOM, conditional put/readback, immutable hash, bounded reads; delta compression only if a real future workload justifies it.

### RH-LEG: executable gameplay remnants

Candidates: scripts/repo-tools/story-play.mjs (old /api/stories, /api/drafts, /api/storytellers, campaign choices/holds and confirm-live), story-session-report.mjs (old story_passage/storyteller_attempt/storyteller_publication/campaign/funding SQL, @offscreen/chamber), plan-storyteller-saved-repair.mjs (missing story-engine imports). Current API module mounts only auth/identity/health; no current Story endpoints. These scripts are not appropriate for new Stories/Story Play. Read-only reference and recovery census before retirement; historical report/repair SQL may contain a useful recovery idea, not authority to execute it. If no remaining recovery requirement, remove the three scripts and exclusively obsolete tests/docs/commands; if actual data requires recovery, preserve a tightly scoped, read-only or explicitly authorized repair path with operator consent and integrity checks. No replacement CLI until new domain owner has real contracts. Positive current auth/API and existing integration tests; negative obsolete command/import/route absence, no accidental paid path, no new migration, no stale generated tests. Stop on actual recovery/data dependency or active owner overlap.

### RH-ENT: reconcile old policy surface with actual commerce consumer

Three explicitly legacy exports: policy.ts 264 lines, resolution.ts 176, dispatch-authority.ts 197 (637 total). New eligibility.ts 434 lines. No runtime manifest consumers outside self observed. Legacy limits/windows, min/intersection and storyteller route authority overlap with emerging real Usage and eligibility ownership. ENT E1 explicitly retains three legacy subpaths; no unilateral deletion. Compare actual accepted ENT/DUR policy and present callers, decide one source of truth. Preserve default denial, restriction narrowing, exact limits, grant scope and distinction between balance/policy snapshot and dispatch entitlement. The two constant-false functions in dispatch-authority.ts are illustrative invariants, not executable authorization. Prefer actual negative contract tests. Proposed root eligibility evaluator plus only necessary policy modules; remove obsolete subpaths and fixtures only on owner acceptance. Positive accepted grant and narrow intersection; negative wrong user/capability, expired grant, widened grant, balance-only authorization, stale policy/Run. Verify all real consumers migrated and package graph; no billing semantics invention. Stop on unresolved ownership and accepted contract conflict.

### RH-AGT: first-consumer-driven native comparison

runTurn L56-307 actually has phases: admit, limits/soft-final, whole-batch preflight/reserve, serial effects, cancellation before acceptance; deterministic effect keys and distinct outcomes. message-window.ts validates JSON/size/tool pairs and window selection; includes provider-specific continuation marker. local-tool.ts L99 duplicate-key validator, L162 prevalidateRaw, L199 settleInvocation, L265 bindLocalTool; record effect before model projection. workspace-tools.ts native pinned Mastra binding, raw/effective args and intent version, auth marker, trackWrites L147, bindMastraTool L181. FND E2 removes custom skill runtime and capability discovery (WVW-06), explicitly retains turn/context/manifest with deletion test. WVW-08 composes actual writer through assembleAgent/runTurn; WVW-09 scripted model proof. After these, Agents/FND compares native SDK step loop/stop conditions and native Mastra tools against accepted per-step guarantees. Do not substitute native multi-step auto execution if it bypasses durable authorization or atomic batch preflight. Conditional small extraction message-validation.ts vs message-window.ts; turn/proposals.ts only if coherent. Keep clear algorithm phases rather than numerous one-function files. Positive scripted actual writer, workspace read/write, complete tool pairs; negative malformed/duplicate keys, wrong effect intent, oversized batch, stale authority, cancellation and no repeated effects. No parallel modification of active WVW source. Stop if native mechanism cannot meet accepted guarantee or consumer is not yet real.

### RH-COL and RH-STO: bounded readability, after incoming owner work

Collections documents/edit.ts: applyBatch L67/editDocument L81, commitEdit L143+, loadOpenVersions L272, planChanges L297, insert bodies/chunks L419/447, close intervals L502, readCommitted L528. Keep atomic edit transaction under root lock/current grant/version CAS, path-set collision validation, immutable bodies/dedupe/edition receipt/no-op semantics. Prefer documents/plan-changes.ts for coherent pure planning if possible; keep edit.ts transaction orchestration and owner-local SQL helpers. editions/read.ts and edition-filesystem.ts overlap WVW-02; wait for its owner. Positive atomic multi-edit, replay and historical edition; negative stale version, path conflict, unauthorized edit, rollback/no partial body/edition, frozen adoption after revoke. Native integration with same schema, no migration rewrite.

Storyteller profiles/operations.ts: mutateExisting L53 common authority before replay/CAS and receipt; create root L154, save L271, restore L312, setProfileMember L414, remove L462, availability L522. Candidate profiles/membership.ts vs revision operations, but maintain one shared mutation/locking primitive and existing exports. clone/profile-use and future WVW-04/08 consumers must be preserved. Positive create/save/restore/member/replay; negative revoked role before receipt read, stale revision, last owner, wrong skill pin, partial rollback. Native qualification historical only. No change before incoming owner seam is clear. These are readability opportunities, not evidence that new WVW source is broken.

### Tooling and infrastructure owner handoff (not detailed architecture review)

Tiltfile is a 5-line retired entry that fails explicitly and points to dev:legacy:status / dev:legacy:stop. Root offscreen CLI still advertises/dispatches legacy dev verbs; actual verb behavior/recovery reachability needs its owner. tools/dev-environments/src/application/dev-lifecycle.mjs 137747 bytes, legacy/workloads/render.mjs 24912 bytes. D08 scripts and old infra verification contain likely obsolete construction, but retain real legacy resource observation/stop and ownership checks until inventories establish no need. Distinguish retained recovery from recreating old estate. No destructive cluster/PVC action. DEV-D01-08 branch is active/diverged; no scope collision. module-graph.mjs explicit bans for removed packages are legitimate negative controls, not evidence of live dependencies. MONO-D01-04 deferred stale dist-test and Turbo overlay issue: don't delete repeated tsc or claim clean test execution until clean outputs/direct callers proven. Existing code-health-core scope covers TS family apps/packages/tools, not .mjs/.py/.sh estate; report this as visibility gap, not commission for new analyzer. Fix stale DESIGN_POINTER within tooling owner's scope.

## Projected source state (scenario, not delivered)

Now: thin API/Web with auth; worker intentionally inactive; 16 package owners, Models private test runtime, Usage durable ledger without funded app composition, new Collections/Storyteller, dormant Text Versioning, old scripts/recovery estate.

If currently planned Wave V completes: Collections search/history + grep; new domain/stories, domain/story-play with working custody and writer/publication composition and scripted qualification; Agents remains current core; Models and Usage not magically retired. No production admission inferred. UI work belongs to its separate commissioned owner.

If Wave VI is accepted and commissioned after R1 gates: thin API/web first-story and library/workbench adapters; native Temporal worker host and Story Play orchestration, trusted Models production execution and Usage tx-scoped composition; content-packages narrative-start; evidence/inspection surfaces. Exact package names for unratified UI/admin work not assumed. No automatic deletion of legacy scripts, Entitlements or Text Versioning. No history ids-only claim, no codec decision, no paid activation without proof.

After separately authorized cleanup: legacy executable scripts gone except explicit recovery needs; Text Versioning absent only after no required consumers/data custody or verified recovery migration; one current Entitlements policy surface; coherent Models execution modules and one Usage row-admission/commit classification owner. Preserve existing app/package ownership and migration/data history. No numerical LOC savings promised before selected designs.

## Narrow policy proposal (not applied)

Existing `.agents/rules/code-quality.md` already requires structural review of 60-100 substantive function lines, scan-first narration, coherent modules, not arbitrary line splits. Existing scanner advisory/review/high 300/700/1200 physical file lines, function 60/100, nesting 3/5. Propose a short addition to existing structural-review paragraph: 'Every ordinary hand-authored source file around 300-500 lines warrants explicit responsibility review; above 500 challenge the cohesion and above 800 strongly challenge continued growth. Record coherent keep rationale or a named refactor/replacement owner. Apply judgment to schemas, migrations, tests and generated material. Review oversized or deeply nested functions by algorithm phase and preserve coherent transactions. The same human review applies to non-TypeScript tooling and infrastructure. These are review signals, not hard lint limits or instructions to split mechanically.' No new analyzer or framework.

Propose short addition to existing repository structure/architecture retirement guidance: 'During preproduction construction, a replacement must retire superseded executable routes, exports, implementations and their exclusively obsolete dependency/test wiring when its cutover is accepted. Keep compatibility only for a named current consumer, an incoming replacement-pending owner with a removal trigger, or necessary recovery/migration custody. Git history preserves historical evidence; it does not justify runnable obsolete implementations. Explicit cutover proof and owner authorization remain required; never delete real data, migration history, security guarantees, recovery capabilities or another owner's active work.' Reconcile exact wording/placement with rule owner before adoption.

## Recommended sequence and next decision

1. Share RH-MDL/RH-USG with DUR/Models/Usage now; require explicit retained/replaced/deleted source map before new funded runtime is promoted. This is a gate on the affected binding, not a block on unrelated Wave V work.
2. Review RH-TXT and RH-LEG as first bounded retirement decisions after read-only custody/reference census; no paid agent investigative swarm. ENT remains owner-reconciled, not automatic removal.
3. Let active WVW owners land first consumer, then RH-AGT/RH-COL/RH-STO focused structural Changes if justified. Tooling/infra owners receive their own inventory signals.
4. Adopt narrow rule amendments only after owner review. No new custom analyzer or separate task lifecycle.

All proposals use existing Change lifecycle. Not implementation-ready where caller/data/authority evidence is missing; planner-blocked rather than sending executor to invent a design. The next local read-only evidence can use existing `pnpm repo:code-health` (inspect current usage flags first), `git ls-files`, `git grep` and package graph, plus operator-approved storage inventory. Revalidate exact branch/HEAD and active write scopes before any source commission. No destructive command in this handoff. No tests run; no source mutation. The deliverable is this additive revision-bound investigation record.
