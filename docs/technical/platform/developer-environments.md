# Development environments | identity, image authority, activation and failure contracts

**Selected Next E1 dev compatibility (2026-11-29; not implemented/qualified).** Keep the existing owned slot port-forward to `svc/game-web`, no additional Service/proxy/role, Tilt sole active template writer. Explicit `dev-slot` web profile, exact slot identity/derived namespace and `game-api` service binding; native bounded API rewrites including guarded v1, no foreign slot or fallback. HTTP `/healthz/ready` replaces web TCP readiness only as a coherent generation; keep existing selected pod/image identity, `/sign-in` public serving and complete slot backend gates. Health does not certify compiled generation. No new resource allocation, lifecycle or default graph changes. Staff cookies currently have a fixed loopback name: different ports do not isolate cookie jars. Multi-slot staff qualification uses isolated browser contexts and proves foreign-cookie refusal, not general slot cookie isolation. [Deployment contract](deployment-and-compatibility.md) owns profiles and release transition; [identity](identities-and-access.md) owns incarnation. Native app, dev slot and isolation proof NOT RUN.

**Local developer platform direction:** [composition and capability contract](local-developer-platform.md) and [permanent acceptance catalog](../../../infra/verification/CAPABILITIES.md). This document retains environment identity/lifecycle authority. Profile selection remains target-only until implementation and proof.

**Source ownership:** [infrastructure atlas](../../../infra/README.md) owns selected directory layout and release/development terminology. INF01–INF05 relocate source without changing current context, tenant or runtime identities. Existing paths below are observed baseline until corresponding Change integrates.

**Owns:** the selected technical invariants for development environment identity, capacity admission, image/deployment authority and safe park/release. **Does not own:** player/game behavior, the release cluster's acceptance tests, executable commands, or empirical proof. **Status:** selected architecture; distinguish observed DXK09 implementation (dated, baseline-bound reports) from unimplemented DXK10 target. A report below describes the revision it names, never the latest branch. **Reviewed against:** the owned-slot receipt at `d0e35b63` (2026-11-23). The earlier `e93f33c7` trial is failure evidence, not the current image path.

Human explanation: [Developer environments, illustrated](../../architecture/10-developer-environments.md). Exact operational route: [Dev runbook](../../runbooks/dev-worktree-stacks.md). Evidence: [DXK09 PROOF](../../../work/changes/archive/2026-11/infrastructure/2026-11-22--dxk09-isolated-parallel-development-stacks/PROOF.md). Resource-lifecycle implementation proposal: [DXK10](../../../work/changes/archive/2026-11/platform-operations/2026-11-23--dxk10-demand-driven-dev-lifecycle/CHANGE.md).

## Agent Worker E1 opt-in

**Source implemented and accepted at bounded scope (2026-11-29, `f81341694dc7412d42facf3df28073eb7bb3eafc`); native qualification NOT established.** Live observation so far: ordinary dev-2 provisioning (six workloads ready in 289.4 s), Agent Worker activation (397.6 s, immutable artifact on both Kind nodes) and the platform stdin correction. **Open owner defects:** (1) the v2 launcher leaves the legacy registry lease null while agent execution requires it (`agent-exec-lease` refused the first native `normal` case before any client started); (2) process observation must use the v2 session PID/start ticks, not the absent lease; (3) repeated expensive Agent Worker image builds need a fingerprint/cache investigation. Evidence: [run](../../../evidence/runs/2026-11-29-worker-runtime-e1.md); deferred [Task](../../../work/tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md). Selected contract: [Application contract](agent-worker.md) owns execution, lifecycle, memory envelope and proof. This environment owner retains exclusive slot allocation, explicit activation, image authority handoff and durable tenant/resource identity. Opt-in v2 attached slot only; one additional `agent-worker` Deployment, one replica normally, two only explicitly admitted for qualification. No extra default workload, Service, port, backing tenant, credentials or release changes. Never use old clients for an opted-in slot. Under existing slot/registry locks, persist optional role intent before build/create/activation, exact namespace and Temporal identities, actual returned Deployment UID and selected immutable image/bundle, and classify unknown/ambiguous effects as incomplete, never auto-adopt. Retain optional ownership after parking, independent of active session; default reactivation recognizes that resource at zero and does not start or delete it. Startup and Tilt use same admitted binding, Tilt sole active desired-template owner; no optional hot sync, rolling incompatible code, automatic scale or fallback. Existing default six/three graph preserved. Rollback/park stop only own fenced processes before scaling, require exact UID, zero desired and actual pod quiescence; pending/foreign/missing/mismatched evidence refuses release. Preserve all tenant histories. Recheck 4GiB host floor, extra limits/pending reservations and schedulable requests before build/activation; no evicting other slots or assuming node capacity sums are WSL headroom. Scope and planned realization: [WR-E1-05](../../../work/changes/archive/2026-11/worker-runtime/2026-11-29--wr-e1-05-owned-activation/CHANGE.md). No live authority granted.


