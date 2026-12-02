# D06 | Execution landscape and first architecture decisions

**Standing:** investigation / provisional recommendations, not frozen or ratified. Source inspected at main `bda47276fc89eb1e097c7108b9e8f2ce2f8ed6e2`; refreshed at `60f2ced5e2e9e53317c845de1e1560c4b6f95cd8` (D09 embodiment/specimen and minutes only in intervening compare). [Design entry](README.md) · [Initial direction](DIRECTION.md). No local dirty paths or worktree visibility, no runtime tests or implementation permission.

## 1. Existing mechanisms: retain, adapt, or leave alone

| Source anchor (paths relative to repo root) | Actual observed behavior | D06 implication |
| --- | --- | --- |
| `packages/outbox/src/schema.ts`, `enqueue.ts` | Compact UUID notice, topic, operation UUID, availability, lease and delivery time. `enqueue(tx, notice)` inserts on conflict then checks exact topic/operation. | Reuse this transactional-intent mechanism; D04 proposes same server operation UUID as notice ID. No second admission database or broker. |
| `packages/outbox/src/relay.ts:createOutbox` | `claim(topics)` selects eligible undelivered row under `FOR UPDATE SKIP LOCKED`, installs fresh UUID lease and 30s availability; `acknowledge` updates only matching lease and undelivered row. Acknowledgement currently returns no affected-row count. | Lease protects delivery attempt, not execution or publication. Evaluate exact receipt/ack semantics and expired lease behavior; do not infer delivery ownership from claim alone. |
| `apps/worker/src/outbox/relay.ts:relayOne,runRelay` | Claim, external send, ACK; exception leaves lease to expire. Polls after unsuccessful step with 1s abortable wait. No DB lock across send. | Retain pattern. For new topic, successful send means verified execution handoff, not merely an RPC that returned or a duplicate error. |
| `apps/worker/src/outbox/dispatch.ts:deliverOutboxNotice,resolveStartWorkflowId,resolveWorkflowIdReusePolicy` | Static legacy topic map; operation vs notice ID varies by topic. Storyteller topics allow failed-only reuse; other starts reject duplicate. Any `WorkflowExecutionAlreadyStartedError` swallowed, no run or start-payload comparison. Optional generation-existence test guard can return without sending and cause ACK (source explicitly warns against production use). | Do not reuse legacy dispatch semantics verbatim or add the new topic to this permissive route. Preserve existing behavior for existing topics. Reuse narrow pure patterns only; D06 requires exact-run evidence and no false ACK. |
| `packages/domain/storyteller-developer/src/client-primitives.ts:startOptions,acknowledgedRunId,assertExactDescription,decodeExactStart` and `apps/agent-worker/src/client/execution.ts` | Fixed developer workflow/profile; FAIL/REJECT_DUPLICATE, one attempt, exact acknowledged Run, start identity and original input checks; bounded client observation. | Useful precedent, not a generic narrative codec or a persistent handoff receipt. Do not import developer profile as real campaign authority. |
| `packages/foundation/temporal-runtime/src/host.ts:openTemporalHost` and `client.ts` | Native Worker + Client lifecycle; separate Node client-only acquisition and namespace predicate. Host owns connection/namespace, consumers own Workflow and Activity semantics. | Reuse accepted host; relay can use existing borrowed or client-only acquisition when actual lifecycle ownership permits. No new Temporal wrapper framework. |
| `apps/agent-worker/src/config.ts:parseConfig`, `runtime/daemon.ts:createDaemon,workerOptions`, `build-bundle.ts` | Only `synthetic-e1` and `agent-worker-e1-v1`; exact dev namespace identity and credential refusal; static synthetic plugin, prebuilt verified bundle, capacity and drain lifecycle. Bundle checks actual resolved package identity/pins. | Introduce an explicitly selected and separately admitted narrative workload if reusing the app. Do not relax synthetic admission, add credentials to it, or put incompatible workflow histories on its queue. Existing worker is not already an application composition root. |
| `packages/ai/agent-core/src/missions/contracts.ts`, `runtime/execute.ts:executeMission`, `workflow.ts` | MissionV1 string input, versioned static definition/tool names, text or typed failure; execution inside workflow uses admission, context assembly, registry, SDK generation and bounded ledger. | Generic loop belongs to Core, not D06. D05 typed result/observation contract cannot be achieved by casting text or adding a second loop. |
| `apps/worker/src/activities/storyteller-distributed-execution.ts:createStorytellerDistributedExecutionActivities` | Fetches exact task and root, refuses provider mode, reads saved result before claim, holds an existing unsaved claim, hashes and saves scripted result. | Preserve narrow read-before-effect and explicit ambiguity principles. Legacy claim identity and saved-result conflict classification are not proof for D05 delivery/observation identity. |
| `apps/worker/src/activities/storyteller-distributed-control.ts:createStorytellerDistributedControlActivities`, `packages/story-engine/src/storyteller/saved-generation-publish.ts:createStorytellerSavedGenerationPublish` | Private publication call; distinguishes published/already published, stale, blocked and refused; saved generation adoption before authority publication. | Reuse separation of execution and publication, not generation schema or legacy mechanical state machine. D04/D02 own successor transaction. |

