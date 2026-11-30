# API-E1-09 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Image target and fingerprint | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `infra/images/development/Dockerfile`, `infra/images/development/image-plan.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `infra/images/development/Dockerfile::installed,agent-build,agent-runtime,runner`; `infra/images/development/image-plan.mjs::fingerprintDevImageContext,agentArtifactRef`.
Algorithm: Add API_FOUNDATION_ROLE_FILTER=@offscreen/api..., API_FOUNDATION_BUILD_TARGET=api-foundation-runtime; exact full ref offscreen-dev-workspace:api-foundation-<64 lower hex>. New api-foundation-build FROM installed, turbo build exact filter; api-foundation-runtime FROM base, same nonroot copy semantics as agent; CMD node --max-http-header-size=16384 /app/apps/api/dist/src/foundation/main.js. Keep runner last and default unchanged. Fingerprint actual copied inputs with new role/target, no reduced hash or host bundle. Verify compiled main, probe and operator helper (16) at joint image proof.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Immutable publication and load route | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `infra/images/development/build.sh`, `infra/images/development/load-dev-slot-image.sh`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `infra/images/development/build.sh::computeAgentImageFingerprint,ensureAgentArtifact`; `infra/images/development/load-dev-slot-image.sh` agent branch; DER04 joined shell contract.
Algorithm: Add fixed --api-foundation-artifact dev-N exact arity, reject any other cluster/ref/alias; use full fingerprint lock, recompute before build and publication, validate label and actual immutable Docker ID on hit; build temp tag on miss, refuse if canonical appears/conflicts or context changes, no overwrite. Preserve DER04 canonical union prefix lock (union-<16hex>.lock) and full agent lock through distribution and final receipt; API uses api-foundation-<fullhex>.lock. Extend DER04 no-overwrite/recompute hit and publication checks to API. Heavy builds in this bounded E1 are serialized by the single live operator commission (no overlapping image-build/activation campaigns on the workstation; confirm no in-flight old/new factory before admission); no new global factory lock or scheduler. Recheck combined capacity before each build under slot custody; no mixed-version cooperating factory runs. Preserve existing role/timing and stdout receipt. Invoke fixed api-foundation-artifact loader command only.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Strict API node receipt | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `infra/images/distribution/kind-image-loader.mjs`, `infra/images/distribution/kind-image-loader.test.mjs`, `infra/images/development/tests/agent-artifact.test.mjs`, `infra/images/development/tests/load-dev-slot-image.test.mjs`, `infra/images/development/tests/dev-slot-image-plan.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `infra/images/distribution/kind-image-loader.mjs::validateRefForProfile,ensureKindImage,ensureAgentArtifact`; DER02 joined fresh identity contract; existing agent-artifact tests.
Algorithm: Extend strict immutable dev-only ref admission to API role; require exact ref/fingerprint label/immutable Docker ID; preflight actual required-node target mapping before any import, conflict/unreadable refuses; same final actual all-node evidence and host recheck as corrected Worker loader, not config-ID equivalence. Return exact {ref,fingerprint,digest,nodes}, no bundleSha256; CLI fixed arity. Fixtures fake Docker/Kind operations: conflict on second node before first load, retarget during build/export, repeated hit zero builds/load, no API alias, release rejection, actual target mismatch. Reuse DER04 publication tests rather than duplicate.
Test: Root: node --test infra/images/distribution/kind-image-loader.test.mjs infra/images/development/tests/{agent-artifact,load-dev-slot-image,dev-slot-image-plan,packaging}.test.mjs; bash -n infra/images/development/build.sh && bash -n infra/images/development/load-dev-slot-image.sh
Negative: No tag/load after unknown or conflicting immutable identity; no default/Worker/release filter drift.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
