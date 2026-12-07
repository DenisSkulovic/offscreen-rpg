# Dedicated test platform (`kind-offscreen-test`)

Source for one disposable one-node Kind cluster, a native CloudNativePG database and the pinned
Gateway. **Nothing here has been run.** Every command below needs separate explicit authority; no
script creates, applies or deletes anything. `kind-offscreen-dev` (retired development slots) and
`kind-offscreen-release` (the previous release estate, whose successor is not yet designed) are recovery-only and are never targets of this platform. Every
`kubectl` and `helm` call names `--context kind-offscreen-test` explicitly; never switch the default
context.

| File | Role |
| --- | --- |
| [kind.yaml](kind.yaml) | One control-plane node, loopback API server on a native-assigned port, no worker or mounts |
| [../platform/postgres/cluster.yaml](../platform/postgres/cluster.yaml) | CNPG `lab-pg`, database `lab` (owner `lab`), managed roles `game_migrate` (2 connections) and `game_runtime` (20), PostgreSQL 18.7, single instance, provisional unmeasured capacity |
| [../platform/postgres/test-app-grants.sql](../platform/postgres/test-app-grants.sql) | One transaction of grants for a fresh `lab` only; refuses anything occupied, replica or foreign |

## Future provisioning sequence (not authorized by this source)

1. `kind create cluster --name offscreen-test --config infra/clusters/kind.yaml`; observe the native default StorageClass (this config assumes it works for `1Gi`; do not assume the legacy `local-path` name).
2. Create namespaces `lab-postgres`, `lab-edge`, `lab-gateway`.
3. Verify the CNPG manifest SHA256 against `infra/platform/postgres/operator.pin`, apply the vendored manifest, wait for the CRDs and operator.
4. Generate two distinct test-only passwords outside Git and create the `kubernetes.io/basic-auth` Secrets `game-db-migrate-auth` (username `game_migrate`) and `game-db-runtime-auth` (username `game_runtime`) in `lab-postgres` from files, never from argv or output.
5. Apply `cluster.yaml`; observe the owned primary and the managed role status.
6. Run `test-app-grants.sql` once on the owned primary. Superuser access is disabled in the Cluster, so the operator uses an explicit, owned native maintenance procedure and records it. Do not run it on retained data.
7. Gateway: apply the pinned Gateway API CRDs, install the existing chart archive with ordinary Helm (context, namespace `lab-gateway`, existing values), create the existing Gateway in `lab-edge`. It stays ClusterIP.
8. URI projections `game-db-migrate:uri` (migration Job only) and `game-db-runtime:uri` (API only) in `lab-edge` belong to the later release packets.

After provisioning, in each fresh environment verify: the database owner is still `lab`; `public` is owned directly by `game_migrate`; `drizzle` is initially absent and afterwards owned by `game_migrate`. The migration then runs through the compiled DB CLI with `DATABASE_URL` (real migrator credential), `DB_MIGRATE_EXPECTED_DATABASE=lab` and `DB_MIGRATE_EXPECTED_ROLE=game_migrate`. Native qualification (NOT RUN) must prove first migration and matching no-op, relation ownership, runtime DML allowed but CREATE/ALTER/TRUNCATE and ledger access denied, and, on separately authorized disposable fixtures, refusal of a wrong-owner or occupied target before any grant or DDL with no automatic repair. Unknown COMMIT acknowledgement qualification is pending; an uncertain outcome is never replayed automatically.
