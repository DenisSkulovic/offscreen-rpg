# Retire the Kubernetes dev cluster

Owner direction: delete the `kind-offscreen-dev` cluster and everything related to it. Development is Docker Compose; release stays a Kubernetes cluster.

- Removed the `dev` environment from the cluster manager, platform installers, operator commands, tests and docs. `release` is the only accepted environment.
- Release renders of six platform services are byte-identical to before. No new infra test failures; 8 were failing already. Nothing was run against a live cluster.
- The dashboards and fuller metrics collection existed only on dev. Links to them are in the [release environment backlog](../../../designs/backlog/release-environment/README.md).

Open:

- The `offscreen-dev` cluster may still exist on the workstation (Docker was not running).
- Low: observability cluster-RBAC checks in `inventory.mjs`, `install.mjs` and `readiness.mjs` can no longer fire and should be removed.
- Monitoring and RabbitMQ have no live check script.
