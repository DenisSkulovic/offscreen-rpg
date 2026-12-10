# PostgreSQL platform (CNPG)

Navigation and operator entrypoints for local CloudNativePG installation, baseline bootstrap, and explicit topology reconciliation. The unit's requirements are [below](#requirements); the rest of this file maps source layout and commands.

## Requirements

### Purpose

Provide PostgreSQL on the release environment: the pinned operator and baseline cluster, explicit instance-count topology operations, and the dedicated durable-execution stores. Its consumers are the application runtime and migration step, the durable-execution server and operators.

### Required behavior

- **Baseline ensure** creates absent pinned operator and cluster resources or reuses compatible ones, without implicitly changing the instance count. It refuses partial, unreadable or incompatible operator or cluster identities and never repairs by deletion or forced conflict resolution. It follows the [infrastructure lifecycle](../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) rule. There is no general repair executor.
- **Exclusive baseline custody.** Cooperating baseline installers hold a bounded exclusive lock, and owner maintenance excludes every other mutation path while it runs.
- **Readiness** requires convergence, a healthy primary, a successful writable SQL check and the desired number of ready instances, observed.
- **Topology operations.** Plan and status are read-only. Ensure requires confirmation of the exact profile context and ownership of the target; this confirmation is not a substitute for access control. It changes only the instance count of a healthy owned target, by compare-and-swap on its identity and version, and scales down only with explicit permission. Resizing the shared baseline is owner-only maintenance. A named experiment cluster requires its explicit owner and an isolated namespace and is never deleted implicitly.
- **Durable-execution stores.** Execution history and visibility each get a dedicated store, owned by one scoped login without elevated attributes or inherited memberships ([least-privilege identity](../../../docs/system/security-boundaries.md#secrets-and-credentials)). Fresh preparation refuses pre-existing or unreadable identities and refuses while other connectable databases are open to every role. It closes the two stores to other roles, verifies ownership and access, and enables the login only after its credential has been verified against both stores. It never changes access on unrelated databases, and both stores stay owner-only.
- Runtime and migration use separate least-privilege identities, and occupied conversions preserve data: these are system guarantees in [security boundaries](../../../docs/system/security-boundaries.md#secrets-and-credentials) and [compatibility and delivery](../../../docs/system/compatibility-and-delivery.md#schema-changes).

### Bounds

- **Limit:** a topology ensure keeps the workstation's memory headroom plus the incremental configured memory and refuses when capacity is insufficient or unreadable ([performance and capacity](../../../docs/system/performance-and-capacity.md#required-behavior)). The headroom value is policy in [`config.mjs`](config.mjs).
- The cluster's connection limit is configuration in [`cluster.yaml`](cluster.yaml); it is not a workload capacity or availability certification.

### Not required

- Retention of standby volumes on scale-down, data redistribution, sharding or zero-loss topology changes.
- Backup and restore ([durability and recovery](../../../docs/system/durability-and-recovery.md#not-required)) and high availability.
- Automatic credential rotation for the durable-execution login.

## Entrypoints

| Surface | Role |
| --- | --- |
| `pnpm infra:postgres` → `topology-cli.mjs` | Read-only `plan` / `status` and mutating `ensure` for instance count and owned clusters |
| `install.sh` | Release baseline: native create-only installation or compatible reuse; preserves the live instance count |
| `release-install.mjs` | Programmatic release CNPG install path used by environment assembly |

## Chart, pin, and config

- **Chart:** `chart/` — local Helm chart; release values in `chart/profiles/release.yaml`.
- **Operator pin:** `operator.pin` — CNPG version, manifest URL, SHA256, operator and Postgres images (`parseCnpgPin` in `config.mjs`).
- **Config:** `config.mjs` — baseline name (`lab-pg`), namespaces, kubectl contexts, operator deployment identity, memory admission floors.
- **Readiness:** `cluster-readiness.mjs` — CNPG healthy phase, poll/timeouts, and topology readiness predicates (used by control layer, not human CLI text alone).

## Source map: bootstrap vs topology

```
bootstrap/
  ensure.mjs          # Single native baseline mutation owner
  operator.mjs        # Pinned inventory and effective object policy
  compatibility.mjs   # Typed effective Cluster spec comparison
  reference/          # Measured release admission reference
  observation.mjs     # Full inventory + narrow writable-primary observation
  custody.mjs         # Monotonic deadline and cooperating writer lock
  projection.mjs      # Read-only legacy diagnostic projection
  release-plan.mjs, release-execution.mjs
  release-observation.mjs, observation-helpers.mjs
topology/
  arguments.mjs   # CLI parsing, owned vs baseline mode
  baseline.mjs    # Baseline plan/ensure/status control
  owned.mjs       # Owned namespace/cluster lifecycle
  observation.mjs # Live cluster reads
  model.mjs       # Rendering, CAS patch, memory preflight, DNS labels
topology.mjs      # Public control API + receipt assembly
topology-presentation.mjs  # Human output (no schema change)
```

Baseline cluster creation stays with the shared native worker. The exact upstream operator manifest belongs in `vendor/cnpg-1.30.2.yaml`; its SHA256 must match `operator.pin`. No network download occurs during baseline ensure.

Existing compatible baselines are observed, not reapplied. Creation requires explicit maintenance quiescence (`OFFSCREEN_POSTGRES_MAINTENANCE=authorized`) in addition to the entrypoint authorization. Stop topology, tenant and Temporal writers first; the local lock only coordinates baseline writers. Unknown mutation outcomes stop without retries. Do not use ordinary ensure to repair a partial operator inventory.

 Instance scaling and owned experiment clusters go through `topology-cli.mjs` only.

## State and mutation ownership

- **Read-only:** `plan` and `status` never write Kubernetes objects; human output labels plan readiness as not observed and status as observation complete (not cluster READY).
- **Mutating:** `ensure` may patch `spec.instances` (compare-and-swap) or create owned namespace/cluster with `kubectl create` only; requires `--confirm-context` matching the profile context.
- **Receipts:** JSON fields and exit codes are owned by `topology.mjs` / control; presentation in `topology-presentation.mjs` is display-only.

## Commands (examples)

```bash
pnpm infra:postgres plan --env release --cluster lab-pg --instances 2
pnpm infra:postgres status --env release --cluster lab-pg --instances 2
pnpm infra:postgres ensure --env release --cluster lab-pg --instances 2 \
  --confirm-context kind-offscreen-release
pnpm infra:postgres ensure --env release --cluster lab-pg --instances 1 \
  --confirm-context kind-offscreen-release --allow-scale-down
pnpm infra:postgres plan --env release --owner RUN_ID --cluster pg-repl-a --instances 2
pnpm infra:postgres ensure --env release --owner RUN_ID --cluster pg-repl-a --instances 2 \
  --confirm-context kind-offscreen-release
pnpm infra:postgres status --env release --owner RUN_ID --cluster pg-repl-a --instances 2 --json
```

The only profile is **release**: context `kind-offscreen-release`, baseline `lab-pg`. Owned clusters use namespace `offscreen-pg-<owner>`.

## Tests

```bash
node --test infra/platform/postgres/tests/*.test.mjs
```