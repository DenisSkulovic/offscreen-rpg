# Runbooks

**Choose the operating tier before choosing a command.** The ordinary routes below do not authorize protected mutation, live proof, provider spend or destructive recovery. Start from the correct checkout, verify target identity, and use the smallest necessary tier.

| Need | Start here |
| --- | --- |
| Source-only edits and tests | [Local development](local-development.md): no cluster or slot by default |
| First workstation or normal local operation | [Fresh clone](fresh-clone-bootstrap.md), then [development](development.md) |
| Deployment testing | [Deployment testing](deployment-testing.md), [dedicated test cluster](../../infra/clusters/README.md); separately authorized, native NOT RUN |
| Specific component proof | [Capability catalog](../../infra/verification/CAPABILITIES.md), then the exact component procedure and separately authorized target |
| Exceptional fault, uncertain outcome or restore | [Uncertain work](uncertain-work-recovery.md), [restore readiness](release-restore-readiness.md), [fault harness](kubernetes-fault.md); not ordinary startup |
| Dated lab experiments and historical receipts | Component-specific pages below and [evidence](../../evidence/README.md); the old disposable lab commands are not the default operating path |

[Workstation observability](workstation-observability.md) (target; persistent local metrics and incident reconstruction).

The [permanent capability catalog](../../infra/verification/CAPABILITIES.md) routes repeatable verification. [Infrastructure navigation](../../infra/README.md) lists current source and the recovery-only commands for legacy Kind and Tilt material.

Human-executable operating procedures (commands, prerequisites, safety).  
Source-adjacent package procedures may remain beside code.

| Runbook | Question |
| --- | --- |
| [Development](development.md) | How do I set up, run and stop host development with a per-checkout PostgreSQL? |
| [Deployment testing](deployment-testing.md) | How do I build images, run the migration Job and roll out on the dedicated test cluster? |
| [Fresh-clone bootstrap](fresh-clone-bootstrap.md) | Supported workstation preparation (host check, dependencies) and the route to development. |
| [Bootstrap acceptance](fresh-clone-bootstrap-acceptance.md) | Owner-operated proof, recorded evidence and deferred acceptance. Not the ordinary startup route. |
| [Legacy developer slots](dev-worktree-stacks.md) | Legacy recovery only: how do I inspect or stop an existing Tilt slot, and which former commands are refused? |
| [Legacy Kind platform](local-development-platform.md) | Legacy recovery only: which read-only and owned-stop commands exist for the former dev and release Kind clusters? |
| [Local development](local-development.md) | Which tests require zero infrastructure, and how do I distinguish source-only work, owned dev slots and historical release-lab procedures? |
| [Game Authority seam](local-development.md#game-authority-seam) | How does the optional private story process stay off the public API and off Compose? |
| [Kubernetes lab](kubernetes-lab.md) | How do I create and delete the disposable kind cluster without touching Compose volumes? |
| [Kubernetes developer UI](kubernetes-developer-ui.md) | How do I open Tilt and a Headlamp kubeconfig for `kind-offscreen-release` on loopback? |
| [Kubernetes gateway](kubernetes-gateway.md) | Authorized synthetic Gateway API routing proof on the disposable release target. |
| [Kubernetes Redis](kubernetes-redis.md) | Optional isolated Redis install and smoke; inspect native baseline for current operator constraints. |
| [Native Redis failure notes](redis-native-baseline.md) | Pending receipt, ownership, refusal and recovery; no live permission from documentation. |
| [Kubernetes Postgres](kubernetes-postgres.md) | How do I run one disposable CloudNativePG primary, and what does a Pod deletion keep? |
| [Kubernetes RabbitMQ](kubernetes-rabbitmq.md) | How do I run one disposable RabbitMQ broker, and what does a consumer crash redeliver? |
| [Kubernetes fault harness](kubernetes-fault.md) | How do I delete one broker consumer before ack, and what does a replay prove? |
| [Kubernetes object storage](kubernetes-object-storage.md) | How do I run one disposable SeaweedFS store, and what survives a Pod deletion? |
| [Kubernetes document access](kubernetes-document-access.md) | How do two isolated Jobs share one object, and what fails closed? |
| [Kubernetes content bootstrap](kubernetes-content-bootstrap.md) | How does a disposable Job import the pinned Seyda Neen fixture into the lab object store? |
| [Kubernetes observability](kubernetes-observability.md) | How do I plan/ensure the optional native five-release stack and run authorized synthetic proof on a disposable cluster? |
| [Kubernetes Temporal](kubernetes-temporal.md) | How do I provision, inspect and operate the native Helm Temporal release with shared CNPG? |
| [Kubernetes service skeletons](kubernetes-skeletons.md) | How do I run four synthetic placeholders, and what does a duplicate operation id do? |
| [Local integration tests](local-integration-tests.md) | How do I run provider-free database and identity checks on a disposable database? |
| [Provider-free game tests](provider-free-game-tests.md) | Bounded launch-grant harness; real lab SQL writes require separate operator permission. |
| [Local Storyteller rehearsal](local-storyteller-rehearsal.md) | How do I run a provider-free Chamber demo, and where does an explicitly authorized paid rehearsal stay separated? |
| [ChatGPT design snapshot](chatgpt-design-snapshot.md) | How do I export a source ZIP for design investigation in ordinary ChatGPT? |
| [Agent-native harness evaluation](agent-native-harness-evaluation.md) | Where is the historical A/B method after the fake runner was removed? |
| [Content package authoring](content-package-authoring.md) | How do I author, validate and pin a world, rule or start package? |
| [Uncertain work recovery](uncertain-work-recovery.md) | What do I read before holding, recording unknown, or escalating an uncertain Storyteller or workflow operation? |
| [Release and restore readiness](release-restore-readiness.md) | Which backup and restore checks are a selected requirement, a local record, hosted-unproven, or blocked? |

**Historical only:** [bootstrap design record](fresh-clone-bootstrap-design-history.md) retains prior proposals and their rationale. It is not a second operator procedure; use the current bootstrap and acceptance owners above.
