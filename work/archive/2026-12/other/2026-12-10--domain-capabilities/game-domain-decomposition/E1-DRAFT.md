# DOM-D01 E1 | Responsibility landscape and convergence offers

Status: historical owner-launched working draft, not frozen or defended. The proposed ownership allocation is superseded by [E1-REVISED](E1-REVISED.md); retain earlier evidence and requirements. No implementation commission.
Baseline: `6142776f9b05aa74cbaad4777c3922ea8006d43d` on `main`; tree `f63b8601a7df03c3ead601b241fa7824dd126be3`. Wave IV integrated parent `737b5d7c877486ce3d47834652d766c94ab58e00`. Local worktrees, index, runtime and unpublished counterpart work are unobserved. This is a proposed ownership map, not the canonical package catalog or an accepted replacement for existing contracts.

## E1 target and limits

The next coherent evolution is a persistent narrative-only solo story: an authorized prepared start or verbatim opening prompt, one admitted current intention, coherent continuation publication, exact history and reload/resume, with explicit repair for rejected admitted operations before integrated acceptance. Keep optional mechanics, precise time, autonomous activities, multiplayer and historical forks out of this slice. No universal actor, character sheet, RPG ruleset or calendar. Preserve the supported 24,000 UTF-16 code-unit prompt without truncation. No automatic regeneration or reroll after rejection or ambiguous outcomes. Treat the current selected milestone in `docs/product/foundations/vision.md` and `docs/product/experience/play-and-decisions.md` as binding product intent.

Deliverable: an initial landscape, ranked boundary alternatives, tentative import direction, atomic publication invariant, and offers for counterpart owners. Exit for E1 design freeze requires actual counterpart convergence, complete primary-source coverage, exact interfaces and ownership at transaction seams, discriminating specimens, self-defense, independent review and owner ratification. E1 design is not yet at exit.

## Evidence at the pinned baseline

- Recursive Git tree contains only one current domain workspace, `packages/domain/content-packages`. The previous gameplay implementation is retired (`STATUS.md`). Campaign and Storyteller are proposed game-specific owners, not active packages. Prior implemented behavior cannot be presumed to survive reset.
- `content-packages/{package.json,README.md,src/index.ts}`: Zod runtime; exports preparation of world/rule/start packages, schemas, deterministic namespaced document identity and Markdown utilities. The actual owner reads and validates authored material. It does not own persistence, current campaign head, game-state mutation or mechanics execution. README describes stable trusted source directories, bounded files (512 KiB/file, 8 MiB total, descriptor limit 4 MiB), symlink/path restrictions; not a sandbox against hostile concurrent tree mutation. Keep this owner; do not make Campaign a second content importer. Full importer implementation/test review still pending.
- `packages/ai/agents/package.json` exports `./turn` and `./composition`; `packages/ai/models/package.json` has no runtime export (package metadata only). Foundation DB and text-versioning entrypoints inspected. No inferred domain-callable model facade, live dispatch, generic authorization workspace or campaign persistence API. FND owns gap coordination; Usage and entitlement gates remain held. Wave IV provider-free specimen D1-D8 29/29 is prior recorded evidence, not rerun here.
- `work/designs/README.md` Wave V and the five peer dossiers at the baseline establish parallel investigation, not accepted peer designs. Prior Library/Workbench vision is historical input; generic Library/Workspace separation is explicit owner direction. `packages/README.md` has older domain/library candidate and must not be silently rewritten. The canonical package map is not modified here.
- Current `eslint.config.mjs` directly restricts Storyteller imports including DB, AuthN, administration, application, Nest, Temporal and app paths. `scripts/repo-tools/module-graph.mjs` provides graph checks. Proposed edges below respect the known direction and separation constraints; full graph/exports checks and exact new package family allowance still need verification against materialized source. No lint execution claimed.
- Product sources read or reviewed in part: `docs/product/foundations/{vision,concepts}.md`, `docs/product/experience/play-and-decisions.md`, `docs/product/gameplay/{continuity,worlds-and-characters,possessions-and-exchanges,knowledge-and-perspective,space-and-movement,rules,time-and-autonomy,actions-and-commitments}.md`, `docs/product/storyteller/{profiles-and-settings,behavior-and-quality}.md`; former domain visions and `STATUS.md`. Coverage is substantial but not exhaustive; some long retrievals were truncated. Remaining full reads include experience lifecycle/history/settings, profiles/behavior, space/continuity, cross-domain operator/admin impact and relevant predecessor receipts. Legacy implementation links are historical leads, not proof of currently available interfaces.
- Governing rules: `AGENTS.md`, `CHATGPT.md`, architecture boundaries, target-driven renewal, stack data/server, spending, code quality, owner-decision briefing, planner investigation, git commits, session minutes, security/trust boundaries. Use normal Nest/Drizzle/Temporal mechanisms, explicit dependency edges, owned queries, native transactions, no application-level business orchestration. Professional baseline: modular monolith, cohesive domain boundaries and native SQL atomicity; not service-per-noun or a bespoke DDD framework. Compare e.g. Martin Fowler, Monolith First; Microsoft Learn, domain analysis/bounded contexts; Drizzle transaction docs. Detailed version-matched mechanism validation belongs to counterpart convergence.

