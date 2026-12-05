# FND-D01 E1 | First-consumer integration working draft

**Standing:** owner-launched 2026-12-05; investigation checkpoint, not a frozen candidate or review submission. Repository `DenisSkulovic/offscreen-rpg`, `main`, observed twice at `6142776f9b05aa74cbaad4777c3922ea8006d43d`. Wave V launch/preparation `737b5d7c877486ce3d47834652d766c94ab58e00`. Read-only immutable GitHub retrieval; local HEAD/dirty paths and native resources unobserved. No source edit or test execution. All paths below refer to the observed baseline unless a distinct evidence revision is named. Existing canonical owners and predecessor findings govern. The catalog belongs to central custody; no queue, package map or other dossier edit.

## 1. Target and scope hypothesis

Make one actual product operation executable with the accepted foundation. No new FND runtime package, application framework, generic job abstraction, new ledger, agent engine or scheduler. The prepared [STO](../storyteller/README.md), [CAM](../campaign/README.md), [DOM](../game-domain-decomposition/README.md), [LIB](../library/README.md) and [WSP](../workspace/README.md) dossiers and Storyteller/Campaign visions support a *provisional*, solo narrative-only opening and continuation: authenticated player, exact resource/decision identity, pinned knowledge and effective settings, bounded creative turn, validated structured proposal, separate atomic domain publication. Opening alone is the smallest positive vertical specimen; continuation is its diagnostic contrast (stale decision and source revision). Neither product scope nor package allocation is ratified by FND. Keep phase/ownership choices with their owners.

Recommendation to counterparts: complete-only result plus durable, authorized status polling for the first long-running turn; no streaming, chat thread, vector service, assistant delegation, code mode, MCP, scheduler or generalized memory. Reconsider streaming only when an actual UI requirement or measured latency establishes need. Do not copy fixture caps into production policy. For a genuinely short one-call consumer, compare in-process execution; do not make a Workflow a mandatory dependency of every model call or Library/Workspace operation. If admitted work must survive browser/process loss, use the already selected native Temporal path, not a bespoke poll-worker or queue framework. Exact workload choice depends on CAM/STO requirements; no dormant Worker activation.

## 2. Source and acceptance inventory (facts, not a recertification)

