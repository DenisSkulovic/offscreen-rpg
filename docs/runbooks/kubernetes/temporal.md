# Kubernetes Temporal

Operate the release cluster Temporal platform using the pinned upstream Helm chart and existing CNPG. See [Temporal requirements](../../../infra/platform/temporal/README.md#requirements) for ownership, configuration and invariants. This replaces the removed embedded-database installer and toy smoke scripts. The old [2026-11-19 run](https://github.com/DenisSkulovic/offscreen-rpg/blob/3bf63b3ab46de8974b76886031853249c15e1e10/docs/runbooks/kubernetes-temporal.md#observed-local-run) is historical evidence only.

## Prerequisites and targets

From the repository root in supported Linux/WSL environment: installed workspace dependencies, Docker/Kind, kubectl, Helm, curl and flock, sufficient host memory; verified target cluster and healthy CNPG writable service. See [local platform quick reference](previous-release-cluster.md) and [PostgreSQL](postgres.md). Use explicit contexts, never rely on the current kubectl context.

| Profile | Context | Kubernetes namespace |
| --- | --- | --- |
| release | kind-offscreen-release | lab-temporal |

Release isolation and installation remain unproven. In particular, current source refuses unrelated PUBLIC CONNECT grants; do not bypass that check or change unrelated grants without an approved PostgreSQL operation. Daily development uses the Compose Temporal dev server instead; see [host development](../../guides/development.md).

## Status, render, and installer (not ordinary operations)

```bash
pnpm infra:status --env release --services temporal
pnpm infra:render temporal release > /tmp/temporal-release.yaml
```

`infra:status` is read-only legacy recovery status. `infra:render` downloads and verifies the pinned chart without contacting the cluster. The generic `pnpm infra:plan` / `pnpm infra:up` route is retired ([historical procedure](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/kubernetes-temporal.md)). Fresh authorized installation uses `node infra/platform/temporal/install.mjs` directly; that installer is exposed but not an ordinary operation until its B2 group. It prepares the two databases/role in CNPG, creates the projected credential and namespace, and installs the upstream Helm release. There is no automatic upgrade or schema replay. Do not run legacy install.sh, release-install.mjs or deleted smoke scripts.

## Inspect the runtime

```bash
helm --kube-context kind-offscreen-release -n lab-temporal list --all
kubectl --context kind-offscreen-release -n lab-temporal get deploy,pod,svc,job,pvc
kubectl --context kind-offscreen-release -n lab-postgres get databaserole temporal
kubectl --context kind-offscreen-release -n lab-postgres get database temporal temporal-visibility
kubectl --context kind-offscreen-release -n lab-temporal exec deploy/temporal-admintools -- temporal operator cluster health
kubectl --context kind-offscreen-release -n lab-temporal exec deploy/temporal-admintools -- temporal operator namespace list
```

Expect deployed Helm chart temporal-1.8.0, six ready Deployments/Pods, six Services, no Temporal PVC, both databases and role applied=true, health SERVING. Successful hook Job may already be deleted by Helm. Do not manually create namespaces to bypass tenant binding.

## Browser UI

```bash
kubectl --context kind-offscreen-release -n lab-temporal \
  port-forward svc/temporal-web 8233:8080 --address 127.0.0.1
```

Keep terminal running and open http://localhost:8233. Restart forwarding after web Pod replacement; use hard refresh if old assets are cached. UI 2.58.1 includes upstream Chrome CSP correction; do not disable browser security. No external ingress or public bind.

## Failure and maintenance

If ensure refuses, stop and inspect Helm list, Deployment/Pod events and CNPG CR status. For a failed schema hook, inspect its Job/Pod logs locally with credential redaction. Do not dump Secret values, raw Helm-generated credentials or full sensitive environment. CNPG can temporarily report Secret forbidden before its own RBAC converges; the installer waits for semantic reconciliation. Do not patch operator RBAC manually. Partial resource state is intentionally preserved; do not blindly rerun, adopt, delete, or rotate credentials.

Existing release with different values/chart refuses normal ensure. The observed 2.56.1→2.58.1 UI-only upgrade used the checksum-verified same chart, committed values, explicit target and no hooks because server/schema were unchanged. This is historical scoped maintenance, not a general upgrade procedure. Generic upgrade/rollback and schema compatibility workflow still require design; never skip hooks on a server/schema upgrade just because UI-only maintenance did.

Stop owned consumers before separately authorized replacement. Do not delete an existing namespace or SQL state solely because install refuses. External CNPG stores/role are retained independently of Helm/namespace; cluster destruction may delete all local volumes. No backups/restore proof or production HA. Never treat disposable local permission as permission for another cluster.

## Verification scope

```bash
node --test infra/platform/temporal/tests/*.test.mjs \
  infra/platform/postgres/tests/temporal-persistence.test.mjs \
  infra/environments/platform-plan.test.mjs \
  infra/environments/infra-cli.test.mjs
pnpm infra:verify --suite diagnostic
```

Source fixtures and read-only health are not workflow acceptance. The old toy workflow smoke was retired; no replacement live smoke is claimed. The [2026-11-26 evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-26-temporal-platform.md) and the [Durable Execution run of 2026-11-29](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-29-durable-execution-e1.md) were observed on the former development cluster. See them for exact tests and outcomes, and [capability catalog](../../../infra/verification/CAPABILITIES.md) for remaining proof.
