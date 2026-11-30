# API-E1-10 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03 → T04; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | API-specific record and transitions | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `tools/dev-environments/src/domain/dev-api-foundation.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/domain/dev-agent-worker.mjs` validators/transitions; `docs/technical/platform/developer-environments.md#api-foundation-e1-opt-in`.
Algorithm: Exact record keys version:1, namespaceUid, temporalNamespaceId, deploymentUid, createAttemptId UUIDv4, phase, binding, desiredReplicas, manifestSha256, workerBinding, journal. Journal exact required on every phase; schema/transition and pre-effect rollback in [JOURNAL-CUSTODY §§1–2](../JOURNAL-CUSTODY.md). API binding exact {ref,fingerprint,digest,nodes}; each node exact configId/manifestDigest/targetDigest validated against corrected distribution receipt; workerBinding exact {deploymentUid,ref,digest,bundleSha256,temporalNamespaceId}. prepare-pending first UID/binding/manifest null, workerBinding null until acknowledged Worker; retained prepare keeps acknowledged identity. create-pending full binding/workerBinding, UID/manifest null; parked UID/full bindings, replicas0, retain established manifest; activation-pending/active UID/full binding/manifest, replicas1|3. park-incomplete retains every known identity, uncertainty, no invented UID. Same namespace and exact Worker binding required when known; transition from known UID cannot replace UID/artifact/Worker; absent rollback only explicitly proven header-only pre-effect custody per shared contract. Reject unknown extra keys/phase/identity; separate absent from unknown.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Registry transaction and attached v2 guards | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/domain/dev-worktree-registry.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/domain/dev-worktree-registry.mjs::validateRegistryV1,validateRegistryV2,compareAndWriteAgentWorker`; `dev-api-foundation.mjs` new.
Algorithm: Add strict attached-v2 apiFoundation validation, v1 and unattached refusal. `readApiFoundationRecord`, `compareAndWriteApiFoundation` follow existing slot lock + sync registry lock, exact expected predecessor, preserve sibling fields/slots. Add explicit `compareAndWriteOptionalRoles({registryRoot,slotId,lockHandle,expectedAgent,expectedApi,nextAgent,nextApi,admit,noUnknownMutation})` for paired reservation/rollback only; validate both, same namespace, Worker compatibility, sync capacity predicate before write, no Promise under registry lock. No registry format bump or generic role map. No clearing API lane without proof. Implement checkpoint-specific same-phase CAS and durable v2 writeRegistry publication per [JOURNAL-CUSTODY §1](../JOURNAL-CUSTODY.md); keep prior CAS signature and non-API slot fields. Actual source `writeRegistry` currently lacks fsync; ensure all v2 registry writes use durable publication. No new lock or registry file.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Session and selection contract | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/src/domain/dev-environment-session.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/domain/dev-environment-session.mjs::parseDevCliArgs,resolveDevEnvironmentSelection,readEnvironmentSession,writeEnvironmentSession,assertSessionAgentWorkerMatchesRecord`; `dev-api-foundation.mjs`.
Algorithm: Add strict apiFoundation session {binding,deploymentUid,desiredReplicas,generation,workerBinding}; exact durable record match, generation positive, current verified v2 process authority untouched. Flags --api-foundation and optional --api-foundation-replicas 3 (default1), only explicit up of attached v2 slot and --agent-worker, one Worker replica; reject duplicate flags, new/unattached/v1/release and replicas without opt-in. No default allocation or active wiring until 13–16. Retained record present but unselected remains explicit, not absent.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T04 | Domain fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T03 accepted source receipt.
May write: `tools/dev-environments/test/dev-api-foundation-record.test.mjs` (new), `tools/dev-environments/test/dev-worktree-registry-v2.test.mjs`, `tools/dev-environments/test/dev-environment-session.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/domain/dev-api-foundation.mjs`; `dev-worktree-registry.mjs`; `dev-environment-session.mjs`.
Algorithm: Table all phases, illegal transitions, UID/Worker mismatch, strict node IDs, null vs absent, v1/unattached, flags, sibling CAS preservation and combined predicate refusal with unchanged bytes, lost lock; preserve old fixtures. Table journal header checkpoint validation, immutable device/inode/attempt, phase transition preserves watermark, exactly +1 advance only with explicit flag, no ordinary reset/rewind, lost CAS/lock; inject registry temp fsync/rename/directory fsync failure and assert no successful return; verify sibling role survives. 15 owns real file continuity.
Test: Root: node --test tools/dev-environments/test/{dev-api-foundation-record,dev-worktree-registry-v2,dev-environment-session}.test.mjs
Negative: No invalid/foreign/unattached record, failed CAS changes no bytes; no lane clearing on park.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
