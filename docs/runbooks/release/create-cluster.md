# Create the cluster

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** the cluster does not exist and must be provisioned.

This provisions the local [Kind cluster](../../../infra/kind/README.md).

## Trigger

Use this runbook when the Kind environment is needed and `kind get clusters` does not list `storyhand-local`: the first time, and again after the cluster has been deleted.

Do not use it in these cases:

- The cluster exists. This runbook never recreates an existing cluster, because deleting the cluster deletes its database.
- A version must be deployed. Use [deploy](deploy.md).

## Authority

Provisioning creates an environment and its credentials. It needs the owner's authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

Creates the Kind cluster `storyhand-local` (context `kind-storyhand-local`), the local registry container `kind-registry` on `127.0.0.1:5001`, the object store beside the cluster on `127.0.0.1:8335`, the namespaces, the platform services and the environment's Secrets. With everything running and no story being told, the node uses 3.4 to 3.8 GiB of memory, and Docker storage. `kind create cluster` makes `kind-storyhand-local` the current kubectl context. Nothing is visible to users until [deploy](deploy.md) runs.

## Preconditions

1. The cluster does not exist.

   ```sh
   kind get clusters
   ```

   Expected: `storyhand-local` is not listed.

2. The tools are installed: Docker, `kind`, `kubectl`, `helm`, `helmfile` and `openssl`. Each of these prints a version, and that of Helm begins with `v4.`:

   ```sh
   docker version --format '{{.Server.Version}}'; kind version; kubectl version --client; helm version --short; helmfile version
   ```

3. Nothing on the machine uses port 443 of `127.0.0.1`, where the cluster is published, or port 8335, where the object store is. This prints nothing:

   ```sh
   ss -Hltn '( sport = :443 or sport = :8335 )'
   ```

   After an earlier cluster was deleted, port 8335 may be in use by its object store, which stays: `docker ps --filter name=storyhand-release-objects` lists it.

4. The GitHub OAuth app of this environment exists, and its client ID and secret are at hand.

**Stop conditions.** Stop and escalate when a check fails or is ambiguous, or when any command targets a context other than `kind-storyhand-local`.

## Steps

1. **Create the cluster and its registry.**

   ```sh
   infra/kind/registry.sh start
   kind create cluster --config infra/kind/cluster.yaml
   infra/kind/registry.sh connect
   infra/kind/observability.sh start
   infra/kind/objects.sh start
   ```

   Expected: one node, `Ready` (`kubectl --context kind-storyhand-local get nodes`). Rerunning `start` and `connect` changes nothing. `infra/kind/objects.sh check` prints five lines that begin with `ok:`.

2. **Create the namespaces.**

   ```sh
   cd infra/kubernetes
   helmfile --environment kind apply --selector name=base
   ```

   Expected: namespaces `storyhand`, `edge`, `postgres`, `temporal`, `worker-controller`, `telemetry`, `rabbitmq`, `rabbitmq-system`, `cert-manager` and `cnpg-system`.

3. **Create the Secrets.** Enter the OAuth values without putting them in shell history, for example with `read -rs`.

   ```sh
   read -rs GITHUB_CLIENT_ID; read -rs GITHUB_CLIENT_SECRET; export GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET
   ../kind/secrets.sh
   ```

   Expected: `secret/<name> created` for each. Rerunning it reports each Secret as unchanged.

4. **Install the platform.** Continue with [deploy](deploy.md): the first `apply` installs cert-manager, Traefik, the Gateway, CloudNativePG, PostgreSQL, Temporal, its Worker Controller, Redis and RabbitMQ before the applications.

## Verification

After the first [deploy](deploy.md):

```sh
kubectl --context kind-storyhand-local -n postgres get cluster postgres
kubectl --context kind-storyhand-local -n edge get gateway storyhand
```

Expected: `Cluster in healthy state`, and the Gateway `PROGRAMMED` is `True`.

## Back out

The cluster holds nothing others rely on until [deploy](deploy.md) runs. To undo, `kind delete cluster --name storyhand-local` and `infra/kind/objects.sh stop`. Once a version has been deployed, deleting the cluster destroys its data, because the Kind environment has no backup destination yet; that needs separate owner authorization.

## Escalation

Escalate to the owner when the node, the operator or the database cluster does not become ready. Record the step reached, the commands run and the observed state in the issue that authorized the provisioning. Never record a credential value.

**Exercised:** [The run on Kind of 2026-12-30](https://github.com/DenisSkulovic/offscreen-rpg/issues/546)