Canonical constraints: [execution and delivery](../../../../docs/technical/platform/execution-and-delivery.md), [generation and publication](../../../../docs/technical/storyteller/generation-and-publication.md), [Agent Worker](../../../../docs/technical/platform/agent-worker.md). Native Temporal/Core E1 prior proof remains bounded (5/5 + 29/29); hard process loss, real SQL outbox effects and funded inference are not certified by that proof. Worker native qualification deferred. No source or native proof upgrade in this investigation.

## 2. Prefer transactional outbox + native Temporal, not a new job engine

The decisive requirement is atomic acceptance of a domain command and its delivery intent, followed by recoverable cross-system orchestration. D04's proposed opening transaction already writes `narrative.operation.v1` with server operation UUID as notice and operation ID. Its proposed server package stays Temporal-free. D06 should consume that seam, not perform a second admission. D09's updated [embodiment](../api-operation-admission-delivery/EMBODIMENT.md) explicitly excludes direct Temporal start by HTTP and derives public receipt/version from D04.

```mermaid
sequenceDiagram
  participant A as D04 authority
  participant DB as SQL
  participant R as D06 relay
  participant T as Temporal
  participant W as D06 workflow / Activities
  A->>DB: commit operation + notice
  R->>DB: lease notice / read immutable capture
  R->>DB: record exact start intent before RPC
  R->>T: start stable Workflow ID
  T-->>R: acknowledged Run or ambiguous result
  R->>T: verify exact existing start if needed
  R->>DB: persist verified binding then ACK notice
  T->>W: execute under exact bound identity
  W->>DB: save exact terminal delivery and eligibility evidence
  W->>A: publish reference, not arbitrary result
  A->>DB: one fenced publication transaction
```

This is a candidate causal sequence, not a claim that Workflow cannot run before the relay receives acknowledgement. Native polling may start immediately. First effectful Activity must wait for or establish the same verified SQL run binding under an agreed protocol; a missing binding is not permission. Consider self-registration from an Activity with verified trusted execution provenance versus bounded waiting for relay binding. Resolve before selecting protocol. An outbox ACK is not publication and does not prove execution has begun.

| Option | Judgment |
| --- | --- |
| Direct start from request | Reject as sole path: crash after SQL admission and before start loses dispatch; crash after start and before commit can produce unauthorized work. |
| Existing SQL outbox + Temporal | Preferred: atomic durable intent and native durable control flow; design the missing exact binding and reconciliation. |
| SQL-only job state machine | Unnecessary replacement for multistep execution; consider only for a separately identified single bounded job that needs no workflow. |
| New broker / scheduler | No observed requirement; adds another delivery and recovery boundary without solving SQL-to-Temporal acknowledgement ambiguity. |

## 3. Dispatch correctness: the hard seam

Candidate identity model: D04 owns `(owner, clientOperationId)` and globally unique server operation ID, captured mission ID, exact immutable purpose/pins and reserved scene ID. D06 owns mapping to one logical execution: namespace name + immutable namespace UUID, stable Workflow ID, expected type/queue/start schema and input commitment, admitted artifact/recipe compatibility, and exact Run ID when verified. The exact codecs, row shape, and generation/retention policy are not selected here. Do not make client key, lease ID, attempt number, timestamp or provider ID into the workflow identity. Prefer one stable v1 Workflow identity derived from admitted operation/mission; one logical run in the bounded E1; no automatic Workflow restart, reset, Continue-As-New or replacement Run. Activity retries remain separately classified by effect safety.