| Owner | Actual source / manifest | Recorded evidence and remaining boundary |
| --- | --- | --- |
| Agents | `packages/ai/agents/package.json` exports `./turn` and `./composition` only. `src/turn/index.ts`: `runTurn`, `TurnPorts`; `src/composition/index.ts`: `assembleAgent`, `resolveBindings`, `bindLocalTool`, skills. `src/turn/ports.ts` is type-only AI SDK vocabulary. | Wave IV E1-A source, offline. `generateStep` and `invokeTool` supplied by trusted caller, not built-in production inference or domain authority. No root export, provider object or framework addition. |
| Models/LLM | `packages/ai/models/package.json` exports only `./package.json`; `src/execution/execute-generation.ts` private `executeGeneration`, `openProposalLane`, `stepOperation`; `src/execution/stream-guard.ts` private. `ai@7.0.183`, OpenRouter adapter 3.1.0 and Temporal 1.24.0 test dependencies. | `packages/ai/models/CONTRACT.md`: 66 unit + 26 isolated proposal-lane cases; real adapter offline, not real provider. LLM-D01 README records complete-generation acceptance with conditions and offline streaming R01 at `ddb2bba0e`, integrated `b06a95db9`; L-G01 native/live NOT RUN, no need to reopen for complete-only. C01 and LLM-IR conditions retained. |
| Usage | `packages/commerce/usage/src/index.ts` exports only `inspectOperation` and read types, `./db` seven tables. `src/operations.ts`: private `openOperation`, `reserveAttempt`, `closeOperation`; `src/dispatch.ts`: `authorizeDispatch`, `consumePermit`, `createPermitVault`. No public mutation. | [USG dossier](../usage/README.md) supersedes stale source-only README text: native G03 14/14 on each PG17/18, DB 12/12 each, actual lost COMMIT before/after server commit, effective ACL and fresh/upgrade proof; G04 candidate `254c32768` integration approved, no ordinary migration executed. USG-D01-02 at owner-accepted `2abd13dbd`: released `state_mismatch` recovery corrected, U2-G02 native 18/18 PG17; `reported_conflict` recovery remains held under USG-R01-H02/C01. Do not claim full finite recovery or actual domain authority. |
| ENT / AUTHZ | `packages/commerce/entitlements/src/index.ts` exports `resolveEligibility`; package manifest retains three historical subpaths, not authority to use them for a funded path. AUTHZ is domain-owned source-free contract. | Pure evaluator selected at `26e18f5764376b597cae81880ed93b6fa8cc02ed`; AUTHZ selected at `d20fd36e0352692ede07593d44452aa7c4908ff6`. Actual association, scoped predicates, writer/lock census, nonmoney reservation, and G-AUTHZ-01–04 / G-ENT-01/02 remain open. No task-bound grant selected. |
| Native durable | `packages/ai/models/test/integration/agent-turn-durable.test.ts` and `durable/agent-turn.workflow.ts`, `durable/activities.ts`: native Workflow/Activities; actual Activity `Info` supplies owner; one attempt; no continue-as-new. | Models README records D1–D8 29/29 (~55s), ephemeral isolated CLI 1.10.1. Synthetic Usage/commit log; no actual tool Usage-fence verify endpoint; skill state per process. Wave IV integrated at preparation baseline. This is native specimen evidence, not H02 release. |
| Worker | `apps/worker/src/main.ts`: prints `Worker has no compiled workload.` and exits 1. Manifest has no runtime Temporal SDK dependency. | Dormant refusal, no workload. App composition only. No queue, namespace, deployment or role activation. |
| DB/AuthN | `packages/foundation/db/src/index.ts`: `createDatabase`; `packages/platform/authn/src/auth.ts`: `drizzleAdapter(db, { provider: 'pg', schema })` lacks selected `transaction: true`. | DB component evidence separate from actual consumer authority. AuthN source correction and version/deadline/error/OAuth/revocation proof owned by AuthN; before external activation. No OAuth in Worker. Native role/migration/unknown-COMMIT and release-security gates remain applicable. |
| Text/storage | `packages/foundation/text-versioning/src/index.ts`: `TextVersioning`, `TextRevisionRef`; `packages/foundation/object-storage/src/index.ts`: `ObjectStorage`, `S3ObjectStorage`, `putIfAbsent` result type. | Text Versioning v2 offline, real S3 conditional-write/recovery OBJ G02–G04/DOC H02 NOT RUN. LIB owns meaning, references, authorized collection membership; WSP owns isolated working files. Neither belongs in FND. |
| Web/dev | UI-D01 and DEV-D01 dossiers, [verification programmes](../../../../docs/technical/platform/verification-programmes.md). | Preserve G06/DEV-06 and actual native consumer/activation gates, not inferred from source or mechanism tests. DEV E2 optional services; no need to require Redis or S3/Temporal for a DB-only development start. |

Canonical text still contains older selected/not-constructed passages. Read actual manifests/source and dated owner receipts rather than treating stale standing as current runtime or rewriting predecessor docs. Record discrepancy to central custodian, not a duplicate acceptance. H01 source-retirement clauses were released only for the explicit AGF-00 owner D1/D2 scope; retained financial obligations and historical evidence are not erased. C01 remains Critical; no nominally free external inference exception.

## 3. Prioritized gaps and provisional owner offers

