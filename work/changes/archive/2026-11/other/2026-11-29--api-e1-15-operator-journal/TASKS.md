# API-E1-15 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Journal file custody and strict read | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `tools/dev-environments/src/application/dev-api-foundation-journal.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-proof-session.mjs::openRunJournal,readRunJournal,appendJournal`; `docs/technical/platform/developer-environments.md#api-foundation-e1-opt-in`.
Algorithm: Implement [JOURNAL-CUSTODY §1](../JOURNAL-CUSTODY.md) exact header and checkpoint/file validation. Export `initializeFreshApiJournal({registryRoot,slotId,slotLock,namespaceUid,temporalNamespaceId,createAttemptId})` returning verified `{createAttemptId,journal}` (reuse header attemptId only on caller-proved fresh lane); `openApiJournal({registryRoot,slotId,slotLock})` rereads bound record and exact prefix, returns handle with current record/fold/checkpoint and closes descriptor explicitly; no recursive lock. Use existing `parseStrictJson` export; refuse empty/missing/replaced/truncated/extra suffix. Expose `verifyApiJournal` read-only open/close returning validated fold and record for 13/14. All file reads bounded and no file recreation when record exists.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Intent and settlement fold | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-api-foundation-journal.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/domain/dev-api-foundation.mjs`; preceding journal file custody; canonical environment contract.
Algorithm: Each intent {v,n,type:intent,opId,missionId,workflowId,input,slotId,namespaceUid,temporalNamespaceId,apiDeploymentUid,apiImageDigest,workerBinding,podUid,at}; validate exact IDs, canonical synthetic input, derived ID and current role binding. Ack/unknown/refused/not-dispatched settlement exact keys {v,n,type,opId,at,runId} for ack; {v,n,type,opId,at,code} for others; observation {v,n,type:observation,opId,at,runId,state,outcome? ,code?} with exact state-dependent keys. Duplicate proof intent {v,n,type:duplicate-proof,opId,originalOpId,podUid,at} must reference existing acknowledged exact intent; duplicate result exact static code, no second Run. Every settlement linked by opId; ack includes exact runId, unknown static classification, refused only verified pre-effect status; duplicate classified unknown pending reconcile. Observation records exact mission/run and validated state/outcome; reconcile unknown start only with original exact input and native verified run, append ack before consuming outcome. 404/unavailable/mismatch cannot resolve unknown; known ack running does not freeze. Unknown or intent without settlement freezes all new starts; any known UUID never normal reissue including refused/expired. A separate fsynced proof duplicate attempt references existing ack, not a new normal intent; if unexpected ack/unknown preserve uncertainty and fail qualification, never retry; only owner-authorized proof mode. Implement `appendCommitted(handle,record)` and reserved-space fold in [JOURNAL-CUSTODY §2](../JOURNAL-CUSTODY.md): full write/fsync then durable registry checkpoint CAS before dispatch/credit, exact readback; poison on uncertainty. Maintain returned record, not stale checkpoint. Exact known-Run equality; repeated running/identical terminal reads do not consume reserved settlement capacity. Never log input or history. Permanently unresolved remains frozen; no manual clear/rotation.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Journal fault fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/test/dev-api-foundation-journal.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-api-foundation-journal.mjs`; `dev-agent-proof-session.mjs` journal fixture patterns.
Algorithm: Disposable temp dir and fake fs failure injection; valid intent/ack/reconcile fold, lost response/crash intent, malformed/truncated/duplicate key, bad permissions/symlink/wrong inode, size bound, fsync/write failure, wrong tuple/UUID/run, duplicate refusal, not-found cannot resolve, no reuse after terminal. Verify byte prefix retained and no dispatch after write/validation failure. Execute complete JOURNAL-CUSTODY §3 fault matrix, including valid empty replacement after ack/unknown, same-inode valid-prefix truncation, new inode copied bytes, header conflict on fresh process, crash after fsync before CAS, reserved-space reconciliation after full admission, wrong known Run. Use actual temp files + injected CAS/fs faults and independent open.
Test: Root: node --test tools/dev-environments/test/dev-api-foundation-journal.test.mjs
Negative: Any uncertain prefix or incomplete intent prevents new starts; no destructive repair.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