## Landscape: responsibility, authority, change pressure

| Responsibility | Proposed owner | What is authoritative / reason to change | E1 scope |
|---|---|---|---|
| Story identity, ownership, lifecycle, listing, start/archive | Campaign | Campaign ID, authorized participant binding, lifecycle; product lifecycle changes | create/read/resume; archive/delete policy not assumed |
| Opening request and prepared start selection | Campaign; Content Packages validates authored input | Verbatim intent, chosen immutable start and compatible pins | yes |
| Narrative viewpoint, subject, participation | Campaign for admitted participation; Storyteller for creative focus | Participation is authority, viewpoint is representation; neither implies actor knowledge | solo admitted bounds; no compulsory protagonist |
| Effective profile/settings and world/rule pin selection | Campaign for accepted configuration; Storyteller for interpretation; Library for immutable views | Effective settings and pins captured per published boundary; future changes do not rewrite history | captured minimal configuration; edits/locks per selected policy |
| Scene, passage, chronology and current decision | Campaign | Exact publication/history and current offered intentions; scene may span multiple turns; publication sequence is not game time | yes |
| Admission, consumption, command receipt, failure/recovery | Campaign | One accepted current intention per boundary; exact operation identity and request equality; durable status and no duplicate | yes, explicit repair needed |
| Canonical publication and historical coherence | Campaign owns approval and game head; Library owns collection revisions | Only accepted publication can advance game head and selected canonical references together | yes |
| Descriptive facts, relationships, discoveries, attributed beliefs, private possibilities | Game semantics: Campaign admits, Storyteller proposes; Library stores exact revisions | Distinguish world truth, claims, actor knowledge and recall. Preserve provenance and disclosure. No compulsory entity tables for narrative facts | coherent descriptive updates, approved disclosure |
| Context assembly, retrieval, creative initiative, prose, dialogue, choice proposals | Storyteller | Creative quality and guidance; no player decision/roll/state authority | yes |
| Scratch/drafts/working artifacts | Generic Workspace; Storyteller chooses candidate artifacts | Provisional output, scoped mutable files; no automatic canon | minimal scoped working seam if needed |
| Authored world, rule, start content preparation | Existing Content Packages | Validated authored manifests, deterministic identity; distinct from executing rules and persisting Library | reuse; actual prepared start import path to verify |
| Persistent entity identity, state, location, possession, conditions, capabilities | Future world-state responsibility | Sparse identity promotion; quantities/ownership/locations and constraints enforceable; descriptive prose cannot transfer holdings | no typed universal ledger in E1 |
| Deterministic rules, applicability, supported effects, checks/combat | Future mechanics responsibility | Pinned rule implementation, explicit inputs/outputs, versioned outcomes, no invention of missing rules | deferred |
| Random outcomes and settlement | Mechanics calculates; game operation owner records once and settles | Explicit durable outcome, retry never redraws accepted dice; both sides of transfers commit together | deferred |
| Spatial constraints, movement, environment/world change | Future world-state and progression | Location/capability changes validated; no universal geometry or mandatory map | narrative description only |
| Clock, activity duration, pacing, pause, obligation | Future progression responsibility | Accepted work advances shared fictional clock; wall-clock pacing separate; ordered lifecycle and receipts | deferred, no ambient time |
| Autonomy, scheduled work, interruption, wake-up | Progression for accepted permission/settlement; Storyteller proposes fresh choices | No new decision from absence; quiet work may settle without narration; no compulsory provider use | deferred |
| Exact historical snapshots and later fork | Campaign for historical boundary/lineage, each state owner for its historical data | Fork from committed state with independent future, never copy external pending jobs or spending authorization | history yes; fork later |
| Player return, history inspection and pending/repair display | Campaign reads; web feature renders; API binds auth and transport | Projection never creates game authority; same operation recovery; never run historical offers | yes, actual interface requires CAM/UI convergence |
| Shared play, admission/control/delegation, simultaneous action | Campaign participation policy; progression for future concurrency rules | Membership, consent, control and race policy not yet selected | deferred; no separate multiplayer package yet |
| Financial dispatch and settlement, model credentials | Existing Usage/Entitlements/Models; FND coordinates | Spending authority not transferable through creative requests, role or mount | held; no external inference authorized |
| Login/session, generic storage, telemetry, runtime hosting | Existing platform/foundation owners | Transport and infrastructure, not game semantics | reuse subject to integration gates |
| Staff access, export, erasure, content moderation, notifications | Existing/future product and platform owners as applicable | Explicit permissions and retention/disclosure policies; no implicit privilege from domain access | investigate applicable E1 obligations; no new package selected |