| Priority / gap | Actual missing seam, minimum direction | Owner / held decision |
| --- | --- | --- |
| P0 Consumer contract | Exact stable task, actor/resource, action, revisions, accepted proposal and failure/status semantics. Need a real owner before defining adapters or task storage. | CAM/DOM with STO; FND coordinates. Missing signed-off requirements blocks a frozen integration design, not independent domain research. |
| P0 Trusted generation | Map existing `TurnPorts['generateStep']` to private proposal lane via narrowly curated Node-only Models composition; no raw credentialed model export, no per-domain transport, no new SDK facade. One admitted task lane, explicit open/observe/close, current manifest/step validation. | Models/LLM + Usage. Exact exported constructor/port and allowed family edges not selected. Need inspect `ProposalLanePorts`/native mapping and ledger contract jointly; resolve no bypass/cycle. |
| P0 Authority + financial dispatch | Explicit unique local-user payer association; actual owner predicates and locks; complete task envelope, exact decimal conservative bound, physical reservation, acknowledged one-use exact-wire send, lossless receipt and closure. | USG/ENT/AUTHZ + domain/Models/DB. C01, G-AUTHZ-01–04, ENT, USG-R01-H02 and inherited LLM conditions. `reported_conflict` open. No task-bound grants, caller-selected payer, arbitrary callback or widened financial DML. |
| P0 durable task | Domain owns task admission/status and publication. Native Workflow calls same turn and owner functions through Activities. Use stable Workflow ID and exact Run, not retry-as-new; explicitly reconcile durable admission vs start uncertainty. | Actual domain workload owner + Worker/Temporal + Usage. H02; domain task/Workflow start ownership and recovery must be decided, no generic task ledger. |
| P1 storage/publish | Pinned authorized inputs, selected artifacts, immutable bytes staged separately; a single native domain transaction checks expected revisions and adopts selected refs. Orphan cleanup policy belongs to storage/Library owner; no cross-system atomicity claim. | LIB/WSP/CAM/DOM; OBJ/DOC native proof before reliance. No automatic publication from agent/workspace. |
| P1 authenticated delivery | Thin Nest adapters to domain command/query, authorized status and final result, no browser/Worker auth grants. Native TanStack Query polling with bounded cadence while pending is a candidate, not an accepted UI contract. | API/Web/domain and AuthN/DB; preserve G06, DEV-06, external activation holds. |
| P2 optional | Streaming, persistent threads, memory, retrieval pipeline, MCP, delegation, code mode, scheduler, messages. | Remain deferred absent named requirement. No wholesale reactivation. |

## 4. Representative seam and safe dependency direction (illustrative, not code)

```text
HTTP/session -> domain admission -> stable admitted task + pinned inputs
                                     |
                        explicit native Workflow start (if durable)
                                     |
                       Storyteller-defined turn / tools
                       @offscreen/agents/turn
                         |                      |
               generateStep (Activity)      invokeTool (Activity)
                         |                      |
                Models owner lane         authorized owner functions
                         |                      |
              Usage / ENT / domain facts   Library read / Workspace scratch
                         |
                exact guarded SDK send [C01 held]
                         |
                    settled outcome / proposal
                         |
              domain revalidation + atomic publication
                         |
                  authorized durable GET
```

Existing public contract is `generateStep(request: StepRequest): Promise<StepObservation>` with operation/step/logicalAttempt refs, native instructions/messages, exposure, final-only/terminal and remaining caps. `invokeTool` has ordinal, effectKey, toolName, untrusted toolCallId, bounded JSON input. Preserve that vocabulary. Generation port closure may be created in a trusted Node composition; it binds owner facts and exact admitted operation, not data from a prompt/browser. An illustrative caller receives **only** that function and a bounded lifecycle seam, never a provider, permit or finance writer. Do not expose private functions by deep import. For now the proposed producer name, argument/return types of the lifecycle seam, exact export subpath and Models↔Usage graph are intentionally unresolved, not implementation instructions; resolve through existing owners against actual private interfaces and ACL, with no second service or DI container. Apps assemble the concrete host, packages own operations; no game terminology in Models, Agents, Usage, Library or Workspace.

### Critical boundary sequence (inherited, not a replacement protocol)

- Domain admits exact action with identity from trusted AuthN and current scoped owner reads; binds stable task and immutable resource/revision tuple. Real payer association and policy derived from current authoritative facts, never inferred from OAuth or user input. Entitlement is not authorization or money. Whole-task monetary and applicable nonfinancial reservations serialize at existing owners; no network under locks.
- At T0/T1/T2 reuse Usage finance-first lock `714092631`, stable root order and fresh reads from same native executor after locks, DB clock and matching immutable identity/revisions. Authority writers serialize on relevant roots; no root-to-finance upgrade. Need actual domain SQL/role/privilege/writer census before final choice, including absent-child and first-association races. No broad DML/role escalation.
- Models alone validates trusted route/version/price, native SDK options/header allowlist, exact final serialized body/digest, bounds/redirects/retries/downloads and policy, including actual provider-side privacy. SDK normalization of missing usage to zero is not authoritative. Reserve exact conservative price × maxima with ceiling, no caller-invented allowance; fresh acknowledged `reserved -> dispatch_committed` transition mints a process-local nonserializable one-use permit, synchronously consumed at that exact wire. No re-mint after readback/duplicate/lost ACK, no retry after uncertain dispatch. Use one physical attempt per selected logical step for the initial proposal until the inherited retry conditions are proved; counters never reset across runs.
- Preserve exact effect/receipt and original financial evidence, bounded redacted error facts, lossless decimal cost, unknown vs zero distinction. Known billed invalid output is not success. Unknown holds the operation and stops new work/publication; recovery observes original custody, never replays generation blindly. Settlement is allowed for already-incurred liability after loss of access, not new disclosure. Cancellation stops new starts; known/unknown effects are retained. `reported_conflict` recovery remains with USG.
- A valid result is only a proposal. Domain performs fresh resource authorization, expected-revision and legal-state checks, validates schema and admits selected Library changes in the same SQL transaction where applicable; stale/foreign/unknown refuses without publishing. Do not publish from a partial stream, agent text, scratch write, or the mere completion of a Workflow.