Before first possible RPC, persist a single execution start-intent identity under authoritative admission/fencing; a relay crash cannot erase the fact that a start might have been sent. This is execution custody, not a new command ledger. A successful start receipt must bind the exact acknowledged first Run and verified start identity; duplicate/ambiguous start requires exact reconciliation before success. Do not rely on exception-name matching alone. Verify actual native namespace, type, queue, Workflow ID, exact Run and versioned start argument against persisted intent. Reject mismatch and unknown/malformed evidence; do not ACK as delivered. If original Run is known, never resolve by latest Run or replace it. A stale relay may observe the same result but cannot overwrite a binding or ACK a successor lease.

**Retention is a real correctness boundary.** Temporal duplicate refusal is not an everlasting ledger. If an attempted start may have succeeded but history is missing, `not found` does not prove unsent. Define a finite verified same-ID start/reconcile window within the admitted namespace's retention and exact native conflict semantics; outside that window, hold/uncertain and reconcile, never create a fresh run on absence alone. Known never-dispatched intent can be started within the agreed policy; a crash between recording intent and sending is conservatively ambiguous. Namespace recreation, expired history and incompatible artifact must fail closed. Need pinned SDK/server verification before choosing concrete window or start options. Existing receipts remain recoverable in SQL despite history expiry; no deletion/reuse of admitted identities in E1.

| Failure boundary | Required discrimination |
| --- | --- |
| Admission commit before relay starts | One durable notice available, no caller dependency. |
| Relay leases then crashes | Lease expiry enables same intent; no second command. |
| Native start succeeds, response lost | Exact identity reconciliation; same Run, no new mission. |
| Native start occurs before binding persisted | Activity cannot bypass missing binding; coordinated recovery establishes it. |
| Binding persisted before ACK, lease expires | Duplicate relay validates existing binding; only matching current lease ACKs; no effect replay. |
| Duplicate or history mismatch | No success ACK; safe diagnostic and bounded reconciliation/hold. |
| Missing history after ambiguous start | Never equate absence to known unsent; no replacement Run. |
| Publication succeeds, response lost | D04 returns existing exact historical receipt even if head advances. |

## 4. Physical composition candidates

Default investigation choice: one narrative workload hosted by the renewed Agent Worker app, native workflow in deterministic bundle, server-side Activities and separately owned relay composition in Node. Reuse application DB and server packages, not raw authority table mutation. Prefer co-locating relay and worker initially if their resource, lifecycle and grant boundaries permit; otherwise a small separate process role using the same execution composition, not a new orchestration service. This is a hypothesis; actual package graph, deployment/DER activation, pool credentials and lifecycle census must precede selection.

- Direct in-process calls to D04/D02 server ports from trusted Activity composition reduce network and extra auth seams; domain packages retain SQL transaction authority. Compare private RPC only if deployment/credential isolation, authority composition or existing host requirements justify it. Never grant a generic executor raw DB/objects/provider handles. D04 server is proposed, not implemented; inspect actual renewed owner package and transaction ABI before freezing this choice.
- Preserve synthetic Worker profile unchanged. New workload needs explicitly versioned queue/type, compatible bundle/build identity and fail-closed routing; no mixing incompatible histories by convenience. Verify actual native startup/readiness, shutdown, relay drain and credential isolation in the selected topology. Existing `daemon.ts` binds a synthetic plugin statically, so composition changes are real work, not a config flag.
- Minimize data copied into Temporal history: use compact opaque references and commitments for admission/start, custody and publication. Current Core passes string input and model/tool data through workflow; never claim reference-only history for the real agent path without mapping actual plugin payloads, converter, replay, retention, visibility, disclosure and size limits. A provider-free fixture can exercise ref-only orchestration without claiming full Core integration or privacy proof.

## 5. Counterpart offers: precise meaning before exact ABI