## Ranked ownership options

1. Recommended: Campaign = cohesive persistent story authority (lifecycle, participation/settings, current decisions, scene/history, publication and recovery), Storyteller = game-specific creative work, Content Packages = authored inputs. Future executable world state, mechanics and progression are separately designed responsibility clusters. Extract into packages only when actual supported slice, independent change pressure, one-way dependencies and transaction ownership justify it. Mechanics should be usable without Campaign, DB or Agents. World-state and progression may initially share a bounded gameplay execution package if independent separation creates unnecessary contracts or circularity. No placeholders.
2. Campaign umbrella containing all simulation, clock, rules and execution: simple early import graph but future pure rules and independent progression must drag story lifecycle/AI/library closure; broad ownership makes unrelated changes converge. Preserve cohesive narrative publication, not universal simulation ownership.
3. Split campaign lifecycle, scene history, choice and publication into independent packages now: these share one head/fence and atomic lifecycle; additional distributed or cross-package protocols are not justified in E1. Reject premature split. Likewise reject service-per-responsibility, generic engine, universal event bus, `game-core`, catch-all `shared` contracts and mandatory event sourcing. Use conventional modules and one PostgreSQL transaction where required.

## Tentative physical organization (not a creation plan)

```text
packages/domain/
  content-packages/            existing, preserve
  campaign/                    candidate E1
    lifecycle/  settings/  decisions/  publication/  history/
    db/  activities/  workflows/  index.ts
  storyteller/                 candidate E1
    opening/  continuation/  context/  proposals/  index.ts
  [world-state/]               future only if justified
  [mechanics/]                 future only if justified
  [progression/]               future only if justified
packages/platform/
  [library/]                  LIB candidate, not canonically promoted
  [workspace/]                WSP candidate, not canonically promoted
```

Names and internal paths above are illustrative, not implementation instructions; CAM/STO decide actual conventional structures and exports. `DOM-D01` owns no runtime. Domain imports public lower owner exports only; `apps` mount/host/compose infrastructure, not business sequencing. Existing workspace package names, family rules and export restrictions remain authoritative until explicitly accepted change.

Candidate one-way edges (not an approved graph): Campaign -> Library (transactional canonical publication), Content Packages (authored input at creation, only when needed), Storyteller (domain-owned mission activity/caller). Storyteller -> Library (authorized pinned reads), Workspace (private working files), Agents (existing turn/composition), FND-approved execution seam (not raw Models). Storyteller receives a captured immutable campaign context and narrowly bound read capability; no reverse Campaign import, DB/AuthN access, or current-state write. A pure Campaign operation need not import agent/runtime machinery; use the activity/composition boundary for this dependency, verifying actual closure. Generic Library and Workspace need no game import or mandatory mutual dependency. Mechanics accepts typed values and returns constrained outcomes; no Campaign dependency. World-state and progression owners must define direct public operations and lock ordering before extraction; Campaign may compose authorized immediate effects in its publication transaction. Independent quiet activity settlement must not acquire authority to modify the Campaign head; future design resolves shared head/clock/commitment consistency. No circular edge or shared catch-all package to hide one.

## Publication and transaction proposal

