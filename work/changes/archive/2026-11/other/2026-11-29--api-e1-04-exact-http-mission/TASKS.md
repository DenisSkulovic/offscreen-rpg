# API-E1-04 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Typed adapter and start path | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `packages/domain/storyteller-developer/src/http-mission.ts` (new), `packages/domain/storyteller-developer/src/client.ts`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/domain/storyteller-developer/src/client-primitives.ts`; `packages/platform/temporal-runtime/src/client.ts`; `docs/technical/platform/agent-worker.md#api-foundation-e1-shared-mission-compatibility`.
Algorithm: Export `MissionReply` discriminated union (`accepted|running|completed|denied|failed|cancelled|terminated|timed-out` success with IDs and only outcome/code as appropriate, or `not-ready|already-started|start-uncertain|execution-unknown|execution-mismatch|observation-unavailable` error code only), `RpcScope { rpc<T>(fn:()=>Promise<T>):Promise<T> }`, `createImmediateMissionClient({client,namespace,namespaceId,queue,namespaceRefusal,onNamespaceMismatch})` returning submit/reconcile/get accepting scope + canonical request. Pass namespaceRefusal from @offscreen/temporal-runtime/client at API composition (no extra leaf dependency). Fixed queue/address supplied by validated config; verify namespace through scope before every command; namespace failure pre-start not-ready, observation unavailable, mismatch marks fatal owner. No new SDK calls outside scope. submit create canonical Mission (validation before scope at HTTP), derive ID, use shared startOptions through one scoped native call, valid ack -> accepted exact IDs; duplicate -> already-started, missing run or any error after dispatch -> start-uncertain. No automatic start retry/cancel/eager. Scope refusing before dispatch cannot claim admitted.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Exact read and close-event projection | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `packages/domain/storyteller-developer/src/http-mission.ts`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/domain/storyteller-developer/src/client-primitives.ts`; `work/designs/open/api-foundation/RUNTIME.md#r1--exact-immediate-observation-not-a-long-poll`; `apps/agent-worker/src/client/execution.ts::reconcile,verifyExact`.
Algorithm: Reconcile candidate only via getHandle(workflowId,undefined,{followRuns:false}).describe; validate candidate run ID; GET uses supplied exact run. Then exact handle describe; compare shared identity and known status. Use native connection.workflowService.getWorkflowExecutionHistory({namespace,execution:{workflowId,runId},maximumPageSize:1,waitNewEvent:false,skipArchival:true,historyEventFilterType: ALL_EVENT}) within same scope; no token or second page. Require one event, exact eventId 1 (native Long/string safe conversion, no unsafe number), use shared decoder/expected canonical input for reconcile. Empty -> unavailable, malformed/mismatch -> mismatch, not-found -> unknown. RUNNING return immediate. COMPLETED/FAILED/CANCELED/TERMINATED/TIMED_OUT: one CLOSE_EVENT request same exact run/bounds, positive event ID, expected event type and attrs, no nonempty successor ID, completed one result payload parsed strictly via default converter and parseResult; terminal failure static code workflow-failed/workflow-cancelled/workflow-terminated/workflow-timed-out. PAUSED, continued-as-new, unknown enum, status/close disagreement, raw/oversize/invalid payload fail closed; no payload/failure details projected. Description is point in time. Never call result/fetchHistory or use start handle for reads.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Native request shape fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `packages/domain/storyteller-developer/test/http-mission.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/domain/storyteller-developer/src/http-mission.ts`; `work/designs/open/api-foundation/PIN-PROBE.md#targeted-follow-up`; `apps/agent-worker/test/client.test.mjs`.
Algorithm: Instrument injected exact getHandle, native scope, history service; record all calls and request fields. Test valid ack, running (zero close calls), all terminal states, latest candidate only reconcile, mismatch input/type/queue/run/namespace, empty/extra event, wrong eventId, successor, unsupported status, malformed payload, missing history, transport, duplicate, no ack. Assert no start in read, no result/fetchHistory, exact one-page request and total call budget. Never make network call. 08 executes.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
