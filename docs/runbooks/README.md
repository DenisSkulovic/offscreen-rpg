# Runbooks

**Choose the operating tier before choosing a command.** The ordinary routes below do not authorize protected mutation, live proof, provider spend or destructive recovery. Start from the correct checkout, verify target identity, and use the smallest necessary tier.

| Need | Start here |
| --- | --- |
| Source-only edits and tests | [Local development](local-development.md): no cluster by default |
| First workstation or normal local operation | [Fresh clone](fresh-clone-bootstrap.md), then [development](development.md) |
| Deployment testing | [Deployment testing](deployment-testing.md), [dedicated test cluster](../../infra/clusters/README.md); separately authorized, native NOT RUN |
| Specific component proof | [Capability catalog](../../infra/verification/CAPABILITIES.md), then the exact component procedure and separately authorized target |
| Exceptional fault, uncertain outcome or restore | [Uncertain work](uncertain-work-recovery.md), [restore readiness](release-restore-readiness.md); not ordinary startup |
| Dated lab experiments and historical receipts | Component-specific pages below and [evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/README.md); the old disposable lab commands are not the default operating path |

[Development observability](development-observability.md) · [Workstation observability](workstation-observability.md) (target; persistent local metrics and incident reconstruction).

The [permanent capability catalog](../../infra/verification/CAPABILITIES.md) routes repeatable verification. [Infrastructure navigation](../../infra/README.md) lists current source and the recovery-only commands for the previous release cluster.

Human-executable operating procedures (commands, prerequisites, safety).  
Source-adjacent package procedures may remain beside code.

| Runbook | Question |
| --- | --- |
| [Development](development.md) | How do I set up, run and stop host development with a per-checkout PostgreSQL? |
| [Deployment testing](deployment-testing.md) | How do I build images, run the migration Job and roll out on the dedicated test cluster? |
| [Fresh-clone bootstrap](fresh-clone-bootstrap.md) | Supported workstation preparation (host check, dependencies) and the route to development. |
| [Previous release platform](local-development-platform.md) | Recovery only: which read-only and owned-stop commands exist for the previous release Kind cluster? |
| [Local development](local-development.md) | Which tests require zero infrastructure, and how do I distinguish source-only work, host development and release-lab procedures? |
| [Game Authority seam](local-development.md#game-authority-seam) | How does the optional private story process stay off the public API and off Compose? |
| [Kubernetes lab](kubernetes-lab.md) | How do I create and delete the disposable kind cluster without touching Compose volumes? |
| [Kubernetes developer UI](kubernetes-developer-ui.md) | How do I open a Headlamp kubeconfig for `kind-offscreen-release` on loopback? |
| [Kubernetes gateway](kubernetes-gateway.md) | Authorized synthetic Gateway API routing proof on the disposable release target. |
| [Kubernetes Redis](kubernetes-redis.md) | Optional isolated Redis install and smoke; inspect native baseline for current operator constraints. |
| [Native Redis failure notes](redis-native-baseline.md) | Pending receipt, ownership, refusal and recovery; no live permission from documentation. |
| [Kubernetes Postgres](kubernetes-postgres.md) | How do I run one disposable CloudNativePG primary, and what does a Pod deletion keep? |
| [Kubernetes RabbitMQ](kubernetes-rabbitmq.md) | How do I run one disposable RabbitMQ broker, and what does a consumer crash redeliver? |
| [Kubernetes object storage](kubernetes-object-storage.md) | How do I run one disposable SeaweedFS store, and what survives a Pod deletion? |
| [Kubernetes document access](kubernetes-document-access.md) | How do two isolated Jobs share one object, and what fails closed? |
| [Kubernetes content bootstrap](kubernetes-content-bootstrap.md) | How does a disposable Job import the pinned Seyda Neen fixture into the lab object store? |
| [Kubernetes observability](kubernetes-observability.md) | How do I inspect and render the optional native five-release stack on the release cluster? |
| [Kubernetes Temporal](kubernetes-temporal.md) | How do I provision, inspect and operate the native Helm Temporal release with shared CNPG? |
| [Kubernetes service skeletons](kubernetes-skeletons.md) | How do I run four synthetic placeholders, and what does a duplicate operation id do? |
| [Local integration tests](local-integration-tests.md) | How do I run provider-free database and identity checks on a disposable database? |
| [Content package authoring](content-package-authoring.md) | How do I author, validate and pin a world, rule or start package? |
| [Uncertain work recovery](uncertain-work-recovery.md) | What do I read before holding, recording unknown, or escalating an uncertain Storyteller or workflow operation? |
| [Release and restore readiness](release-restore-readiness.md) | Which backup and restore checks are a selected requirement, a local record, hosted-unproven, or blocked? |
