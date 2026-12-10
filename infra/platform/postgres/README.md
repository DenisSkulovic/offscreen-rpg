# PostgreSQL platform (CNPG)

CloudNativePG on Kubernetes: the pinned operator, the database cluster `lab-pg`, instance-count topology and the durable-execution stores. The unit's requirements are [below](#requirements); the rest of this file maps the source and holds the [operating](#operating) steps.

## Requirements

### Purpose

Provide PostgreSQL on Kubernetes, for the release environment and the infrastructure toolkit: the pinned operator and baseline cluster, explicit instance-count topology operations, and the dedicated durable-execution stores. Its consumers are the application runtime and migration step, the durable-execution server and operators.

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

## Source map

| Path | Holds |
| --- | --- |
| [`cluster.yaml`](cluster.yaml) | The release cluster's `lab-pg`: database `lab` owned by `lab`, managed roles `game_migrate` and `game_runtime`, one instance |
| [`test-app-grants.sql`](test-app-grants.sql) | The one-time grants for a fresh `lab`; refuses an occupied, replica or foreign target |
| [`operator.pin`](operator.pin), `vendor/` | The CNPG version, manifest SHA-256 and images, and the vendored operator manifest |
| `config.mjs` | Baseline name, namespaces, contexts, operator identity and memory admission floors |
| `cluster-readiness.mjs` | Healthy-phase and topology readiness predicates |
| `chart/` | The chart that `install.sh` renders for `offscreen-release` |
| `install.sh` → `release-install.mjs` | Baseline install on `offscreen-release`: create-only, or reuse of a compatible cluster, keeping the live instance count |
| `bootstrap/` | The baseline mutation owner: pinned operator inventory, spec compatibility, observation and the writer lock |
| `topology-cli.mjs` (`pnpm infra:postgres`) → `topology.mjs`, `topology/` | Read-only `plan` and `status`, and mutating `ensure`, for instance count and owned clusters |
| `temporal-persistence/` | The durable-execution role, its two databases and its credential |

## Operating

Every command names its context. Never switch the default context.

### Install on the release cluster

Part of the [create the cluster](../../../docs/runbooks/release/create-cluster.md) runbook. The namespace `lab-postgres` must exist. `<secret-dir>` is a private directory outside Git.

1. Verify the vendored operator manifest, then apply it.

   ```sh
   printf '%s  %s\n' "$(sed -n 's/^CNPG_SHA256=//p' infra/platform/postgres/operator.pin)" infra/platform/postgres/vendor/cnpg-1.30.2.yaml | sha256sum -c -
   kubectl --context kind-offscreen-test apply --server-side -f infra/platform/postgres/vendor/cnpg-1.30.2.yaml
   kubectl --context kind-offscreen-test -n cnpg-system rollout status deployment/cnpg-controller-manager --timeout=180s
   ```

   Expected: `OK` from the checksum, then the operator rollout completes. If the checksum fails, stop. The apply is safe to run again.

2. Create the two role passwords and their Secrets from files. A password never goes in an argument or in output.

   ```sh
   (umask 077; openssl rand -base64 32 > <secret-dir>/game_migrate.password; openssl rand -base64 32 > <secret-dir>/game_runtime.password)
   kubectl --context kind-offscreen-test -n lab-postgres create secret generic game-db-migrate-auth --type=kubernetes.io/basic-auth --from-literal=username=game_migrate --from-file=password=<secret-dir>/game_migrate.password
   kubectl --context kind-offscreen-test -n lab-postgres create secret generic game-db-runtime-auth --type=kubernetes.io/basic-auth --from-literal=username=game_runtime --from-file=password=<secret-dir>/game_runtime.password
   ```

   Expected: two `secret/<name> created` lines. If you run this again, it fails with `AlreadyExists`.

3. Create the cluster and wait for it.

   ```sh
   kubectl --context kind-offscreen-test apply -f infra/platform/postgres/cluster.yaml
   kubectl --context kind-offscreen-test -n lab-postgres wait --for=condition=Ready cluster/lab-pg --timeout=300s
   kubectl --context kind-offscreen-test -n lab-postgres get cluster lab-pg -o jsonpath='{.status.phase}{"\n"}{.status.managedRolesStatus.byStatus}{"\n"}'
   ```

   Expected: `Cluster in healthy state`, and both managed roles reconciled.

4. Apply the grants once, on the primary. Superuser access over the network is disabled, so the grants run inside the primary Pod as `postgres`.

   ```sh
   PRIMARY=$(kubectl --context kind-offscreen-test -n lab-postgres get cluster lab-pg -o jsonpath='{.status.currentPrimary}')
   kubectl --context kind-offscreen-test -n lab-postgres exec -i "$PRIMARY" -c postgres -- \
     psql -X --no-password -v ON_ERROR_STOP=1 --username postgres --dbname lab < infra/platform/postgres/test-app-grants.sql
   ```

   Expected: `COMMIT`. If you run it again, the script refuses before it changes anything. Never run it on a database that holds data.

### Install on `offscreen-release`

Create the cluster first ([clusters](../../clusters/README.md#create-check-and-delete-offscreen-release)). Then, from the repository root:

```sh
infra/platform/postgres/install.sh
```

Expected: `Install completed for CloudNativePG <version>.`, with the instance count and phase. The installer takes no arguments. It refuses when memory is short, when a foreign Docker volume or context would be lost, or when anything is published beyond loopback. It creates only absent objects. It reuses a matching operator and cluster without reapplying them and without changing the live instance count, and refuses a foreign or mismatched one. Creating the baseline also needs `OFFSCREEN_POSTGRES_MAINTENANCE=authorized`, set only after topology, tenant and Temporal writers are stopped. Do not use the installer to repair a partial operator inventory.

If the operator does not become Available, or `lab-pg` does not reach `Cluster in healthy state`, stop. Do not delete Compose volumes to free memory.

### Change the instance count

`plan` and `status` are read-only. `ensure` changes only `spec.instances`, after confirmation of the exact context. Scaling down also needs `--allow-scale-down`, and CloudNativePG may then remove standby storage. Resizing the baseline `lab-pg` is reserved for the owner.

```sh
pnpm infra:postgres plan --env release --cluster lab-pg --instances 2
pnpm infra:postgres status --env release --cluster lab-pg --instances 2
pnpm infra:postgres ensure --env release --cluster lab-pg --instances 2 \
  --confirm-context kind-offscreen-release
pnpm infra:postgres ensure --env release --cluster lab-pg --instances 1 \
  --confirm-context kind-offscreen-release --allow-scale-down
```

An owned cluster takes `--owner <owner-id>` (a DNS label of 1 to 24 characters) and its own `--cluster` name, and lives in namespace `offscreen-pg-<owner-id>`. `lab-pg` refuses `--owner`. An owned cluster is never deleted implicitly. Add `--json` for a machine-readable result; it never carries a secret.

```sh
pnpm infra:postgres plan --env release --owner <owner-id> --cluster <cluster-name> --instances 2
pnpm infra:postgres ensure --env release --owner <owner-id> --cluster <cluster-name> --instances 2 \
  --confirm-context kind-offscreen-release
pnpm infra:postgres status --env release --owner <owner-id> --cluster <cluster-name> --instances 2 --json
```

## Tests

```bash
node --test infra/platform/postgres/tests/*.test.mjs
```
