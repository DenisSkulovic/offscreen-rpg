# API-E1-11 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Role-specific Helm template | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `infra/workloads/chart/templates/_helpers.tpl`, `templates/deployments.yaml`, `values.schema.json`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `infra/workloads/chart/templates/_helpers.tpl::offscreen-app.validate,offscreen-app.doc.deployment.agent-worker.dev`; `values.schema.json` bindings.agentWorker; `apps/api/src/foundation/config.ts`.
Algorithm: Add exact bindings.apiFoundation {ref,namespaceId,replicas} dev-only, full API ref, UUID and 0/1/3, require explicit Worker binding. Separate Recreate Deployment name/container api-foundation, exact slot/owner/profile labels and selector, imagePullPolicy Never, existing nonroot security helpers; automountServiceAccountToken:false, enableServiceLinks:false, one container/no sidecar, no Service/Ingress/hostPort/forward. Fixed node --max-http-header-size=16384 /app/apps/api/dist/src/foundation/main.js, seven fixed config envs PROFILE synthetic-e1,NAMESPACE,NAMESPACE_ID,ADDRESS,QUEUE,POD_UID,POD_NAME (Downward API), no secret/envFrom. Requests100m/128Mi limits500m/256Mi, grace30s. Exec health fixed compiled probe startup/ready/live, period2/2/10s, timeout2s, startup failureThreshold10, readiness1, liveness3. No global dev replicas override or release change.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Frozen manifest and graph | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`, `Tiltfile`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs::readFrozenAgentManifest,renderTiltDeploymentDocuments,assertRenderedGraph,validateOwnedSlotInventory,assertSlotOwnership`; `Tiltfile` agent conditional; 10 record.
Algorithm: API env triple OFFSCREEN_DEV_API_FOUNDATION_BINDING/MANIFEST/MANIFEST_SHA256; exact binding slotId,namespace,namespaceUid,namespaceId,deploymentUid,ref,replicas; private file api-foundation/<slot>.json under session root, hash exact bytes and verify rendered role/template/no exposed service, no partial env. Owner verifies Worker compatibility before publishing. Add API conditional to graph and inventory (explicit retained UID, zero/no pods when unselected, absent actual foreign named role refusal); exclude optional API from bulk create. Tilt k8s_resource api-foundation only when frozen verified binding rendered; no custom build/live update. Preserve existing optional agent and default/release outputs.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Render and inventory fixture | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/test/dev-slot-app-graph.test.mjs`, `tools/dev-environments/test/dev-tiltfile-split.test.mjs`, `infra/workloads/tests/api-foundation.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `infra/workloads/chart/templates/deployments.yaml`; `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`; `Tiltfile`.
Algorithm: Use existing offline helm render fixtures (no cluster) default 6/3 and release baseline equality, Worker-only unchanged, API 0/1/3 valid, reject API without Worker, invalid ref/replicas/partial env/hash/path/foreign UID, no API Service/probe host exposure, no credentials or RBAC; exact frozen bytes. No direct template writer.
Test: Root: node --test infra/workloads/tests/*.test.mjs tools/dev-environments/test/{dev-slot-app-graph,dev-tiltfile-split}.test.mjs
Negative: No API role in unselected or release graph; malformed/foreign binding refuses before render.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
