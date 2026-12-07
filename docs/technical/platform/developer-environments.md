# Developer environments

The objective is independent developer work on one workstation, without duplicating every backing service or sharing another developer's credentials, data or processes. This is a local engineering platform, not the game deployment design.

## Ratified DEV-D01 E2 development target (2026-12-04)

Owner accepted [the exact defended E2](https://github.com/DenisSkulovic/offscreen-rpg/blob/0a725f19a0d4fb85e6a278f85a3596459672bdba/work/designs/open/development-platform-services/E2-DRAFT.md) at `0a725f19a0d4fb85e6a278f85a3596459672bdba` after [independent pass 02](../../../work/designs/open/development-platform-services/committee/pass-02.md); [owner decision](../../../work/designs/open/development-platform-services/OWNER-ACCEPTANCE.md). Source construction and qualification are not yet established. E2 supplements E1 and supersedes its fixed plaintext API binding, optional-service activation timing and narrow S3 custody exceptions only. E1/INFRA historical decisions and evidence are retained.

- Default remains native host Next.js/NestJS and checkout-local Compose PostgreSQL only. Explicit distinct canonical ports (1024–65535 for new setup), loopback publications, path-derived project identity, validated local Docker context, separate role files and database credentials; keep explicit stopped-app migrations, existing DB data and no startup DDL. Existing valid E1 configurations retain DB-only operations; host app startup needs an explicit non-secret port/origin upgrade and private TLS identity initialization, never secret or volume regeneration.
- Browser remains HTTP loopback Web; internal host Web-to-API uses checkout-specific HTTPS and exclusive trust of its self-signed IP-SAN leaf, with no global CA, trust bypass, new proxy, supervisor or port allocator. One native Next dev rewrite, same validated SSR origin, actual peer authentication before sending cookies/body, bounded no-cookie authenticated API readiness, exact bind and API watch-child DB admission. No-cookie forwarding to a foreign listener is required even on API replacement. Direct deployed API HTTP and release gateway routing stay unchanged. Browser cookies are not port-private; distinct prefixes and browser profiles for confidentiality. No production trust change.
- Supported app entrypoints unconditionally scrub inherited environment; role files only, exact key grammar and descriptor-safe reads including secondary role checks. Remove API root dotenv loading and externally forgeable clean marker; reject Next app-local dotenv paths before supported host launch. Preserve production direct Node startup, AuthN browser origin and API-only credentials. No provider/cloud key admission or paid-call permission.
- Select separate native `compose.redis.yaml`, `compose.objects.yaml`, `compose.temporal.yaml` on explicit request; same project, independent networks, no optional variables needed for DB-only commands. Named selected-service up/ps/logs/stop/restart; do not reconcile siblings, adopt by name, prune, down or delete data. No app-containerization or daily Kubernetes. Redis 8.2.11 Bookworm disposable cache only: authenticated named ACL, default off, 32 MiB maxmemory/allkeys-lru, no AOF/RDB, 128 MiB initial container cap. No cache authority, shared durable Redis or consumer activation.
- SeaweedFS 4.54 with static fine-grained IAM, scoped runtime GetObject/PutObject/ListBucket and separate operator identity. No broad Write, runtime delete/admin/creation, dynamic IAM or implicit credentials. Only positively identified and separately qualified Docker Desktop WSL2 IPv4 NAT engine supports this local S3 model; disable unnecessary native protocols and telemetry, prove all remaining internal listeners isolated. S3 volume is the narrow exception to normal Compose volume creation: exclusive fresh generation receipt and stable native flock, durable attempted state before mutation, explicitly created external volume, one signed CreateBucket with maxAttempts 1, same-resource authenticated admin/runtime verification; only then durable ready. Missing/unknown/used state refuses, never recreate/adopt/repair/retry/delete. Runtime OBJ conditional writes, bounded GET and standard maxAttempts 3 remain separate; old v1/DOC v2 data semantics preserved.
- Temporal CLI 1.10.1 optional native persistent SQLite dev server, explicit namespace and gRPC/UI loopback ports; no workload or Worker activation, production persistence/auth/topology separate. Initial limits per checkout: PostgreSQL 768, Redis 128, S3 768, Temporal 768 MiB; 2432 MiB maximum configured container memory, not measured capacity. Separate Kind/Helm deployment testing; no deployment activation or legacy resource mutation.

- **GRAF-D01 D1 optional observability successor (ratified 2026-12-07):** [native local observability](observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) selects a five-member Compose group under the same `dev:service` launcher. No optional secrets or Docker prerequisite added to DB-only/ordinary application startup. Exact selected group custody, credential-clean before-base-role binding and structural/activation split belong to the ratified D1 target. Source construction and G1–G4 qualification pending. Shared launcher/config writes serialize with DEV06; do not extend special S3 one-shot volume semantics to ordinary telemetry stores.

Exact image indexes, native flags, setup/custody contracts and construction boundaries are in the frozen E2 §§3–9. [Verification gates](verification-programmes.md#dev-d01-e2-qualification-obligations-2026-12-04) are binding. A requires pinned-runtime Next/TLS proof and complete source census before readiness; C requires exact installed-image/perimeter feasibility before commission. B/D have their own image/Compose/native proof; M01–M03, CACHE/OBJ agreements, E bindings, AI/LLM/USG spending, native service/two-checkout proof, legacy obligations and deployment remain held where applicable. No source or live authorization follows from ratification. Use the existing [development runbook](../../runbooks/development.md) for actual E1 commands until E2 source lands; no premature E2 operational instructions.

## Ratified DEV-D01 E1 development target (2026-12-03)

Owner accepted [DEV-D01](../../../work/designs/archive/development-environments/README.md) and [INFRA-D01](../../../work/designs/archive/application-deployment/E1.md) at `65840316a57b62be671e83af1ce99b8863bfae2c`. The target deliberately trades shared-server density for conventional per-worktree isolation. Below, old slot, Tilt, shared-server and registry descriptions describe existing source/legacy recovery only; they are not the new architecture. Do not interpret the target as currently implemented or permission to operate or destroy legacy resources.

- Ordinary `next dev` and API `tsc-watch` run as native host processes; normal pnpm/Turbo build and foreground commands, no dev containers for apps, Kubernetes/Tilt, source sync, image distribution, custom supervisor or allocator. Rebuild edited compiled dependencies explicitly until native watch is justified. No source-only dependency on backing services.
- One independent Compose project per canonical checkout, stable path-derived name checked against ignored local config, distinct loopback ports, private credentials and named volumes; no shared mutable dist, DB/cache tenancy, custom resource labels, central registry or recurring custody scans. Separate Postgres bootstrap owner, migrator and runtime roles; app never gets migrator/owner secrets, Web never gets DB/auth secrets. Separate AuthN origins, secret and cookie prefix per worktree; ports are not confidentiality isolation.
- `dev:db` starts Postgres, `dev:migrate` explicitly applies reviewed history to the owned DB while the developer has stopped the app, `dev` starts native foreground apps, Ctrl-C stops them, `dev:stop` preserves data. These are target commands; no startup/edit-triggered DDL, automatic `down -v`, adoption, repair or reset. Native target/role/history/lock checks remain; resolve uncertain app shutdown or migration outcome before proceeding, no custom flock or settlement scanner. Native signal propagation, independent two-worktree data and resource proof remain required.
- E1 selected Redis and Temporal foundations with worktree-local optional activation; E2 above now selects independent optional Compose availability before workload activation. No shared histories, mandatory services or speculative always-on infrastructure. Worker/workload activation remains separate.
- Legacy registry, leases, slot identities and resources are not deleted or migrated by this target; preserve actual data/effect and recovery access until separately resolved and authorized. Kind deployment testing is a separate explicit activity; see [deployment](deployment-and-compatibility.md). Construction planning and proof remain separate from this ratification.

## Current status

E1 host development is integrated at source scope (`c2ba99442c0bff7461635fa89c694f10bfb2f6a3`): `pnpm dev:setup`, `dev:db`, `dev:migrate`, `dev`, `dev:stop` are implemented; API port remains fixed at 3001 and native qualification remains NOT RUN. E2 is owner-ratified, not implemented. Legacy Tilt and stack up/reset stay refused; recovery-only status/stop routes remain. See [archived E1](../../../work/designs/archive/development-environments/README.md), [current development runbook](../../runbooks/development.md) and [verification programmes](verification-programmes.md). No explicit isolated Worker or deployment operation authorized here.

The following slot-based topology, lifecycle and resource notes are historical/legacy recovery context only; they do not define ordinary host development or confer operation/cleanup authority.

## Boundary and topology

- `kind-offscreen-dev` serves developer slots; `kind-offscreen-release` is an independent release/fault lab. Dev operations must not silently mutate release.
- Each `dev-N` has an owned application namespace, assigned local ports, source attachment, process/session ownership, distinct SQL database/login, scoped object-store credentials/bucket, Temporal namespace/queues and auth secrets. Shared backing servers are reused, not per-worktree duplicates.
- Source worktree, reservation, tenant provisioning and live session are independent facts. A worktree does not own every resource merely by its path. A parked tenant may retain data after its Pods stop. Do not infer death of a process from a chat ending.
- Slot identity and isolation must survive restarts, failures and concurrency. Keep verified checkout paths, PID plus Linux start ticks, Kubernetes UIDs, assigned ports and ownership receipts. Never borrow another slot's services or credentials. Cookie prefixes avoid accidental loopback collisions, not hostile same-host isolation.

## Lifecycle operations

| Operation | Intent | Must not do |
| --- | --- | --- |
| Source work | Edit or test source | Allocate or launch by default |
| Reserve | Allocate unique slot and port bundle atomically | Provision tenant, build or launch |
| Attach | Bind verified source checkout | Take over a foreign live session |
| Provision | Ensure needed owned dependencies | Modify peer tenants or reset data |
| Activate | Start selected dependency-closed profile | Borrow services or silently widen scope |
| Status | Observe independently owned facts | Mutate or repair |
| Stop / park | Stop owned processes, scale owned workloads to zero | Delete tenant data or release reservation |
| Release / destroy | Explicit lifecycle decisions, not ordinary stop | Reassign retained tenant identities or dispose without authority |

Use the supported commands in [the development runbook](../../runbooks/development.md); the retired slot commands survive only as [legacy recovery](../../runbooks/dev-worktree-stacks.md). Release/destroy intent is not a claim that a public implementation exists. No operation here confers live permission.

Slot secret projection is create-only: distinguish present, absent and unreadable; verify existing fields against approved backing values without logging secrets; refuse incompatible values. SQL provisioning is selected-slot only, proves registered peers without mutating them, and refuses unknown databases. Require the exact schema gate and verified applied count before projecting credentials. Runtime can read the gate, not write it. Preserve the verified dev-only CNPG monitoring CONNECT exception and all unrelated ACLs; see [database infrastructure](database-infrastructure.md). No automatic rotation or destructive repair.

## Image authority and source sync

The image fingerprint covers pinned toolchain, Dockerfile, ignore policy and actual COPY inputs. Host-only files excluded from image content should not force a rebuild; actual packaged runtime changes must. Keep the fingerprint and COPY inputs consistent when either changes.

```mermaid
flowchart LR
    Source --> Build[Build or reuse artifact]
    Build --> Load[Verify image on required Kind nodes]
    Load --> Tilt[Tilt selects desired Pod template]
    Tilt --> K8s[Kubernetes rollout]
    K8s --> Check[Read-only readiness]
    Source --> Sync[Tilt source sync and compile]
    Sync --> Check
```

- Image preparation never patches or scales active Deployments. Bootstrap may create the initial owned objects, then explicitly hands off active Pod templates to Tilt. No competing writer or read-side repair.
- A tag is not an immutable identity. Compare image config/manifest/CRI identities only through verified mappings; every required node must actually contain the intended artifact. Unchanged generation should not cause unnecessary rollout.
- Source sync may update a compiled generation without a new base image. A compile supervisor must confirm old process exit before starting replacement; a failed stop withdraws readiness. Require matching selected image, current compilation and actual loaded process generation where applicable.
- Historical source watcher and workload maps must be reconciled with the actual retained applications before reopening launch. Do not use this document to recreate retired runtime paths.

## Admission and rollback

Source-only work needs no cluster startup. Check actual host capacity, context, target and owner conflicts before mutation. Keep the 4 GiB full-start admission threshold pending measured redesign; a capacity sample is not a reservation. Do not lower it to make a failed start pass. Multiple per-process pools and limits multiply across replicas. Do not infer multiple full stacks are sustainable from idle observations.

One kernel flock per slot (`registryRoot/operations/<slot>.lock`) covers start admission through initial readiness and stop. A verified live session or foreign occupied port refuses; never silently replace it. Release the launcher lock only after publishing the owned session. A second conflicting operation must refuse, not race.

If startup fails after mutation, stop only owned Tilt/forwarders and park the entire attempted profile once. Claim parked only after zero replicas are observed. Incomplete cleanup reports `rollback-incomplete` and exact owned resources, not success. No tenant deletion, broad cluster reset, foreign process signal or blind retry. Never start, stop or destroy another developer's work to obtain capacity.

## Readiness and evidence

| Claim | Minimum discriminating observation |
| --- | --- |
| Artifact prepared | Verified build and node identity |
| Current runtime | Desired Pod image, actual runtime and loaded generation agree |
| Usable slot | All required roles ready, owned local forward and host endpoint healthy; inactive optional roles distinct |
| Isolation | Independent owned source edits, processes, ports and data, no cross-mutation |
| Safe stop | Owned session stopped and zero replicas observed; durable tenants retained |
| Capacity | Representative concurrent workloads, memory/swap/CPU and backing connection headroom |

No ordinary launch is demonstrated at this revision. Native Worker proof is scoped to its isolated qualification, not slot activation. Historical dev-watch Temporal debugMode/worker-thread observations are not current proof: establish actual Workflow execution, stop/restart and native thread behavior for any future dev watcher before claiming release parity.

## Source and operating owners

- `scripts/dev.sh`, `scripts/dev-actions.sh`, `compose*.yaml`, `infra/development/`: the current host development launcher and Compose services; commands in [development.md](../../runbooks/development.md).
- `tools/dev-environments/src/`: legacy slot recovery (`dev:legacy:status|stop`), registry, lifecycle, tenant reconciliation, rendering and status; startup commands are refused.
- Root `Tiltfile` (refuses `tilt up`), `infra/images/development/`: legacy, no longer active desired state.
- `tools/dev-environments/runtime/`: runtime generation and compile-watch support; verify current application entrypoints during reconciliation.
- [Local platform](local-developer-platform.md), [host development runbook](../../runbooks/development.md), [legacy slot recovery](../../runbooks/dev-worktree-stacks.md), [verification](verification-programmes.md).

Detailed prior contract and historical observations remain recoverable at [the pre-rewrite revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/c22c0f4140955ed575e6301829c4ddd285e29def/docs/technical/platform/developer-environments.md). Existing safety and isolation obligations remain; superseded application profiles are not active requirements.