D04's [architecture](../campaign-scene-authority/ARCHITECTURE.md) is still proposed. It retains one operation per base, terminal rejected/published, active slot on hold/uncertainty and monotonic version. D06 offers the following logical evidence/behavior, not a frozen DTO or database schema:

| Boundary | Offer and owner |
| --- | --- |
| D04 admission -> D06 | Read exact committed operation/mission capture and notice; no unauthenticated starts, no caller-supplied route. D04 controls operation eligibility, active slot and current actor/resource semantics. |
| D06 execution -> D04 status | Evidence-bearing exact operation/mission/run transition, expected version and safe reason; D04 applies legal transaction-fenced status change. Unknown observation does not fabricate a new domain status. D09 exposes only D04 safe receipt. |
| D05 terminal -> D06 | Persist exact preparation commitment, actual trusted invocation/observation history and delivery ID; same identity/same bytes replays, changed bytes or crossed history refuse. D05 owns body interpretation. |
| D06 -> D04 publication | Supply sealed result reference and verifiable custody/eligibility, not raw callback JSON. Validate against exact scope/current active slot in publication transaction. Eligibility mutable under cancellation/grants/settlement must be transaction-fenced or immutable under an explicitly agreed policy, not a stale precheck. |
| D02 seal | D05 validated body commitment -> D02 selection/evidence seal -> D06 final envelope commitment -> D02 prepared adoption -> D04 publication. No self-referential digest. D02 owns grants, revision bytes, stage and selection. |
| D03 financial receipt | D03 owns grants, attempt/settlement and uncertainty; D06 can reference exact eligibility only. Neither workflow success nor cancellation authorizes a paid resend or releases unknown liability. |

D04 proposes no player-facing cancellation/regeneration in its first evolution. D06 should distinguish technical cancellation/interruption from business cancellation. Browser disconnect has no effect; no new user cancellation route, no silent freeing of consumed choice, and no inferred remote rollback. Design native cancellation of permitted Activities, recovery from partial effects, and authoritative hold vs uncertainty before freeze.

## 6. E1 slice and next decision

D06's independently useful candidate: durable admission-to-run binding plus exact private delivery/custody and publication coordination for opening and continuation under provider-free, contract-faithful ports. If real D04/D02/D05 contracts are ready, integrate within E1 rather than artificially splitting. If not, prove a bounded isolated component using a fixture that enforces identity, scope, stale frontier, failure and idempotent publication; real composition absent/denied. A fixture cannot claim M1: M1 demands actual renewed browser, D04/D02, native worker and real Storyteller mission with fixture model, not an arbitrary synthetic result.

The D05 [integration owner](../../../../packages/storyteller/NARRATIVE-INTEGRATION.md) records real Core and D03 gaps. D03's planned direct/read-then-result fixture recipes are not a general typed Storyteller recipe. Generic schema/registry/loop extensions belong to Agent Core evolution; guarded recipe and effect admission belong to D03 successor. Do not implement them inside D06 or use legacy provider bypass. Determine whether to select separate evolutions or a tightly scoped joint construction later; no automatic commission.

**Next checkpoint:** settle the identity and custody state model, exact handoff/persistence ownership (including ACK fencing and initial Activity race), trusted publication eligibility port and D09 safe projection. Produce a small fault-sequence specimen discriminating ambiguous start, expired lease/history, crossed terminal delivery and lost publication ACK. Inspect actual pinned vendor APIs, relevant outbox/legacy/native tests and package/deployment closure before freezing exact protocol; no vendor behavior asserted beyond inspected source/recorded evidence. Then choose physical composition and proof boundary. D04/D05/D09 counterpart changes remain their owners' work; communicate this offer, do not edit their dossiers in this patch.

Knowledge receipt: [durable operations](../../../../.agents/knowledge/durable-operations.md#4-synchronous-async-and-workflow-patterns), including external ambiguity, supports outbox + workflow over direct start/new engine; the deciding constraints are SQL atomic admission, multistep recovery, remote ambiguity and effect custody. A simpler SQL-only component could be justified for an independent single short task, or separate process for demonstrated credential/isolation needs. Minimum useful evidence is an actual transaction and native fault-sequence proof with exact run/receipt equality and negative cases, not a successful synthetic happy path.
