# Runbooks

A runbook is a procedure for operating one named environment, triggered by one event: a deployment or rollback is due, an alert fires, data must be restored or a secret rotated. Its reader is an operator acting on state that others rely on or that is not disposable. What a runbook contains, where it lives and how it is audited is the [operations documentation rule](../../.agents/rules/operations-documentation.md). Procedures on your own checkout or workstation are [guides](../guides/README.md), and the steps for one infrastructure unit are in that unit's README.

## Release

Kubernetes on any conforming cluster, today one Kind node: [deployment view](../architecture/deployment.md#release). Source: [`infra/clusters/`](../../infra/clusters/README.md), [`infra/platform/`](../../infra/README.md), [`infra/workloads/`](../../infra/workloads/README.md).

| Trigger | Runbook |
| --- | --- |
| The cluster does not exist | [Create the cluster](release/create-cluster.md) |
| A reviewed version is due to run | [Deploy a version](release/deploy.md) |
| A version being deployed has schema migrations | [Migrate the schema](release/migrate.md) |
| The running version must be replaced by the previous one | [Roll back a version](release/roll-back.md) |
