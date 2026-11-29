# WR-E1-04 | task queue

Base SHA: `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; recheck target before dispatch. Change state: READY (dependency-gated), not commissioned; selected task: none. Contract: [application](../../../../../../docs/technical/platform/agent-worker.md), [group](../../../../../designs/archive/worker-runtime/implementation-record/README.md). Shared path lock: parent; serial T01–T04; separate worktrees for parallel Changes.

## T01 | Distinct build target and recipe identity | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: 02 joined

May write: `infra/images/development/Dockerfile`, `image-plan.mjs`, `tests/dev-slot-image-plan.test.mjs`, `tests/packaging.test.mjs`

Must not write: default filter/alias layout; release image paths

Read: Dockerfile installed/deps/runner stages; image-plan fingerprintDevImageContext/UNION_ROLE_FILTER; 02 app package build

Algorithm: Factor install into `installed` shared stage; legacy deps builds same four filters, default runner remains last/default target unchanged behavior. `agent-build` FROM installed builds `pnpm exec turbo run build --filter=@offscreen/agent-worker...` once (03 later supplies main/client); `agent-runtime` copies compiled closure from agent-build, nonroot, no watchers, direct `node /app/apps/agent-worker/dist/main.js`, no check-packaging legacy watcher requirement in that target. Include all current COPY inputs and recipe/ignore/toolchain + explicit `AGENT_ROLE_FILTER` in full SHA256; export `agentArtifactRef(fingerprint)` => `offscreen-dev-workspace:agent-<64hex>`, no short alias, reject invalid. Existing union fingerprint may legitimately change when Dockerfile/lockfile changes; default filter/roles/output semantics unchanged. No build or artifact output until 06.

Test: fake fingerprint tests and packaging guard

Negative: different role/recipe/source => different fingerprint; no agent build in default target

Stop: new stage changes default runtime or image closure materially

Receipt: recipe source, focused tests

## T02 | Reuse image factory and Kind verification | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `infra/images/development/build.sh`, `load-dev-slot-image.sh`, `tests/agent-artifact.test.mjs`, `infra/images/distribution/kind-image-loader.mjs`, `kind-image-loader.test.mjs`

Must not write: no second installer, mutable alias, k8s apply/scale or release

Read: build.sh computeDevImageFingerprint/ensureDevArtifact, loader fingerprint flock, distribution validateRefForProfile/ensureKindImage/inspectKindImageOnNode

Algorithm: Add explicit internal `--agent-artifact dev-N` mode to existing loader, dev target only, no generic arbitrary ref/flag. Hold existing full fingerprint flock through pre/post-build fingerprint and distribution. New role branch uses target agent-runtime and exact full tag. Existing tag if fingerprint label mismatch refuses, never overwrites; absent build to temporary unique tag, compare recomputed fingerprint then publish exact tag under lock. Read actual bundle/receipt from admitted image via short network-none `docker run --rm --entrypoint node` read-only hash/receipt (no daemon), validate exact pins and hash, record `digest` exactly as existing loader `inspectHostDigest` (`docker image inspect --format {{.Id}}`), which its `ensureKindImage` compares to node `targetDigest`, not node `configId`. For agent refs only, enforce the strict all-node gate inside `ensureKindImage` before any export/import: every verified node mapping is truly absent or has `targetDigest === digest`; any conflict or unreadable/malformed/ambiguous inventory refuses the entire operation. Recheck host digest and absent mapping immediately before each import under the existing full fingerprint lock; never import over an existing mapping (exact target reuse only). Validate final exact target on all nodes; `configId` and `manifestDigest` remain distinct verified node fields for runtime observation. Preserve default/release loader behavior, no alias reconciliation. Return one JSON {ref,fingerprint,digest,bundleSha256,nodes} on success, no credentials, no partial success. Preserve old loader args/path and no runtime desired-state mutations. Refuse release use in validateRefForProfile; extend only exact agent ref regex.

Test: PROOF tests faked shell/docker/kind

Negative: foreign/malformed ref, stale recipe during build, digest/receipt mismatch, same configId but different targetDigest on either node (including second node) refuses before any export/import/tag/deployment operation; cache hit no build; no default aliases changed

Stop: actual loader lacks safe exact identity or collision protection

Receipt: mock receipt and test negative

## T03 | Optional dev chart binding | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `infra/workloads/render.mjs`, `infra/workloads/chart/values.schema.json`, `templates/_helpers.tpl`, `templates/deployments.yaml`, `infra/workloads/tests/{render,workload-chart}.test.mjs`

Must not write: generic replica override list, release/development default profile docs/values semantics

Read: renderWorkloadDocuments, assertBindingsOverlayPermitted, Helm schema + helpers dev labels/security, 03 env contract (frozen)

Algorithm: Internal optional `bindings.agentWorker` exact object {ref,bundleSha256,namespaceId,replicas,memoryProfile}; ref exact agent full hash, hash 64hex, namespace UUID, replicas integer 0/1/2, memoryProfile lean|fallback. Reject any extra field, release or public --values injection. Render one dev Deployment agent-worker only in all/deployments section, exact slot/owner labels, selector app=agent-worker plus slot; replicas given, Recreate strategy (no surge, no mixed generation), direct Node command, imagePullPolicy Never, 45s termination, 100m/500m CPU, memory lean 256/512Mi fallback 384/768Mi, same nonroot/security as dev helpers, no token/service links/envFrom/secret mounts/ports Service. Explicit env matching 03 namespace/profile/address/queue/hash and downward Pod UID/name, startup/ready/live paths port 3003 with 2/2/10s period, timeout1, failure thresholds50/1/3. No HTTP public route. Render default unchanged; internal binding cannot authorize activation.

Test: Helm render tests with exact baseline compare

Negative: wrong namespaceId/hash/image, replicas3/fractional/unknown profile, release binding or public values reject; no extra env, volume, service

Stop: chart cannot preserve default semantic equality

Receipt: parsed manifest assertions

## T04 | Graph projection seam | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T03

May write: `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs` renderDevSlotAppGraph/assertRenderedGraph only, `tools/dev-environments/test/dev-slot-app-graph.test.mjs`

Must not write: inventory live validation, Tilt render callers, status, park/startup (05)

Read: renderDevSlotAppGraph(slotId,input,options), assertRenderedGraph, 04 chart optional binding

Algorithm: Extend options with validated agentWorker binding, forward to existing Helm renderer only when present; assertion exact selected inventory six or seven in declared order and three services; all existing protections remain. Cold/active distinction represented via replicas 0/1/2, no implicit defaults to opt-in. Do not modify validateOwnedSlotInventory/assertSlotOwnership live functions until 05; no current caller selects optional argument.

Test: PROOF focused graph/render tests

Negative: default output exactly unchanged, optional graph exactly one additional Deployment, no foreign namespaces/secrets

Stop: unexpected current graph contract drift

Receipt: dormant renderer and test receipt
