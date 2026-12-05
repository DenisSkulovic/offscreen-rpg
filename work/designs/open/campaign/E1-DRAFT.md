# CAM-D01 | E1 working proposal and convergence offers

**Standing:** owner-launched 2026-12-05; working investigation, NOT frozen, defended, ratified, ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, integration `main`, inspected `6142776f9b05aa74cbaad4777c3922ea8006d43d`; preparation at `737b5d7c877486ce3d47834652d766c94ab58e00`. Local worktree/dirty paths unobserved. No source, schema, live resource, paid call, provider activation or deployment change. This document is a counterpart offer, not an accepted shared contract. [Assignment](README.md), [Wave V](../../README.md#wave-v--domain-and-reusable-application-capabilities).

## Selected investigation horizon (not a scope freeze)

Start with the already selected narrative-only solo direction: create from verbatim prompt or prepared material; open, read current publication and exact history; continue by the exact published offered intention; reload/resume durable admitted work; publish selected descriptive Library changes atomically with the new passage. One owner, one linear continuity, one admission per boundary. No compulsory actor, sheet, clock, fixed scene length, ending, free-text gameplay, multiplayer, forks, autonomous events or mechanics. No provider on ordinary reads. A publication is a committed boundary, not necessarily a dramatic scene, turn of a fictional clock, or chapter. Story Prompt/customization retains the full 24,000 UTF-16 code-unit supported input; no truncation/normalization. A malformed Unicode string or unsupported storage representation requires explicit validation, not silently replacing characters. Validate well-formed Unicode and exact roundtrip through storage/JSON; test non-BMP characters, whitespace, and maximum input, reconcile historical selected input contract before freeze.

Preserve the accepted terminal rejected admitted-operation boundary: refusal before admission does not consume an offer; terminal rejection after admission does. A duplicate cannot change that receipt or retry with a new key. The last authorized published passage remains current and readable, while its consumed offer is disabled. A failed opening has no invented passage. Technical resumption of the same known admitted operation is not player regeneration. Explicit recovery from a terminal rejection is required before integrated player acceptance, but not selected by this proposal; no silent reroll or new admission. A future repair action needs owner-selected product semantics and a separately fenced command, not reopening the consumed slot.

## Evidence and reconciliation

All current paths below are inspected at the baseline unless stated otherwise. The recursive Git tree is complete (not truncated). The only current domain workspace is `packages/domain/content-packages/`; no current Campaign tables, package or feature implementation. `README.md` and `src/index.ts` there establish prepared World/Rule/Start bundles and deterministic document IDs, no persistence/head selection. Source exports `prepareWorldPackage`, `prepareWorldPackageDirectory`, `prepareRulePackage`, `prepareRulePackageDirectory`, `prepareStartPackageDirectory`, prepared schemas. Import preparation validates declared source and activation class; a prepared bundle is not admitted executable policy. Do not copy its filesystem importer into Campaign or declare it obsolete. Inspect actual schemas/tests and prepared start compatibility with narrative-only admission before selecting exact composition.

- Product [vision](../../../../docs/product/foundations/vision.md), [play and decisions](../../../../docs/product/experience/play-and-decisions.md), [continuity](../../../../docs/product/gameplay/continuity.md), [rules](../../../../docs/product/gameplay/rules.md), [actions](../../../../docs/product/gameplay/actions-and-commitments.md), [time](../../../../docs/product/gameplay/time-and-autonomy.md): separate intention/admission/consequence, preserve exact history and optional mechanics/clock. The reader keeps complete authorized paragraphs in order and never executes historical offers. Narrative voice and viewpoint are not compulsory control subjects. Some older current-realization statements/links refer to retired source; do not treat them as present runtime.
- [Campaign VISION](VISION.md), [GUIDANCE](GUIDANCE.md), [API consumer offer](FROM-API-D01-CHATGPT.md): historical working scope and consumer input, not a package mandate. Accept resource-scoped operations and thin transport; supersede the illustrative application-owned business orchestration/TMP dependency (architecture law and reset; native SDK composition only when selected). The earlier API paths are examples, not wire contracts.
- Historical FPC-D04 [owner acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/open/campaign-scene-authority/OWNER-ACCEPTANCE.md) at `d393d956244753659401d019780fb7005a36d4c4`: three relations, linear single-decision authority, exact history, atomic root/member/scene/selector/receipt, terminal fence; isolated design accepted, P01–P07 NOT RUN and no real joint provider/Library/worker binding. Preserve guarantees, not its retired names/implementation or exact three-table count as a mandate. [Reset](../../../undertakings/open/human-ownership-renewal/RESET-RECORD.md) preserves historical recovery at `8e337b2eeac313f990cd15f4e53374b700c7523d`; older `docs/technical/storyteller/canonical-documents-and-packages.md` is absent at current main (404), not a new technical contract.
- [AUTHZ](../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1), [identity](../../../../docs/technical/platform/identities-and-access.md): ratified source-free domain authorization policy; current AuthN establishes verified local `userId`, no generic AuthZ package. Separate object authorization, entitlement, spend and business invariants.
- `packages/foundation/db/src/database.ts` creates native Drizzle over one pg Pool and exposes native `db.transaction`. No transaction wrapper; no network during transaction. `packages/ai/agents/src/turn/{index,ports,outcome}.ts` exposes `runTurn`, typed `StepRequest/StepObservation/TurnPorts`, `TurnOutcome` with task/run/turn and known/unresolved effects/cleanup. `packages/ai/agents/src/composition/index.ts` exposes `assembleAgent`, `resolveBindings`, local tools and skill functions. Source is generic; no Campaign adapter. Current agents manifest exposes only `./turn` and `./composition`. Wave IV offline/native specimen acceptance does not prove first real workload. FND's current dossier explicitly holds funded and production host integration.
- Applicable rules: AGENTS, CHATGPT, architecture boundaries, target-driven renewal, review/authority, planner artifact handoff, owner briefing, session minutes, git lifecycle/commit policy, stack data/server and package convention inspected in relevant sections. Architecture law wins over older guidance. Further targeted rule/knowledge reads, content package tests, actual lockfile/pinned native SDK check and formal defense remain before freeze. No tests run against repository source in this checkpoint.

## Standard-first candidate

Use ordinary relational aggregate operations, native PostgreSQL constraints and row locks on a campaign's stable row, and ordinary Drizzle transactions. Compare upstream PostgreSQL explicit locking (https://www.postgresql.org/docs/18/explicit-locking.html) and Temporal Workflow ID/reuse semantics (https://github.com/temporalio/documentation/blob/main/docs/encyclopedia/workflow/workflow-execution/workflowid-runid.mdx). These are general upstream references, not proof for our pinned version. Temporal is a possible native execution host, not truth for game admission or current history; its retention-bounded workflow ID history cannot replace a permanent domain receipt. Verify exact pinned versions and host/financial constraints with FND before choosing the dispatch implementation. No event sourcing infrastructure, generic Saga/UoW, Redis lock, universal task framework, runtime registry or app-owned business operation.

Alternatives:

| Boundary | Strength | Liability | Provisional judgment |
| --- | --- | --- | --- |
| Campaign owns all game state/engines | One broad home | Independent changes to mechanics/time/world pollute lifecycle; compulsory ontology risk | Reject umbrella as default |
| Separate Campaign, Choices, Scenes, Publication packages immediately | Independent named modules | Artificial dependencies and multiple writers for one linear boundary | Reject unless DOM demonstrates a real separate owner |
| Campaign lifecycle + cohesive linear admission/history/publication, Storyteller proposals, Library references, future separately owned mechanics | Ordinary aggregate operations; atomic invariant remains together | Later game capability effects need a deliberate shared transaction seam | Preferred offer, pending DOM |
| Temporal history or chat transcript as canonical story | Fewer domain tables initially | Retention, authorization, exact read and publication semantics mismatch; retries not player consent | Reject |

## Candidate responsibility and transaction map

Campaign owns identity, single human owner, lifecycle (active/finished as a candidate; not a state machine for dramatic scenes), configuration/pinned references, current publication selection, admitted opening/continuation receipt and publication history. Current history contains immutable source paragraphs, ordered offered intentions, effective creative/rule/reference pins, exact admitted Library view and any future separately owned state checkpoint reference. No duplicate canon store or simulation. Opening and current boundary progress are derived from operation/head, not multiplied into fictional lifecycle states. Published history and current head are distinct from in-flight work. Campaign may record a finished story without requiring all stories to have an ending; finishing and effective settings changes serialize on same row, do not invalidate historical records; pending work blocks such changes in the first slice unless a later explicit policy selects cancellation/repair. Title/list edits may be independent only if proven not to alter captured inputs/rights. No deletion, transfer, sharing, permissions expansion or retention purge in this evolution.

Library owns collections/revisions/views and their generic access/transactional mutations. Campaign owns the game meaning of references, which evolving collection and up to four direct reference Libraries are selected (carried product constraint, confirm with LIB/DOM), whether a proposed descriptive edit is admissible and which immutable view accompanies publication. Storyteller owns mission and creative proposal; Workspace owns private working artifacts, not publication. Optional future time/commitments/rules/actors/assets/world effects owned by DOM's selected capabilities. Their future writes must be atomic with any relevant game publication (or admitted pre-narration effects under separately selected rules), not prose or dual-writing. No state package placeholder. Content preparation remains existing separate owner; prepared sources may be selected only after compatibility/access checks and independent pinning, not assumed imported or activated.

### Three candidate relations (logical specimen, not final DDL)

| Relation | Authority | Essential facts |
| --- | --- | --- |
| campaigns | Campaign | UUID, local owner ID, title/config, active/finished, nullable current publication identity; root lock; pinned evolving collection and reference views; immutable captured inputs below |
| campaign_operations | Campaign | UUID, actor-scoped client command key, exact captured request and effective mission snapshot, campaign ID, opening/base publication slot, offered intention ID/bytes, admitted status and exact receipt, trusted task/Run binding when available, publication link on success |
| campaign_publications | Campaign | UUID, campaign ID, monotonic sequence, prior publication, unique operation ID, immutable prose/ordered choices/effective config and exact Library view references, future checkpoint reference only when a real owner exists |

Prefer ordinary immutable rows; JSON for bounded whole published choices/creative configuration when no independent query/update requirement, not generic entity attributes. No artificial separate choice table if choice IDs are unique inside immutable publication and validation matches exact current publication. Store exact admitted request snapshot and content, not merely a hash; hash may accelerate comparison but cannot substitute for exact identity/byte equality. Owner-scoped key unique across creation/continuation (creation has no prior campaign); replay same key+same normalized typed fields and exact prompt returns existing authorized receipt even after head changes; mismatch refuses, never reveals foreign identity. One opening operation per campaign, one admitted continuation per base publication including terminal rejection; partial unique indexes for null opening base vs non-null continuation base. Uniqueness is permanent while history is retained. Same-campaign composite foreign keys for base/head/publication associations; unique campaign+sequence and unique operation publication, no cross-campaign reference graft. Prefer constraints plus transaction checks; exact DDL, circular insertion/nullability, FK ordering, key scope, user deletion behavior, immutable SQL policy and native migration-role proof remain to resolve. Scope operation IDs and library view handles through authorization, never trust UUID as capability. All timestamps real UTC, publication sequence not fictional clock.

Illustrative admission SQL (not a migration; native Drizzle transaction runs parameterized statements and owns all changes):

```sql
SELECT id, current_publication_id, lifecycle
FROM campaigns WHERE id = $campaign AND owner_id = $verified_user
FOR UPDATE;
-- Under root lock: current rights, exact existing key (replay precedes stale check),
-- valid lifecycle/current offer, unused admitted slot; no model/network work.
-- Insert operation with immutable captured inputs and pending receipt; COMMIT.
```

Creation uses owner-scoped command uniqueness, inserts campaign + opening operation together (Library creation/pinning if same SQL transaction supported); concurrent insert collision rolls back losing campaign and reads authorized winning exact receipt, never creates a second campaign. A conflict at admission is not a successful receipt unless exact prior identity matches. Pending acceptance is not execution permission or spend; state may be known pending, success, terminal rejected; uncertainty is a truthful separate observation/hold, never a success or no-effect assertion. Do not use a status value alone as proof of externally resolved effects. Final status changes only when trusted known outcomes establish them.

### Candidate operation semantics (illustrative TypeScript, not selected exports)

```ts
type Opening = { kind: 'custom'; prompt: string }
  | { kind: 'prepared'; startRef: string; customization: string };
type Continue = {
  campaignId: string;
  basePublicationId: string;
  choiceId: string;
  commandKey: string;
};
// Verified actor is server-established AuthN input; never a browser-supplied userId.
// createCampaign(actor, commandKey, opening) -> authorized admission receipt
// continueCampaign(actor, input: Continue) -> authorized admission receipt
// getCampaign(actor, campaignId) -> scoped current publication + operation projection
// listHistory(actor, campaignId, cursor, limit) -> bounded, immutable projections
// publishProposal(trustedTaskIdentity, preparedProposal) -> exact durable receipt
```

`publishProposal` is trusted execution-side only, not a browser endpoint or model-exposed writer. No direct mutation through tool context. Revalidate exact admitted operation, matching bound task/Run and permitted purpose/current authority, current base, captured configuration/reference identity and complete settled outcome; validate proposal shape, distinct meaningful intentions and safe descriptive-only selected changes (semantic limits owned with STO/DOM), prepared immutable artifacts with provenance, no unresolved effects or quarantined cleanup. Model output cannot name arbitrary authority, spend, SQL or mechanics. Use same transaction for Library reference changes via LIB-owned transaction-scoped function and Campaign publication/head/receipt. Never update head from Workspace, streaming fragments, workflow completion or object upload. If model output is malformed, terminal rejection only after known no unresolved effects; never reroll automatically. Output byte/choice/document caps, empty/ending choice policy and validation details need STO/DOM convergence, not invented limits.

### Atomic publication specimen

```ts
// Proposed shape, not existing library functions or source.
// Immutable artifacts prepared and verified before opening SQL transaction.
await db.transaction(async (tx) => {
  const operation = await lockAndRecheckAdmittedOperation(tx, trustedIdentity);
  // Recheck expected base/head and current authority; exact repeat returns receipt.
  const view = await selectPreparedLibraryView(tx, operation, preparedChanges);
  const publication = await insertPublication(tx, operation, proposal, view);
  await selectHeadAndCompleteReceipt(tx, operation, publication);
});
```

Library owns its tables and validates access/base/immutable view in that same executor, not a second transaction. Campaign owns its tables and one commit. No external calls in SQL transaction; pre-stage immutable objects with verified identity, maintain orphan/GC custody with LIB (no referenced revision deletion). Lock order must converge with Library and finance-first dispatch; Campaign must not acquire finance lock after root lock. Fresh authorization when sensitive tool/read/effect/publication executes, including independently revoked reference access; no user impersonation or raw session tokens in durable payload. If access to a required historical view is revoked, fail closed for affected projection rather than substitute latest content; precise safe reader behavior with LIB/DOM needed. No privilege expansion on history, IDs, cached references or model outputs.

Failure cases: SQL failure rolls back both owners. Lost commit acknowledgement triggers scoped authoritative readback by operation ID and exact receipt/publication/view association; never assume rollback, generate again or mark success without evidence. If matching committed receipt exists return it; if known rollback and staged inputs still valid, retry only exact idempotent publication; unavailable/ambiguous evidence holds. If source or authority changes before publish, no partial advancement; preserve settled financial facts with owning ledger. Technical operation recovery cannot authorize another player choice. All campaign writers serialize same root; reads either query one consistent head/history projection or use appropriate snapshot, never mix mutable current with historic references.

## Durable workload offer to FND-D01

One admitted Campaign operation is one business task identity; Workflow/Run/Activity IDs are execution identities and not substitute command keys. Native Workflow coordinates explicit opening/continuation and calls Storyteller and Campaign activities; activity calls ordinary owning functions. No arbitrary dispatch from browser, host or model. Stable Workflow ID derived server-side from admitted operation; exact native Run fencing before protected effects. Candidate SQL-first admission then explicit dispatch with durable pending operation as reconciliation source, not a second generic job ledger. Requires FND decision/proof for committed-but-not-started, start acknowledgement unknown, simultaneous dispatch, same Run replacement, retention/closed Run, dispatch timeout, cancellation, provider unknown and funding revocation. Do not auto-start a replacement Run simply because Temporal query is missing or retention expired; only start when proven eligible/no prior admitted execution, or reconcile trusted Run binding. Pending record alone does not prove dispatch absence. The integration gap is real; no false claim that a complete dispatcher or funded path exists. Compare native start/Update-with-Start vs SQL-first pending/reconciliation under these constraints before freezing. Use complete-only result + bounded authorized polling for initial slice; no mandatory SSE or model streaming. No real provider or workload activation.

## Cross-owner offers (not agreements)

| Owner | Offer / decision needed | Latest safe checkpoint |
| --- | --- | --- |
| DOM-D01 | Keep campaign identity/config/ownership + linear admission/publication/history together initially. Does DOM identify an independent state or authority writer? Where do future forks, time and mechanical settlement own state and transactions? No package split across today's atomic invariant. | Before scope/schema freeze |
| LIB-D01 | Immutable authorized pinned view(s), generic collection IDs, exact selected revision refs, native caller tx selection/update with base compare, access recheck, retention/reference integrity, orphan handling and lock order. No game terms in Library. Can Campaign creation pin/create collection in same executor? | Before publication/create contract freeze |
| STO-D01 | `open` and `continue` captured mission snapshot including verbatim prompt or exact offered intent, base publication/history and authorized immutable views; trusted task/run identity; final structured proposal = ordered prose, distinct intentions, selected immutable descriptive change refs; no authority or auto-publish. Agree exact payload bounds, provenance, refusal and cleanup contract. No cycle: prefer Campaign calling Storyteller public mission operation via a single direction or injected narrow composition, not Storyteller importing Campaign writers. | Before mission/publication freeze |
| WSP-D01 | Workspace provisional files only. Selected immutable artifact identities with verified provenance and bounded read, no mount grants, no auto-promotion. Exact artifact selection through STO/LIB, not Campaign depending on generic filesystem internals. | Before selected artifact custody freeze |
| FND-D01 | Durable admission/dispatch identity, Run/effect fences, readback/reconciliation, separate AUTHZ/ENT/Usage dispatch, complete-only generation, bounded worker host, native auth/DB/storage proof. See workload offer above. | Before execution seam freeze and actual joint activation |
| API/UI owner via central custodian | Thin verified actor → validate → domain operation → map; bounded lists/history/receipts, concealed denial, pending/unknown honesty, current passage remains readable; no historical click or automatic retry. | Before integrated player acceptance |

Counterpart evidence at baseline: DOM/LIB/WSP/STO/FND are open prepared parallel dossiers. No counterpart acknowledgement received in this session. These offers are published only by guarded handoff to this dossier, not unilateral acceptance; central/owner routes material disputes. Candidate dependency direction `campaign -> library, db, content-packages (if prepared support), storyteller (mission-only, if cycle-free)`; `storyteller -> agents, library, workspace` plus selected FND trusted composition; no reverse Campaign import, no generic capability importing domain. `apps/api`, `apps/worker`, `apps/web` composition only. Check actual allowed family/module graph and transitive workflow/browser safety before freeze; do not add a package just for type sharing.

### Parallel-draft refresh (main `30b946cd5ad974a8641605ad900334d3a9671c0e`)

Main advanced two commits after the initial baseline; compare shows only FND/WSP dossier and their independent session changes. All owned Campaign anchors and guarded dependency blobs unchanged. The new [FND E1 working draft](../foundation-integration/E1-DRAFT.md) (blob `9867eabc4ba29c63ac1cc685e664c7b8b6b8c4ec`) supports the same native workload-specific approach, explicit same-Run replacement versus new-Run refusal, Activity-observed namespace/workflowId/runId, minimal payload reference, conservative `maximumAttempts: 1` for paid/mutating Activities until qualified, and no generic outbox/scheduler by default. CAM accepts these as compatible offers, not a financial or host proof. FND requests exact admitted task ownership and finite start/terminal recovery; Campaign offers its operation as the candidate task authority. Persist private prompt/snapshot in authorized domain storage; pass only scoped safe references and necessary bounded data into Workflow history, no raw credentials, payer, permit or private prompt by default. FND reports Usage recovery and C01 gates remain held; Campaign does not alter them.

The new [WSP E1 working draft](../workspace/E1-DRAFT.md) (blob `4f64a77542df17e8e4b24ed7e19804a46b507cd1`) proposes one private durable Workspace per admitted mission, `readSelected` exact stamps, Storyteller-owned scratch vs selectable classification, immutable sealed selected artifact before cleanup. Campaign accepts compatible boundary: scratch never selectable, no automatic promotion, later Workspace edits cannot alter a sealed proposal, reject/unknown publication cannot be treated as success or trigger premature discard. Player ownership of campaign is not private Workspace access. Library and Campaign still need same-executor publication; no assumed Workspace/Library package dependency. Exact lifetime/retention and artifact provenance gates remain open. No DOM/LIB/STO agreement inferred, nor independent review of either new draft. These observations refer to exact published revisions; a future compatible draft addition is not itself a conflict with this provisional record.

## Physical candidate footprint (future source, not authorized)

```
packages/domain/
  content-packages/      existing, protected; prepare inputs
  campaign/               candidate, no current source
    README.md, package.json, tsconfig.json
    src/index.ts
    src/schemas/          browser-safe request/read schemas only as needed
    src/lifecycle/        create/list/configure/finish
    src/progression/      admit opening and current choice, receipt/readback
    src/publication/      publish + current/history projection
    src/db/tables.ts      three candidate relations; split only if needed
    src/workflows/        only once actual native workflow selected
    src/activities/       thin side-effecting adapters when needed
    test/                focused unit/native integration tests
```

No framework-neutral service/repository hierarchy, no empty folders, no app-level logic. Later actual API modules, worker role composition, `packages/web/campaign` screens and migration registration are separately scoped with owners after ratification/commission. Schema/entrypoints/tree names estimates, not packet. Estimate 15–25 source/config/test files for the first component and thin proof, not an inspected file count; host, Library, Storyteller, migrations and UI excluded. No changes to existing app closure, deployments, lockfile, tables, packages or canonical documents in this handoff. No removal or activation.

## Discriminating proof plan (NOT RUN)

| Case | Expected result |
| --- | --- |
| Max prompt custom/prepared, whitespace/non-BMP | Exact accepted full input and history roundtrip; over-bound invalid, no truncation |
| Double-click, concurrent different choices, duplicate same key, key payload conflict | One durable admission per boundary; exact replay receipt; different request refused |
| Opening retry concurrent insert | One campaign and one opening receipt |
| Old publication or other campaign choice; foreign read/list/nested ref | No new operation, concealed denial, no data leakage |
| Known terminal rejection or cancelled admitted operation | Slot remains consumed; old authorized publication preserved; no implicit regeneration |
| Crash after admission before dispatch; unknown start; replacement Run | Recover/fence exact task, no extra generation/effect; held if unknown |
| Preparation failure/unknown effect/quarantined turn or authority revoke | No publish, no falsely known outcome; retain settled expense custody |
| Two writers / stale library base / SQL rollback at each write | No partial Library/scene/head/receipt; no historical rewrite |
| Kill after commit / lost SQL ACK | Exact receipt readback, no repeated publication/provider call |
| Historical reads after later publication/config/reference changes | Exact as-of view, no new calls; revoked access refused safely |
| Narrative-only abstract protagonist-free campaign | No required clock, actor, rules sheet, mechanics; no invented state |
| Workflow import closure and role tests | Deterministic native path, no browser/Node leakage, correct migration/financial authority; joint provider-free native proof first |

Future design-for-change tests: new narrator/viewpoint with same publication invariant; optional separate deterministic mechanic adding a captured checkpoint without Campaign importing all rules; clock-enabled commitments advance only accepted permission, no model polling; future fork from exact committed boundary with independent state and no copied execution jobs; shared play requires new membership/decision rights rather than treating owner ID or agent as all-powerful. These are credible changes, not requirements to build now.

## Next checkpoint

Refresh exact current main and read outstanding applicable knowledge/product/content schemas, historical FPC-D04 detailed contract and current gate owners. Converge ownership with DOM, LIB same-executor contract, STO mission/proposal, FND dispatch and WSP artifact custody. Resolve product repair boundary explicitly before integrated acceptance; do not present ratification of an undecided architecture. Then narrow exact E1 interfaces/DDL/negative proofs, self-defense, independent committee and visual owner decision. No source implementation, new package, live work or packet commission. Current preliminary investigation and offers may proceed in parallel; freeze dependent scope only after indispensable convergence.