Distinguish admission from generation from commit. `operationId`, exact submitted intention and expected publication identity identify the game operation, not a workflow attempt or provider response. Authority is server-derived, not model input. The following is an illustrative semantic contract, not actual TypeScript exports or approved schema:

```text
admitCurrentIntent(authorizedScope, campaignId, expectedHead, offerId, operationId)
  -> durable admitted receipt and captured context OR scoped refusal
prepareContinuation(capturedContext, scopedSources, workspace)
  -> untrusted proposal with paragraphs, offers, selected exact artifacts/revisions,
     provenance and descriptive changes; no arbitrary typed writes
publishAdmittedProposal(authorizedScope, operationId, expectedHead, proposal)
  -> committed publication receipt OR terminal/other classified refusal OR unknown
readOperation(authorizedScope, operationId)
  -> exact stored outcome/status, never automatically generate
```

Admission uses a short native transaction, rechecks authorized scope and current head, checks same operation identity/payload, consumes exactly one current offer on acceptance and saves captured settings/pins. Two concurrent distinct commands against one boundary cannot both admit. Same request replay recovers same receipt; same ID with different request refuses. No long-lived lock across inference. Pending/unknown holds last authorized published passage, not a selectable consumed offer. Rejection after admission preserves consumed boundary and recorded outcome. Repair is explicit product behavior, not an automatic retry/new intention. Do not prescribe repair semantics beyond existing guarantee until CAM and owner converge.

Prepare generation and immutable content outside SQL transaction. Model and workspace are never canonical writers. Capture selected output bytes/revision identities and validate trust, provenance, sizes and disclosure; no later mutable path reread can change selected output. Stage immutable objects and verify readiness before transaction; Library owns orphan handling. Never run network/provider/object-store upload inside SQL transaction.

Campaign publication transaction locks/CASes its own authoritative anchor, verifies admitted operation and current rights/expected head/pins, validates proposal and eligible artifacts, calls Library-owned transaction-scoped revision/publication operations using the same native Drizzle transaction, writes game-owned publication, offered intentions, exact view and settings references, advances head and settles receipt. Both owners' data changes either commit together or remain unchanged. No direct SQL into another owner's tables. Foreign reference editions remain pinned and read-only; access independently authorized at use, mount grants nothing. Campaign stores one evolving collection reference and up to four direct reference libraries as selected product policy. Actual DB role grants, exact tx type, lock order, revision fence, access revocation and object readiness/retention require LIB/CAM/FND convergence. No pretend distributed transaction across object storage, model or SQL. No root-to-finance lock upgrade; dispatch reservation and mutable spend checks belong to finance-first existing boundary, never to the publication transaction as an improvised billing writer.

For unknown commit, recover by durable operation identity and authoritative data; refuse conflicting replay. Never assume rollback from lost response. If access revoked, fail closed; historical source-derived disclosure after revocation is not selected by this draft. Read history by its exact immutable view and admitted projection, not today's latest files. Independent read-only reference authorization, private scratch and inaccessible derived disclosure must be resolved before integration.

Future settlement seam: `rules.md` requires immediate admitted mechanical effects to commit atomically with the passage that admits them; `actions-and-commitments.md` describes committed outcome then narration, including quiet progression. Candidate reconciliation: immediate scene-driven effects and scene publish atomically; already admitted timed work may settle once at a durable activity boundary with optional subsequent report, never invent a second effect through narration. This is an open future design distinction, not a supersession. Exact world-state/clock/history checkpoint consistency, shared transaction authority, lock ordering and interruption race must be resolved before optional mechanics/time construction. Narrative-only E1 does not depend on resolving mechanical execution order.

## Offers to parallel designers (not acknowledgements)

