# API-E1-03 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Move common primitives | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `packages/domain/storyteller-developer/src/client.ts`, `src/client-primitives.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/src/client/execution.ts::sameMission,verifyExact,startRaw,isRunId`; `apps/agent-worker/src/diagnostics.ts::Refusal`; `packages/domain/storyteller-developer/src/profile.ts`.
Algorithm: Extract Refusal class unchanged to client-primitives, plus WORKFLOW_TYPE, WORKFLOW_EXECUTION_TIMEOUT, isRunId (canonical lowercase UUID), `startOptions(workflowId,queue,arg)` with exact existing fields, `acknowledgedRunId(handle)` validated or null, `assertExactDescription(raw,identity)` (type/queue/workflow/run), `decodeExactStart(rawEvent,identity,expected|null)` (same enum/name, attrs, one payload, default converter, parseMission, derived ID, sameMission; returns MissionV1 or existing Refusal codes), `isNotFound`, `isDuplicate`. Keep existing field comparison and refusal codes. Expose typed primitives through client.ts, only Node export imports converter and Agent Core root; profile independent. API stricter event-id/page/status and budgets belong 04, not legacy changes.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Worker wrappers, unchanged process semantics | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `apps/agent-worker/src/client/execution.ts`, `apps/agent-worker/src/diagnostics.ts`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/src/client/execution.ts::verifyExact,startRaw,Window,observe`; `apps/agent-worker/src/diagnostics.ts::classify`; `packages/domain/storyteller-developer/src/client-primitives.ts`.
Algorithm: Import shared functions into existing CLI implementation and re-export old WORKFLOW_TYPE/WORKFLOW_EXECUTION_TIMEOUT/isRunId; replace local exact description/start event and start options/ack/classification predicates, not deadlines or result waiting. Full fetchHistory still reads first event and rejects absent/malformed. Preserve exact existing Classification/result fields, record callbacks, malformed raw proof path, duplicate/uncertainty mappings, `Refusal` identity: diagnostics imports/re-exports same shared class so instanceof checks and old tests continue. Do not move SDK logger, process IO, CLI main or Worker runtime. No app-to-app dependency.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Lock in primitive behavior | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `packages/domain/storyteller-developer/test/client-primitives.test.mjs` (new), `apps/agent-worker/test/client.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/test/client.test.mjs`; `packages/domain/storyteller-developer/src/client-primitives.ts`; `apps/agent-worker/src/client/execution.ts`.
Algorithm: Add table-driven exact type/queue/ID/input/profile/payload count/converter negative, old duplicate and lost acknowledgement shape, malformed proof raw start options retained. Test no normalized input and no alternate UUID/start; keep old tests. No weakening existing CLI fake fixtures. 08 executes shared and Worker test gates.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
