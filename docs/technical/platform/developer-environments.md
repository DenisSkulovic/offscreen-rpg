# Developer environments

The objective is independent developer work on one workstation, without duplicating every backing service or sharing another developer's credentials, data or processes. This is a local engineering platform, not the game deployment design.

## Ratified DEV-D01 development target (2026-12-03)

Owner accepted [DEV-D01](../../../work/designs/archive/development-environments/README.md) and [INFRA-D01](../../../work/designs/archive/application-deployment/E1.md) at `65840316a57b62be671e83af1ce99b8863bfae2c`. The target deliberately trades shared-server density for conventional per-worktree isolation. Below, old slot, Tilt, shared-server and registry descriptions describe existing source/legacy recovery only; they are not the new architecture. Do not interpret the target as currently implemented or permission to operate or destroy legacy resources.

- Ordinary `next dev` and API `tsc-watch` run as native host processes; normal pnpm/Turbo build and foreground commands, no dev containers for apps, Kubernetes/Tilt, source sync, image distribution, custom supervisor or allocator. Rebuild edited compiled dependencies explicitly until native watch is justified. No source-only dependency on backing services.
- One independent Compose project per canonical checkout, stable path-derived name checked against ignored local config, distinct loopback ports, private credentials and named volumes; no shared mutable dist, DB/cache tenancy, custom resource labels, central registry or recurring custody scans. Separate Postgres bootstrap owner, migrator and runtime roles; app never gets migrator/owner secrets, Web never gets DB/auth secrets. Separate AuthN origins, secret and cookie prefix per worktree; ports are not confidentiality isolation.
- `dev:db` starts Postgres, `dev:migrate` explicitly applies reviewed history to the owned DB while the developer has stopped the app, `dev` starts native foreground apps, Ctrl-C stops them, `dev:stop` preserves data. These are target commands; no startup/edit-triggered DDL, automatic `down -v`, adoption, repair or reset. Native target/role/history/lock checks remain; resolve uncertain app shutdown or migration outcome before proceeding, no custom flock or settlement scanner. Native signal propagation, independent two-worktree data and resource proof remain required.
- Redis is a selected worktree-local service with separately owned rework; Temporal is a selected foundation activated with the first real workflow as optional worktree-local native server with isolated persistent stores/namespace, plus native foreground Worker. No shared Temporal histories or mandatory server for unrelated development. No speculative always-on infrastructure.
- Legacy registry, leases, slot identities and resources are not deleted or migrated by this target; preserve actual data/effect and recovery access until separately resolved and authorized. Kind deployment testing is a separate explicit activity; see [deployment](deployment-and-compatibility.md). Construction planning and proof remain separate from this ratification.

## Current status

Normal `pnpm dev` / `up` is intentionally refused following retirement of the old control, executor and relay workloads (WORKER-07C2). The chart still renders Web, API and legacy Authority in the ordinary development profile; that does not make it a usable three-app stack. Reservation, attachment, status, stop and recovery retain historical identities to handle already-owned resources safely. Do not bypass the launch guard or reactivate old workloads. Explicit isolated Worker qualification is separate. See [Worker README](../../../apps/worker/README.md#development-worker-retirement-worker-07c2) and [deployment](deployment-and-compatibility.md).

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

Use the actual supported commands in [the dev worktree runbook](../../runbooks/dev-worktree-stacks.md). Release/destroy intent is not a claim that a public implementation exists. No operation here confers live permission.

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

- `tools/dev-environments/src/`: CLI, allocation, attachment, registry, lifecycle, tenant reconciliation, rendering and status.
- Root `Tiltfile`, `infra/images/development/`: active desired state, image planning/load and sync.
- `tools/dev-environments/runtime/`: runtime generation and compile-watch support; verify current application entrypoints during reconciliation.
- [Local platform](local-developer-platform.md), [operator runbook](../../runbooks/dev-worktree-stacks.md), [verification](verification-programmes.md).

Detailed prior contract and historical observations remain recoverable at [the pre-rewrite revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/c22c0f4140955ed575e6301829c4ddd285e29def/docs/technical/platform/developer-environments.md). Existing safety and isolation obligations remain; superseded application profiles are not active requirements.