### Native workload-specific candidate

If domain owners select durable opening/continuation, reuse explicit SDK `proxyActivities`/`Worker.create` and the existing Workflow-safe `runTurn`. The specimen is evidence of this mechanism, not a production host to copy wholesale. Workflow input must be a minimized task/pin/manifest reference and bounded safe data selected by owner; actual `Info` is the identity of `(namespace, workflowId, runId)` in Activity, never caller supplied. A stable domain task maps to one financial operation; same-Run worker replacement can replay, new Run/continue-as-new/reset cannot inherit authorization. At start admission, resolve exact task idempotency, admission-commit-before-start crash, lost start acknowledgement, existing-ID conflict, owner recovery and stale terminal results explicitly; no generic outbox/scheduler by default. Need proof that the domain's finite recovery route works without another execution or lost durable task. Domain schema and exact idempotency/Workflow start contract remain open pending CAM/DOM. Activities executing potentially paid or mutating work use `maximumAttempts: 1`, bounded heartbeat/start/schedule-to-close, cancellation drain/readback; native replay and versioning strategy must be compatible with admitted histories. Encrypt/minimize payloads, establish namespace access/retention, no credential/permit/private actor/payer/closure in history. Real tool fence must be tested, not inferred from fixture commit log. Worker role uses explicit native composition, fixed measured limits, drain/readiness/health, dedicated least-privilege credentials and actual namespace/task queue; exact names/caps, payload codec and deployment config are held decisions, not assumed defaults. No role activation, no generic dispatcher.

## 5. Physical footprint (provisional; zero runtime files in this handoff)

```text
packages/ai/agents/                         = reuse existing turn/composition
packages/ai/models/
  src/execution/execute-generation.ts       = reuse private lane / owner correction if required
  src/...                                   ~ minimal trusted SDK/guarded composition; exact path TBD
  package.json                              ~ curated Node export/runtime deps only when selected
packages/commerce/usage/
  src/operations.ts, dispatch.ts            = preserve private money/permit authority
  src/settlement.ts, admin.ts               ~ existing-owner recovery obligations
  package.json                              ~ narrowly trusted composition seam if selected
packages/commerce/entitlements/              = reuse pure eligibility; actual facts elsewhere
packages/domain/<actual task owner>/         + proposed owner operation/activities/workflows (if durable)
packages/domain/storyteller/                 + candidate mission definition and proposal schemas
packages/platform/{library,workspace}/       + counterpart candidates, not FND scope
apps/worker/src/main.ts                     ~ existing dormant composition root only on H02 release
apps/api/src/modules/<actual capability>/    + thin authorized command/query mapping when selected
packages/web/<actual capability>/            + screen/hook if selected by product/UI owners
packages/foundation/{db,text-versioning,object-storage}/ = reuse; qualify named real needs
```

No new framework or package. Above are owner offers, not a permitted write list, dependency graph acceptance or source plan. Candidate paths are not asserted to exist. Exact exports, edge/manifest changes, file counts and proof ownership depend on the missing consumer contracts. No deletions/moves or predecessor rewrites selected.

## 6. Proof ladder (future assigned work, NOT RUN by this designer)