| Owner | Offer / decision requested | Condition before freeze |
|---|---|---|
| CAM-D01 | Keep lifecycle/settings/current decision/publication/history together. Own authoritative game operation/receipt and transaction. Scope opening/continuation/recovery. | exact admission, rejection, repair, historical/current read, ownership and concurrent publication semantics; avoid generic game runtime |
| STO-D01 | Own creative proposals and bounded context. Receive captured game data and authorized source capabilities, never import Campaign for mutable access. | proposal schema/validation, exact source/artifact identities, no hidden privileged mutations, disclosure, captured inputs |
| LIB-D01 | Generic immutable revision/view references and owner-owned SQL publication operation accepting caller native transaction. | atomic head/view join with rollback; expected revision and access fencing, no game-specific API, object staging and retention |
| WSP-D01 | Scoped provisional files, selected outputs fixed to exact bytes/revision identity before publication. No automatic Library write-through. | isolation, selection snapshot and failure/cleanup behavior; no obligatory Agents/Library dependency |
| FND-D01 | Consumer-specific trusted inference and durable workload composition only; no raw credential-bearing Models import. Native workflow/activity hosting; domain receipts govern business outcomes. | actual callable contract, Usage/ENT/AUTHZ fences, C01/H01/H02, no private access bypass; provider-free first proof; no activation implied |

These are written convergence offers for the central custodian to relay or the other designers to read after publication. No direct message to their conversations, acceptance or changes to their dossiers occurred. They may independently investigate; do not finalize any dependent interface by treating this draft as approval.

## Deferred evolution proposals for owner selection later

- World state: first protected fact/identity/possession change, explicit ownership and sparse representation; no universal entity ontology. Compare one bounded gameplay module against separate package.
- Mechanics: one concrete versioned supported rules subset, pure rule functions, stable outcome recording by owning game operation, fail-closed applicability. No generalized rule engine before need.
- Progression: first supported timed activity with accepted permission, durable clock and lifecycle, interruption/recovery; choose architecture only after state/effects atomicity mapped. No omniscient scheduler or ambient simulation.
- Fork: exact historical boundary and independent lineage; design with all actual state owners when needed. Shared play and participation control require selected product policy, not automatic package separation.

These are design assignment candidates, not newly launched investigations. First playable product acceptance must not depend on them.

## Discriminating proof plan (not executed)

| Case | Expected invariant |
|---|---|
| Solo no-protagonist opening | exact 24,000 UTF-16 input supported, no hidden character/clock prerequisite |
| Prepared start + pinned edition | source update cannot rewrite admitted view or historical passage |
| Current choice concurrently submitted twice | one admitted operation/boundary; same request reads same receipt; conflicting operation refused |
| Terminal rejection after admission | previous head remains, consumed choice cannot rerun, explicit recovery only |
| Crash after admission before proposal / after proposal before SQL commit | durable status is recoverable; no speculative publication or new authorized spend inferred |
| Library update failure or Campaign write failure | real PostgreSQL rollback leaves both old head and old canonical view |
| Lost response after committed publication | exact stored receipt returned, no repeated effect or generation |
| Revocation or unauthorized mount/path/artifact | refusal, private data not leaked, no publication |
| Workspace changes after selection | admitted content is the selected immutable bytes, not later scratch |
| History read after newer publication | old view reconstructed without rewriting or offering old choices |
| Unsupported rules/clock/effect request in E1 | unavailable, no fake advancement, no hidden mechanics |
| Future transfer and timed interruption (design discriminator only) | two-sided holdings once; shared clock/commitment/version consistent; narrative report not another effect |

A minimal provider-free specimen should exercise a narrative-only create/continue/recover flow with a fake proposal producer, actual transactional store/Library revision seam when available, and explicit concurrent/rollback/lost-response cases. Do not build it during this design-only assignment. Compare an isolated pure rule calculation with no Campaign dependency as future separation discriminator. Real database proof and integration qualification are subsequent separately scoped construction evidence, not substitute for independent design defense.

## Open issues and next checkpoint

1. Complete missing product/source reads and exact predecessor owner receipts; map current legal package graph and actual exported tx/callable seams. No assertion of exhaustive coverage yet.
2. Resolve CAM/STO mission direction, precise proposal/receipt identity, immutable source/selection handoff, role/authority/lock ordering and LIB native transaction. Resolve source-revocation projection and explicit repair before integrated player acceptance. These gate affected design freeze; not a claim that existing implementation is defective.
3. Establish which initial creative/knowledge changes can be admitted without typed game-state ledger; do not conflate summary, belief, private possibility and canonical fact. Validate against owner intent and disclosure policy.
4. FND real-consumer execution route is held. No paid call, runtime activation, deployment, schema or source implementation, funding change, owner acceptance or new design launch authorized.
5. Refresh actual main after custodian publication, read peer offers, reconcile disagreements and complete E1 draft. Independent defense and owner ratification precede canonical promotion or construction planning. No new package map or shared register edit in this handoff.
