# Runbooks

A runbook is a procedure for operating one named environment, triggered by one event: a deployment or rollback is due, an alert fires, data must be restored, a secret must be rotated, or an incident is declared. Its reader is an operator acting on state that others rely on or that is not disposable. A runbook gives exact commands, preconditions, expected results, a back-out and an escalation path, and records when it was last exercised. It states no requirements, explains no design and records no history. What a runbook must contain, where it lives and how it is audited is the [operations documentation rule](../../.agents/rules/operations-documentation.md). Procedures for your own checkout or workstation are [guides](../guides/README.md). Installing or operating one infrastructure unit is in that unit's README.

Runbooks are filed as `<environment>/<trigger>.md`. The environments are the ones named in the [architecture description](../architecture/README.md) and defined under [`infra/`](../../infra/README.md).

## Pages

| Page | Covers |
| --- | --- |
| [Deployment testing](deployment-testing.md) | Building images, running the migration Job and rolling out on the test cluster |
| [Uncertain work recovery](uncertain-work-recovery.md) | First response to a Storyteller or workflow operation with an uncertain outcome |
| [Release and restore readiness](release-restore-readiness.md) | Backup and restore |
| [Workstation observability](workstation-observability.md) | Installing and operating the workstation monitor |
| [Previous release cluster](kubernetes/previous-release-cluster.md) | Operating the previous release Kind cluster |
| [Lab](kubernetes/lab.md) | Creating and deleting the disposable Kind cluster |
| [Developer UI](kubernetes/developer-ui.md) | Opening Headlamp on the release cluster |
| [Gateway](kubernetes/gateway.md) | Gateway API routing on the release cluster |
| [Redis](kubernetes/redis.md) | Redis on the lab cluster |
| [Redis failure recovery](kubernetes/redis-failure-recovery.md) | Redis failure and recovery |
| [Postgres](kubernetes/postgres.md) | CloudNativePG on the lab cluster |
| [RabbitMQ](kubernetes/rabbitmq.md) | RabbitMQ on the lab cluster |
| [Object storage](kubernetes/object-storage.md) | SeaweedFS on the lab cluster |
| [Observability](kubernetes/observability.md) | The observability stack on the release cluster |
| [Temporal](kubernetes/temporal.md) | Temporal on the release cluster |
| [Document access](kubernetes/document-access.md) | Document-access fixture |
| [Content bootstrap](kubernetes/content-bootstrap.md) | Content importer fixture |
| [Service skeletons](kubernetes/skeletons.md) | Synthetic service placeholders |
