# API-E1-12 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Child exact history-only invocation | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `apps/agent-worker/src/client/proof.ts`, `apps/agent-worker/test/proof.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/src/client/proof.ts::runProofSession` first frame and entrypoint; existing history validator; `apps/agent-worker/test/proof.test.mjs`.
Algorithm: Accept fixed argv --history-only <missionId> <temporalRunId>, validate canonical mission UUIDv4 and Run UUID, no other args. Pass explicit historyOnly identity to runProofSession; after first frame, require exact history-begin and matching IDs before parseConfig/verifyBundle/connect or any start. Reject begin/malformed/other IDs before effects. No-arg existing proof behavior unchanged. Test direct child seam with counters: mutation frames with historyOnly yield refusal, zero connect/start; valid history still exact and no start.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Host lock and fixed discriminator | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-agent-client.mjs`, `tools/dev-environments/src/application/dev-agent-proof-session.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-client.mjs::verifyIdentity,withOwnedAgentExec,buildAgentExecArgs`; `dev-agent-proof-session.mjs::runSession,runHistorySession`; 10 record validator.
Algorithm: Under actual corrected slot lock and before beforeSpawn/intent, read valid retained apiFoundation field. Every phase including prepare/parked/incomplete refuses normal submit and unrestricted proof; invalid record refuses. Permit normal exact get/reconcile and fixed mode history with validated mission/run, build exact proof.js --history-only IDs, no arbitrary args. runHistorySession alone supplies fixed discriminator and matching frame, burst/malformed remain unrestricted proof mode. Re-read before spawn and final identity; no injected live hook bypass. Ordinary Worker slots preserve old behavior, historical exact history mode remains wire-compatible.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Fencing tests | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/test/dev-agent-worker.test.mjs`, `tools/dev-environments/test/dev-agent-proof-session.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-client.mjs`; `dev-agent-proof-session.mjs`; 10 record phase fixtures.
Algorithm: For every API phase test ordinary submit/burst/malformed refuse before intent/child; get/reconcile/history only allowed with exact current authority, history child argv fixed. Invalid record/lock race refusal; absent Worker-only unaffected. No arbitrary hook may make proof mode read-only by naming it. Assert no direct starts on all retained states.
Test: Root: node --test tools/dev-environments/test/{dev-agent-worker,dev-agent-proof-session}.test.mjs; after joined Worker build node --test apps/agent-worker/test/proof.test.mjs
Negative: Mutation first frame sent to history-only child never connects; no intent or spawn from blocked host routes.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