| Layer | Positive | Discriminating negative / oracle |
| --- | --- | --- |
| A actual domain, provider-free | Real domain opening/continuation and real Agent public APIs with deterministic test-owned step/tool ports; persisted proposal and authorized publication. | Invalid output, stale decision/pin, unauthorized mount/read/publish, duplicate/unknown commit, cancelled/unknown turn publish nothing. Test path cannot enable a production fake/permissive credentialed lane. |
| B native integrated custody | Actual domain/Usage DB operations and real pinned SDK against isolated synthetic HTTP, actual native roles/migrations/ACL. | Revocation-first zero send; T2-first at most one; lost COMMIT ACK zero remint; wrong wire/route/header/owner no send; missing usage unknown, known billed invalid result retained; cap/race/association insertion; released/stray conflicting evidence recovery and original settlement after revocation. No actual provider. |
| C native durable real consumer, if selected | Actual Workflow bundle + real owner Activity operations, native owned Temporal, isolated PG/storage as needed. | D1–D8 discriminating tests for the actual workload, not simply rerunning fixture: replacement same Run, wrong/new Run, lost start ACK, crash after effect/commit, replay/version, tool fence, cancel/drain, bounded history/private sentinel/codec and retention; cleanup. |
| D actual UI/native environment | Current authenticated GET status/result plus duplicate-safe command, database-only and required optional native services under authorized disposable roles. | Foreign/absent same response, revoke-before-delayed disclosure, no browser server imports, no implicit provider or shared-service fallbacks; relevant AuthN/OBJ/DEV/UI proof. |
| E bounded activation | Separately approved real account, route, privacy and budgets; C01/H02 etc closed at applicable scope. | No external inference, even free, while any indispensable gate open; real provider/production operations require separate explicit permission and proof. |

No test has run in this session. Existing native receipts are historical evidence at their own revisions; never relabel them as B/C/D/E PASS. A and B may progress independently of C when their actual seams are selected. No payment, Stripe, credits or migration of existing resources required for the proposed synthetic scope.

## 7. Counterpart offers (pending, not agreements)

| Counterpart | Requested decision / fact |
| --- | --- |
| DOM | Which package owns admitted task and publication? Exact allowed dependency directions, no cycle between Campaign and Storyteller. Name first consumer, not a generic engine. |
| CAM | First opening/continuation state and stable idempotency tuple; atomic publication and expected revisions; need for background durability/cancel/status and crash-gap recovery; actual AUTHZ roots/writers and actor-payer binding owner. |
| STO | Minimal `StepRequest`/`StepObservation` usage, terminal schema, trusted definition and manifest/pin resolution, tool effect list, attempt/time/token ceilings, whether stream/long-lived context is truly needed; no unbounded fixture defaults. |
| LIB | Exact pinned view/revision access and delayed disclosure, caller-transaction adoption seam, current versus historical view, narrow permissions and native storage prerequisites. |
| WSP | Isolated scratch/draft lifetime, restart survival requirement, read-only source projection, selected artifact handoff, no automatic publication; no assumed Workspace/Library dependency. |
| Existing Models/Usage/ENT/DB/Worker/host owners | A narrowly trusted callable composition preserving C01, exact role/ACL/permit and current policy checks; resolve `reported_conflict` recovery, actual native workload/host proof, inherited findings and remaining activation obligations. Coordinate through central custodian; do not edit their dossiers or self-accept their seams. |

No peer reply observed in this session; prepared visions/dossiers are provisional input, not counterpart approval. Requests above are offers to be relayed via the existing Wave V coordination, not messages claimed sent. Independent research continues while affected cross-owner decisions remain unresolved.

## 8. Next measurable milestone and stop conditions

This checkpoint records the first source/gate census, concrete integration gaps and counterpart requests. Next: read current counterpart findings when published, inspect exact selected private lane/Usage port contracts and actual authority schema/writer roots; obtain exact first workload and task/terminal contracts, compare native minimal alternatives with pinned SDK behavior and settle a bounded cross-owner design. Review actual dependency/role graph and native privacy/recovery requirements. Only then freeze a candidate, perform self-defense, seek independent review and visual owner ratification. Missing task ownership, approved payer/authority facts, unresolved trusted port graph/privileges, actual native/funded proof and recovery are explicit affected-scope stops; no construction or paid agent dispatch. Continue unrelated design work; no blanket foundation recertification. No new queue or approval gate.
