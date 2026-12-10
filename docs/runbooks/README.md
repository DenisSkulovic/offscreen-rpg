# Runbooks

Operating procedures for clusters, deployment, recovery and workstation monitoring: precise commands, preconditions, expected results and safety. Contributor setup, local development and testing are [guides](../guides/README.md). Source-adjacent package procedures may remain beside code.

**Choose the operating tier before choosing a command.** The ordinary routes below do not authorize protected mutation, live proof, provider spend or destructive recovery. Start from the correct checkout, verify target identity, and use the smallest necessary tier.

| Need | Start here |
| --- | --- |
| Source-only work, first workstation or host development | [Guides](../guides/README.md); no cluster by default |
| Deployment testing | [Deployment testing](deployment-testing.md), [dedicated test cluster](../../infra/clusters/README.md); separately authorized, native NOT RUN |
| Specific component proof | [Capability catalog](../../infra/verification/CAPABILITIES.md), then the exact component procedure and separately authorized target |
| Exceptional fault, uncertain outcome or restore | [Uncertain work](uncertain-work-recovery.md), [restore readiness](release-restore-readiness.md); not ordinary startup |
| Previous release cluster | [Recovery reference](kubernetes/previous-release-cluster.md) and the [Kubernetes runbooks](#kubernetes) below; recovery and dated lab procedures, not the default operating path. Historical receipts are in the [evidence archive](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/README.md) |

The [permanent capability catalog](../../infra/verification/CAPABILITIES.md) routes repeatable verification. [Infrastructure navigation](../../infra/README.md) lists current source and the recovery-only commands for the previous release cluster.

## Operations

| Runbook | Question |
| --- | --- |
| [Deployment testing](deployment-testing.md) | How do I build images, run the migration Job and roll out on the dedicated test cluster? |
| [Uncertain work recovery](uncertain-work-recovery.md) | What do I read before holding, recording unknown, or escalating an uncertain Storyteller or workflow operation? |
| [Release and restore readiness](release-restore-readiness.md) | Which backup and restore checks are a selected requirement, a local record, hosted-unproven, or blocked? |
| [Workstation observability](workstation-observability.md) | Target: persistent local metrics and incident reconstruction on the workstation. |

## Kubernetes

| Runbook | Question |
| --- | --- |
| [Previous release cluster](kubernetes/previous-release-cluster.md) | Recovery only: which read-only and owned-stop commands exist for the previous release Kind cluster? |
| [Lab](kubernetes/lab.md) | How do I create and delete the disposable kind cluster without touching Compose volumes? |
| [Developer UI](kubernetes/developer-ui.md) | How do I open a Headlamp kubeconfig for `kind-offscreen-release` on loopback? |
| [Gateway](kubernetes/gateway.md) | Authorized synthetic Gateway API routing proof on the disposable release target. |
| [Redis](kubernetes/redis.md) | Optional isolated Redis install and smoke; inspect the failure notes for current operator constraints. |
| [Redis failure recovery](kubernetes/redis-failure-recovery.md) | Pending receipt, ownership, refusal and recovery; no live permission from documentation. |
| [Postgres](kubernetes/postgres.md) | How do I run one disposable CloudNativePG primary, and what does a Pod deletion keep? |
| [RabbitMQ](kubernetes/rabbitmq.md) | How do I run one disposable RabbitMQ broker, and what does a consumer crash redeliver? |
| [Object storage](kubernetes/object-storage.md) | How do I run one disposable SeaweedFS store, and what survives a Pod deletion? |
| [Observability](kubernetes/observability.md) | How do I inspect and render the optional native five-release stack on the release cluster? |
| [Temporal](kubernetes/temporal.md) | How do I provision, inspect and operate the native Helm Temporal release with shared CNPG? |
| [Document access](kubernetes/document-access.md) | Retired fixture: what must not be run, and where the surviving owners are. |
| [Content bootstrap](kubernetes/content-bootstrap.md) | Historical fixture importer: what must not be run, and where the surviving owners are. |
| [Service skeletons](kubernetes/skeletons.md) | Historical synthetic placeholders: what must not be run as normal startup. |
