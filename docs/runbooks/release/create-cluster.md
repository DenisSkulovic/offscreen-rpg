# Create the cluster

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** the release cluster does not exist and must be provisioned.

## Trigger

Use this runbook when the release environment is needed and `kind get clusters` does not list `offscreen-test`. This happens the first time, and again after the cluster has been deleted.

Do not use it in these cases:

- The cluster exists. This runbook never recreates or repairs an existing cluster, because deleting the cluster deletes its database.
- A version must be deployed. Use [deploy](deploy.md).

## Authority

Provisioning creates a live environment and its credentials. It needs the owner's explicit authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

This runbook creates the following:

- the one-node Kind cluster `offscreen-test`, with context `kind-offscreen-test`
- the CloudNativePG operator and the database cluster `lab-pg`
- the Gateway
- the application Secrets

It uses workstation memory and Docker storage. No existing state is at risk, because the target must not exist. Nothing is visible to users until [deploy](deploy.md) runs. Duration: not measured.

## Preconditions

1. The cluster and its context do not exist.

   ```sh
   kind get clusters
   kubectl config get-contexts kind-offscreen-test
   ```

   Expected: `offscreen-test` is not listed, and the second command reports that the context is not found.

2. The tools are installed.

   ```sh
   docker info --format '{{.ServerVersion}}'
   kind version
   kubectl version --client
   helm version --short
   ```

   Expected: each prints a version. The node image is pinned in [`kind.yaml`](../../../infra/clusters/kind.yaml).

3. A private directory outside Git exists for the credential files that the steps create.

**Stop conditions.** Stop and escalate when a check fails or is ambiguous, when a refusal or partial state appears, or when any command targets a context other than `kind-offscreen-test`.

## Steps

1. **Create the cluster:** follow [create the release cluster](../../../infra/clusters/README.md#create-the-release-cluster). Expected: one node, `Ready`.

2. **Create the namespaces.**

   ```sh
   kubectl --context kind-offscreen-test create namespace lab-postgres
   kubectl --context kind-offscreen-test create namespace lab-gateway
   kubectl --context kind-offscreen-test create namespace lab-edge
   ```

   Expected: `namespace/<name> created` for each. If you run this again, `AlreadyExists` is harmless.

3. **Install PostgreSQL:** follow [install on the release cluster](../../../infra/platform/postgres/README.md#install-on-the-release-cluster). Expected: `lab-pg` reports `Cluster in healthy state`, and the grants have been applied once. **Point of no return:** applying the grants. After that, the database can only be reset by deleting the cluster.

4. **Install the Gateway:** follow [install on the release cluster](../../../infra/platform/gateway/README.md#install-on-the-release-cluster). Expected: Gateway `lab-edge` reports `Programmed=True`.

5. **Create the application Secrets** in `lab-edge` from private files. A value never goes in an argument, a log or shell history. Define these placeholders:

   - `<runtime-uri-file>` and `<migrate-uri-file>` each hold one connection URI for host `lab-pg-rw.lab-postgres.svc` and database `lab`. One uses the role `game_runtime`, the other the role `game_migrate`, each with the password created in step 3.
   - `<authn-dir>` holds the files `BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge create secret generic game-db-runtime --from-file=uri=<runtime-uri-file>
   kubectl --context kind-offscreen-test -n lab-edge create secret generic game-db-migrate --from-file=uri=<migrate-uri-file>
   kubectl --context kind-offscreen-test -n lab-edge create secret generic game-authn --from-file=<authn-dir>
   ```

   Expected: `secret/<name> created` for each. If you run this again, it fails with `AlreadyExists` and changes nothing. Only the API uses the runtime Secret, and only the migration Job uses the migrate Secret.

## Verification

1. The database is in its fresh state.

   ```sh
   PRIMARY=$(kubectl --context kind-offscreen-test -n lab-postgres get cluster lab-pg -o jsonpath='{.status.currentPrimary}')
   kubectl --context kind-offscreen-test -n lab-postgres exec "$PRIMARY" -c postgres -- psql -X -d lab -Atc \
     "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'lab'; SELECT nspowner::regrole FROM pg_namespace WHERE nspname = 'public'; SELECT count(*) FROM pg_namespace WHERE nspname = 'drizzle';"
   ```

   Expected: `lab`, `game_migrate`, `0`.

2. Nothing is published outside the cluster.

   ```sh
   kubectl --context kind-offscreen-test get svc -A -o jsonpath='{range .items[*]}{.spec.type}{"\n"}{end}' | sort -u
   ```

   Expected: `ClusterIP` only.

## Back out

The cluster holds nothing that others rely on until [deploy](deploy.md) runs. To undo any step, follow [delete the release cluster](../../../infra/clusters/README.md#delete-the-release-cluster). Once an application version has been deployed, deleting the cluster destroys its data, because no backup exists. That needs separate owner authorization.

## Escalation

Escalate to the owner when the cluster, the operator or `lab-pg` does not become ready, when a grant refuses, or when any check reports an unexpected owner. Record the step reached, the commands run and the observed state in the issue record that authorized the provisioning. Never record a credential value.

**Exercised:** Not exercised