## API Foundation E1 opt-in

**Selected 2026-11-29, owner-ratified; realization NOT RUN.** On explicitly selected attached v2 slot, `pnpm dev --instance dev-N --agent-worker --api-foundation` adds one `api-foundation` Deployment alongside admitted `agent-worker`; `--api-foundation-replicas 3` only for explicit capacity/qualification approval. Default six workloads/three services, release, existing web rewrite and global chart development replica limit unchanged. Same exact slot namespace and Temporal UUID, one nonroot Node process at fixed loopback 3004, no Service/Ingress/hostPort/forward, sidecar, token automount, secret env or RBAC. Exec-only bounded health probes and operator helper. [HTTP contract](http-api-and-client-contracts.md#private-developer-api-foundation-e1) owns wire and process behavior. Initial 100m/500m CPU, 128Mi/256Mi memory per API pod, one or three only. Host floor 4GiB plus combined pending optional limits, actual schedulable requests, no double count of active usage. Serialize heavy builds in the bounded E1 live operator campaign (no overlapping live factory operations), recheck capacity before build/activation; preserve DER04 canonical-reference publication locks, no global factory scheduler. No automatic fallback/eviction.

Durable registry owns slot/checkout/tenant/namespace and exact optional role/artifact records; verified active v2 session owns process incarnation, exact original PID/start ticks, matching checkout and generation. Null legacy lease is not a v2 refusal; any nonnull disagreement vetoes. DER-E1-01 (A1/A2) corrects authority, forward publication, cancellation/rollback; 02 (A4/A5) actual admitted Docker identity and fresh host/all-node/Pod identity; 03 (A3) independently observed process/log/metric continuity and quiescence. Use accepted joined 01–03 postconditions before API shared custody edits; DER 04 image factory/timing overlaps reconcile under exclusive ownership, not blanket Worker recovery gate; 05 physical-context optimization excluded. No second process authority, bare PID signal, fabricated stopped state or stale cached digest. Preserve DER01 durable pendingSpawn fence: pending/unknown cannot authorize startup, status-ready, exec or successful park, including historical parked base flags; only owning spawn transaction may settle it. DER03 cross-stage incarnation and complete log/watch evidence are required, not matching truncated prefixes. Re-read latest same incarnation under non-reentrant slot lock; publish/spawn/stop serial, settle actual children, unknown means incomplete. Actual Docker ID, node config/manifest/target and selected pod/container identity are distinct evidence. No host bundle hash equivalence assumption.

Separate `apiFoundation` v2 durable binding, phase `prepare-pending`, `create-pending`, `parked`, `activation-pending`, `active`, `park-incomplete` (absence separate). Strict exact keys, API Deployment UID, create attempt, namespace identities, desired 0/1/3, immutable API ref/fingerprint/Docker ID/all-node config/manifest/target and frozen manifest hash, exact compatible Worker Deployment UID/ref/digest/bundle/namespace. Reserve both optional roles together under synchronous registry CAS and one slot lock before builds; record create-pending before zero create, verify returned UID and zero/no Pods by fresh observation; never adopt/retry ambiguous creation. Tilt sole active template writer, frozen manifest exact bytes and no optional hot-sync. `offscreen-dev-workspace:api-foundation-<full fingerprint>` uses actual physical copied inputs, distinct target `api-foundation-runtime`; preserve existing filters, immutable publication and distribution; no fictitious bundle hash. Current broad installed/image closure and extra artifact cost are accepted limitations, not physical-context optimization authority.

Fresh API slot has no prior Worker binding or submissions. From API prepare-pending through active/parked/incomplete retain exclusive API mutation lane, deny ordinary Worker submit and unrestricted burst/malformed proof before intent/spawn under same slot lock; allow exact read-only GET/reconcile and child-enforced history-only proof. Never restore direct mutation merely on park, journal removal or missing session. Proven pre-effect rollback to absent alone permits old lane. Initialize and fsync private journal before first paired prepare intent under the same slot lock, only on verified fresh lane; missing journal after API custody exists refuses, never recreates. Operator helper fixed stdin frame, exact owned identity before and after child, same lock through child close and durable journal append; journal private regular non-symlink mode0600, bounded, full write/fsync intent before HTTP and ack/uncertainty before outcome consumption. Persist original synthetic input, UUID, exact identities and outcome; unknown freezes new starts, never reissue known UUID even after expiry. Permanently unresolved remains frozen. Three-pod proof 2/2/1 under one outer lock, all intents durable before dispatch, stop additional starts on uncertainty. No arbitrary command, URL or Pod. API process has no registry/Kubernetes authority.

Park stops owned Tilt and forwarder first under corrected same-incarnation custody, then API before Worker, exact UID/zero/no Pods and child settlement; never signal foreign process, delete tenant or release unknown ownership. Retain durable role and history even if active process session is released. Uncertain Temporal execution blocks new starts/incompatible replacement/reassignment, not emergency verified owned park. Same-artifact reactivation only if exact retained binding and verified custody; no in-place changed artifact or reverse lane migration in E1. Existing Worker-only slots unchanged. Native qualification: DER 01–03 + smoke -> full original Worker-only matrix -> retained immutable artifact and native history -> candidate compatibility replay (if changed bytes/pins) -> fresh API-exclusive slot under separate authorization. No proof inferred from source acceptance or readiness. [Worker](agent-worker.md#api-foundation-e1-shared-mission-compatibility) retains all original gates. Measure probe/exec overhead, actual per-pod cgroup p95 <=128Mi and peak <=217Mi, no OOM/restart, 60s idle/postload, 30 serial + 5 burst, bounded trend and combined host/Worker capacity; missing evidence NOT RUN. No paid calls or live permission in this contract.

## Boundary and topology

- One physical workstation can host two **different purposes**: `kind-offscreen-dev` for disposable developer application runtimes with durable tenant state, and `kind-offscreen-release` for cold/release/fault acceptance. They are not interchangeable; starting dev never silently mutates the release lab.
- Within the dev cluster, each `dev-N` identity has one Kubernetes application namespace, dynamic local port bundle, own process/session fences, distinct SQL database/login, scoped S3 identity/bucket, Temporal namespace/queues and auth secrets.
- Dev tenant admission reads one fixed JSON catalog projection (real OIDs, exploded ACL rows, effective CONNECT) and permits at most one extra exact CONNECT row for the verified CNPG monitoring role on approved databases; fresh tenant provisioning grants it on the closed slot database through a fixed `grantMonitoringConnect` operation. The tenant grant statement pattern is limited to the slot migration/runtime roles. See [database infrastructure](database-infrastructure.md#development-cnpg-monitoring-access-selected-2026-11-28).
- The shared SQL/S3/Temporal **servers** are not duplicated for every implementation worktree. A tenant is durable, but application Pods need not remain running.
- A Git worktree owns **source files**, not the durable identity of the environment. Explicit source attachment, reservation and active process lease are separate concepts. Current v2 implementation/acceptance details must be read from DXK09's active receipts; the fully decoupled commands remain selected DXK10 behavior.
- Four simultaneously healthy *full* stacks are a separate resource-capacity experiment, **not** a prerequisite for one or three Changes to perform source-only work.

## One owner for the active development image

The development image fingerprint hashes the pinned toolchain, Dockerfile, Dockerfile-specific ignore policy and actual COPY inputs (root workspace manifests, copied npm configuration, apps/packages/tools). Host-only infrastructure, verification and image orchestration scripts outside these inputs do not create new image generations. Changes to the Dockerfile COPY operands must reconcile the fingerprint input map and tests. The tools tree remains a conservative copied input until its image packaging is narrowed.

**Selected decision (2026-11-23):** Tilt is the only active development **Deployment Pod-template desired-state writer**. Image preparation creates or reuses the canonical artifact, distributes it to the required Kind nodes and verifies availability; it must **not patch or scale active Deployments**. Kubernetes performs rollouts from desired Deployment changes. Readiness must be observational, never a repair/controller loop.

```mermaid
flowchart TD
    Source["Source + pinned Docker recipe"] --> Build["Image preparation · build/reuse immutable artifact"]
    Build --> Load["Kind node distribution and identity verification"]
    Load --> Ref["Verified deployable image reference"]
    Ref --> Tilt["Tilt · one active Deployment image owner"]
    Tilt --> K8s["Kubernetes · ReplicaSet and Pod rollout"]
    K8s --> Check["Read-only readiness · Pod image, compile/process generation, dependencies"]
    Check -.->|"mismatch = NOT READY"| Report["Diagnostic and owned rollback, not silent repair"]
    Code["Source-only edit"] --> Sync["Tilt live sync / watched compilation"]
    Sync --> Check
```

**Landed correction:** image preparation writes a content-derived ref and does not patch Deployments. Tilt selects that ref. Readiness accepts a sibling tag only when the running container digest is on the selected image. The `e93f33c7` trial, where the loader also patched `offscreen.dev/image-generation`, remains the failure that this correction replaced.

The dev image copies the workspace trees but excludes `tools/dev-environments/src` and `tools/dev-environments/test` via its Dockerfile-specific ignore policy. These host-only trees are not workspace packages. Pod runtime modules under `tools/dev-environments/runtime` remain packaged and fingerprinted. Host UI and orchestration edits must not create a new image generation; real runtime edits must. Both Kind nodes remain required until the scheduling/distribution contract is separately changed.

**Selected image rules:**
1. Artifact identity must be content-derived and correspond to bytes actually loaded into the relevant Kind nodes. A mutable alias being present in `ctr images ls` is insufficient. Docker image config digest, OCI index digest, manifest digest and CRI image ID are different representations; only compare identities that have a proven mapping.
2. Prefer a content-addressed deployment reference and Tilt's custom-build output-reference handoff **if** the active Tilt/Kind custom-build contract supports it. This is an implementation option to verify, not a claim of current API usage. Do not invent a digest conversion or make a mutable alias into an 'immutable' label by renaming it.
3. The image loader **does not** patch Kubernetes Deployments, annotations or Pods; no ad hoc `kubectl delete pod` or polling reconciler may own deployment images.
4. Tilt is the sole owner of desired image selection **after the initial bootstrap handoff**. A startup reconciler may create owned Namespace, Services, Secrets and initial parked Deployments; the handoff must be explicit, and startup must not repeatedly overwrite Tilt-managed active Pod templates.
5. A new verified base-image generation selects a new image in the Deployment and rolls affected roles; an unchanged base generation must not cause needless rollout. Source live-sync updates the compiled/process generation without necessarily building a new base image.
6. Shared union-image content may be reused by Web, API, Authority and Worker roles, but each role retains its own source watcher and its own independent readiness. Image aliasing must not cause one slot or node to adopt another slot's desired state.
7. Readiness requires actual Pod runtime identity and loaded source/process generation to match the desired selection. `Deployment Available`, HTTP 200 or a Temporal worker's `RUNNING` log alone are insufficient. Startup and status share one slot observation (six roles, node image identity, remote compiled generation, in-pod web). A host URL is announced only after this process owns the forward and host HTTP succeeds on that port. The compile supervisor does not start a replacement runtime until the previous child exit is confirmed; a second stop timeout fails the supervisor and drops the ready receipt.
8. A failed image load, stale runtime, conflicting writer, or unverifiable identity returns an explicit failure and triggers **only the attempted owner's** bounded rollback when activation already began. Never conceal drift with a successfully returning `pnpm dev`.

**Source ownership map (baseline-bound realization, not proof of the latest branch):** the anchors below were inspected at the integration baseline; they locate the realization of each selected owner contract and do not themselves prove behavior.

| Concern | Current source anchor | Selected owner contract |
| --- | --- | --- |
| Runtime orchestration, status, process fencing | `tools/dev-environments/src/application/dev-lifecycle.mjs::runDevTiltLaunch` and `dev-status.mjs::printDevStatus`; `src/cli/dev-tilt.mjs` parses and dispatches | Lifecycle coordinator; cannot be a second live image writer |
| Reservation/session identity | `tools/dev-environments/src/domain/dev-environment-session.mjs` and `dev-worktree-{allocator,registry}.mjs` | Local atomic registry, owned sessions, not Git state |
| Cold slot reconciliation | `tools/dev-environments/src/application/dev-slot-startup.mjs::reconcileOwnedDevSlot` | Provision/bind initial slot resources; hand off active Deployments |
| Graph and initial Kubernetes objects | `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs::renderDevSlotAppGraph` | Consistent renderer and initially parked/bootstrapped objects |
| Tilt graph and application live sync | root `Tiltfile` with `infra/images/development/sync-plan.mjs` | Sole active deployment writer and source-update controller |
| Build and node imports | `infra/images/development/load-dev-slot-image.sh` (`--tilt-ref` for Tilt) | Consolidated preparation contract; no Kubernetes Deployment patch |
| Image fingerprint and reuse | `infra/images/development/image-plan.mjs` | Pure image planning; no hidden Kubernetes mutation |
| Current-generation verification | `tools/dev-environments/runtime/generation.mjs`, `status.mjs`, and `src/application/dev-status.mjs` | Read-only verifier, fail closed; one compile supervisor per compiled role |
| Worker runtime | `apps/worker/src/runtime/index.ts` | Temporal SDK and source/watch compatibility belong to worker runtime, not the image loader |

These anchors describe the inspected integration baseline and the local conflict, **not** a promise that the unintegrated image-refactor branch already follows the target.

## Distinct lifecycle operations

Selected contract: the operations below are independent and non-destructive unless stated. Realization at the reviewed source: `parseDevCliArgs` accepts `reserve` and `attach`, implemented as registry-only commands with focused tests (reported proof only; no install or live qualification is claimed). Provision, profile activation, release, and destroy remain selected future behavior.

| Operation | Permitted state change | Forbidden side effect |
| --- | --- | --- |
| Work on a Change | Source/tests only | Implicit environment reservation or startup |
| Reserve | Allocate unique local ID and port bundle atomically | Build, SQL/S3/Temporal provisioning, Pods, listeners |
| Attach | Change verified source binding | Live foreign session takeover |
| Provision | Ensure only needed owned tenant dependencies | Cross-slot DML or credentials; destructive reset |
| Activate(profile) | Start dependency-closed desired roles, verify all | Silent full-stack default for minimal request; routing to foreign services |
| Park/stop | Scale owned active roles to zero and terminate fenced owned processes | Delete tenants, secrets, namespace data or another session |
| Release | End idle reservation after ownership verification | Reassign durable tenant identity to another owner |
| Destroy | Separately authorized destructive disposal | Implicit call from stop, chat exit or Change archive |

Projected slot Secrets are create-only. Reads distinguish present, absent, and unreadable. An existing projected value must match its backing secret or the approved app input; a mismatch refuses with field names and writes nothing. Tokens already present as 48 hex characters stay; a token is generated only when that field is absent. Projection requires a selected owner and the in-process schema proof and does not allocate a slot.

SQL provisioning writes only the selected slot. Registered peer slot ids are a catalog allowlist: existing peer databases are proved and left untouched, and an unknown database refuses the write. Schema projection accepts only the in-process migration proof (slot and applied count matching the verified journal). The runtime role keeps SELECT on the dev schema-gate table and loses INSERT, UPDATE, and DELETE on that table after the migration role records the count.

Reservation, attachment, provisioning and activation are **independent facts**, not one exclusive state enum. Status must reflect all separately and must never mutate anything. Preserve PID + Linux process start ticks, Kubernetes UIDs, canonical checkout path and assigned ports. Do not infer a lease is dead solely from an agent session ending. Retained tenant IDs must remain fenced against reassignment after release.

## Capacity admission and failed-start rollback

**Selected admission and rollback invariants**

- A successful preflight is **not a reservation of memory**. Keep the existing 4 GiB full-start admission threshold pending separate measured evidence; no new capacity claim is made here.
- Evaluate available capacity and foreign owner/port/context conflicts **before** startup mutation. Source-only/unit tests require no Kubernetes activation.
- For a requested set of roles, **all required** roles and host endpoints must be current/healthy within a bounded window. Inactive optional roles are `INACTIVE`, not `NOT READY`; a missing required role cannot borrow another environment's service.
- Ordinary `pnpm dev` refuses a verified running owned session (PID and start ticks) and tells the operator to run `pnpm dev:stop` then `pnpm dev`. It does not replace that session. Occupied ports without a verified owned session refuse; an arbitrary listener is not labeled owned.
- One kernel flock per slot (`registryRoot/operations/<slot>.lock`) covers admission through initial readiness, and `dev:stop`. A second start or stop on that slot refuses immediately with a retry hint. The foreground launcher releases the lock after the session is published. Cleanup of a touched startup is one owned park; a second exit callback does not scale again. Claim parked only after the existing zero-replica predicate. Live cluster proof of this lock is not part of the source receipt.
- If startup fails after mutation, stop owned Tilt/forwarders and park the **entire attempted profile**. Claim parked only when desired replicas are observed at zero. If cleanup fails, emit `rollback-incomplete` with exact affected owned resources. Do not signal a foreign process, delete tenant data, leave healthy fragments running, or claim `PARKED`. A stopped or parked slot is not permission to dispose of it: stop never implies release, destroy or tenant deletion.
- Never reduce the safety threshold, force stop other Cursors, delete the release lab or hammer an unchanged failed admission in a retry loop. Agents defer work or use cheaper proofs until capacity changes.

**Dated observations and reported proof (DXK09, 2026-11-23; not current acceptance)**

- The observed two-full-stack peak was about 2.64 GiB `MemAvailable` and 3.38 GiB swap consumed on the 20 GiB WSL cap; a third full stack has not been demonstrated.
- Local DXK09 Cursor receipts report implementation of partial-start rollback with focused tests; live autonomous complete acceptance is still pending at this source checkpoint. DXK10 selectively activates only what is requested.

## Temporal watcher compatibility is separate

Historical branch report, not a current worker-thread result: the relay on pinned Node 24.19.0 and Temporal SDK 1.24.0 reportedly hit `RangeError: Invalid atomic access index` in a worker-thread callback. The in-flight branch reportedly enabled Temporal's supported `debugMode` only for `OFFSCREEN_DEV_WATCHED_COMPILATION === '1'`, and the worker reached `RUNNING`. **That log is not a workflow-task execution proof.** Main-thread workflow execution (`debugMode`) is a diagnostic aid that changes scheduling behavior and must not be mistaken for release parity. Preserve release behavior. The proof gap remains open: one real workflow task, stop/restart, and ideally native worker-thread operation must each be proved independently. Do not treat a worker compatibility issue as an image-generation problem.

## Readiness and evidence ladder

| Claim | Required evidence |
| --- | --- |
| Build/image preparation works | Clean Docker build plus exact node image identity |
| Image selection is correct | One writer, desired Deployment image, running CRI identity and no stale Pod |
| Source edit is current | Changed file → compilation → loaded process generation → endpoint behavior |
| Fully usable developer environment | All requested roles READY, host HTTP, own start/status/stop, data retained |
| Two agents are isolated | Two independent owned source edits, URLs, processes and tenants without cross-mutation |
| Capacity is adequate | Measured simultaneous workload with memory, swap, CPU and connection headroom |
| Game/release behavior works | Separate signed-in story, OAuth, cold-kind release and fault evidence; never implied by green Pods |

The ladder is binding. A green Pod is not the current process generation, DXK09/DXK11 focused receipts are not broad application acceptance, and a stopped slot is not disposal permission. Current proof belongs in [DXK09 PROOF](../../../work/changes/archive/2026-11/infrastructure/2026-11-22--dxk09-isolated-parallel-development-stacks/PROOF.md) and [STATUS](../../../STATUS.md), **not** in this selected design. If an implementation contradicts a selected invariant, stop and reconcile the owning contract; don't silently edit the contract to excuse the code.

## Contract dependencies

| Relation | Governing owner |
| --- | --- |
| constrained-by | [Documentation and status distinctions](../../../.agents/rules/documentation.md#documentation-is-the-product-bible--non-negotiable) |
| constrained-by | [DXK09 scope and real proof](../../../work/changes/archive/2026-11/infrastructure/2026-11-22--dxk09-isolated-parallel-development-stacks/CHANGE.md) |
| informative implementation proposal (not authority over this selected contract) | [DXK10 reserved/active/retained lifecycle packet](../../../work/changes/archive/2026-11/platform-operations/2026-11-23--dxk10-demand-driven-dev-lifecycle/CHANGE.md) |
| co-change | [Operator runbook](../../runbooks/dev-worktree-stacks.md) and [human diagram](../../architecture/10-developer-environments.md) |
