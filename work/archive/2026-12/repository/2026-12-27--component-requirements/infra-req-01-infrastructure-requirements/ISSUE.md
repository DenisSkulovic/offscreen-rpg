# INFRA-REQ-01 | The infrastructure has target requirement sets

**Type:** Documentation
**State:** Done

**Standing:** The owner approved D1 to D7 as recommended (2026-12-11, in conversation). Sets are written unit by unit; see [progress](#progress).
**Parent:** [Component requirements](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation)

## Outcome

Every infrastructure unit has a target requirement set in the [requirement-set shape](../../../../../../.agents/rules/documentation.md#requirement-sets), written from what a conventional, cluster-agnostic Kubernetes release definition, a local Kind cluster and a Docker Compose development environment must provide. The current `infra/` source is evidence of what exists, not authority. Conformance (rebuilding `infra/` to the sets) is separate work, one issue per unit, after the sets are accepted.

## Requirements

- **Kind of change:** requirements change (specification only). No production or infrastructure source changes here.
- **Sources:** [compatibility and delivery](../../../../../../docs/system/compatibility-and-delivery.md) (**CD**), [engineering environment](../../../../../../docs/system/engineering-environment.md) (**EE**), [observability and operability](../../../../../../docs/system/observability-and-operability.md) (**OBS**), [security boundaries](../../../../../../docs/system/security-boundaries.md) (**SEC**), [durability and recovery](../../../../../../docs/system/durability-and-recovery.md) (**DUR**), the [deployment view](../../../../../../docs/architecture/deployment.md), the owner's recorded intent in [release environment](../../../../../backlog/release-environment/PROPOSAL.md) (**REL**) and [platform-estate simplification](../../../../../backlog/platform-estate-simplification/PROPOSAL.md) (**PES**), the owner's direction of 2026-12-11 in conversation (**OWN**), and industry convention for each unit kind (**CONV**). CONV statements enter a set only with owner approval.
- **Industry basis for CONV:** the Helm chart best practices guide; Helmfile (declarative releases across environments); the Kubernetes documentation on Pod Security Standards (`restricted`), resource management, probes, PodDisruptionBudgets and NetworkPolicy; the Gateway API specification; cert-manager; CloudNativePG (operator-managed PostgreSQL, Barman Cloud backups to object storage); the upstream Temporal, Traefik, OpenTelemetry Collector, Prometheus, Loki, Tempo and Grafana charts; the RabbitMQ Cluster Operator; the Twelve-Factor App (backing services as attached resources, configuration in the environment); Kind's own documentation for local clusters.

## What exists (inventory, 2026-12-11, main `8aad821fd`)

- About 105k lines of custom Node, shell and Python under `infra/`, roughly half of it tests of that tooling. The deployment that actually runs is small: two Dockerfiles, a 7-template application chart, the vendored CloudNativePG manifest with one `Cluster`, and a Traefik install, applied by hand from runbooks to Kind cluster `kind-offscreen-test`.
- Everything else (Temporal, Redis, RabbitMQ, object storage, cluster observability, status, verification, chaos) is a "toolkit" of imperative installers that targets a second Kind cluster, `kind-offscreen-release`, by hardcoded name. PostgreSQL and the Gateway each have two install mechanisms, one per cluster.
- Each toolkit installer is a custom state machine around Helm: fresh-install only, no upgrade, a durable "pending fence", custody locks, receipts and an observer (Redis alone is about 11k lines for one Deployment). This follows the current [infrastructure lifecycle](../../../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) system rule ("create or reuse, otherwise refuse; never overwrite").
- Kind and workstation specifics leak into what should be cluster-agnostic: `imagePullPolicy: Never`, `storageClass: local-path` and `standard`, the `127.0.0.1:6443` API address, host memory probes, `kind load` image distribution, `lab-*` names, hardcoded contexts.
- Development (Compose) support, workstation setup (`host/`) and the workstation flight recorder (`monitoring/`) also live under `infra/`, mixed with the Kubernetes source.

## Target unit map

The sets separate three things the owner named: the **Kubernetes release definition** (works on any conforming cluster), the **Kind cluster** (one place to run it locally) and the **development environment** (Compose). Paths are the target layout; moving files is conformance work.

| Unit (target path)                               | Prefix | Owns                                                                                                                                                 |
| ------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `infra/kubernetes/` (the release definition)     | `KUB`  | What the release composition guarantees as a whole, what it requires of a cluster, how it is applied, upgraded and torn down, per-environment values |
| `infra/kubernetes/charts/storyhand/`             | `WL`   | The application workloads: Web, API, Worker, the migration Job and the route                                                                         |
| `infra/kubernetes/platform/postgres/`            | `PG`   | PostgreSQL through CloudNativePG: cluster, roles, connection secrets, backups                                                                        |
| `infra/kubernetes/platform/gateway/`             | `GW`   | The edge: Gateway API implementation, listeners, TLS                                                                                                 |
| `infra/kubernetes/platform/temporal/`            | `TMP`  | The durable-execution server on PostgreSQL                                                                                                           |
| `infra/kubernetes/platform/redis/`               | `RDS`  | The cache instance                                                                                                                                   |
| `infra/kubernetes/platform/rabbitmq/`            | `MQ`   | The message broker (kept for a later consumer, PES)                                                                                                  |
| `infra/kubernetes/platform/object-storage/`      | `OS`   | The S3-compatible store                                                                                                                              |
| `infra/kubernetes/platform/observability/`       | `OBR`  | The release telemetry stack (replaces the current release section of `platform/observability/REQUIREMENTS.md`)                                       |
| `infra/kind/`                                    | `KND`  | A local cluster that satisfies the cluster requirements of `KUB`                                                                                     |
| `infra/images/`                                  | `IMG`  | The release images and their publication                                                                                                             |
| `infra/development/` with the root Compose files | `DEV`  | The development backing services (the dev observability group `OBG` and Phoenix `OBP` sets stay as they are)                                         |

`host/` and `monitoring/` are workstation tooling, not infrastructure of the product: see D6.

## Candidate statements

IDs are assigned when each set is written. The bracket gives the source.

### KUB: the release definition

**Portability**

- The definition deploys to any Kubernetes cluster that meets the cluster requirements below; nothing in it names a particular cluster, context, node, host address or provider. [OWN, CD environment parity]
- Everything that differs between environments (domain, storage class, image registry, replica counts, resource sizes, whether a backing service is in-cluster or external) is a value in that environment's values file; charts and templates are identical across environments. [OWN, CONV]
- Each backing service (PostgreSQL, Redis, RabbitMQ, object storage, Temporal, telemetry export) is either deployed in the cluster or attached as an external endpoint, chosen per environment, so a hosted environment can use managed services (for example RDS, ElastiCache, Amazon MQ, S3) without changing the application chart. [CONV: Twelve-Factor backing services] → **D4**
- Each platform service is enabled independently; an environment runs any subset that satisfies the applications it deploys. [PES: a toolkit used in subsets]

**Cluster requirements** (what the definition needs from a cluster)

- A supported Kubernetes minor version range, stated once. Each chart's range covers the upstream-supported minors (KUB-6).
- A default StorageClass with dynamic provisioning, or one named in values.
- Gateway API CRDs at a stated version, installed by the definition unless the environment declares them provided.
- An image registry the nodes can pull from; images are referenced by digest. [CD: artifacts identified by content]
- No requirement for a cloud load balancer: how the Gateway is exposed (ClusterIP, NodePort, LoadBalancer) is a value.

**Applying it**

- One command applies the whole selected composition to an explicitly named context, in dependency order (CRDs and operators, then platform services, then the migration Job, then the applications). [CONV: Helmfile; CD schema changes] → **D1, D2**
- Applying is declarative and idempotent: applying an unchanged definition changes nothing, and applying a changed one converges the cluster to it, including version upgrades. [CONV] → **D1**
- A diff of what an apply would change is available without changing the cluster. [CONV]
- The definition never adopts, overwrites or deletes a resource it did not create (Helm's ownership metadata enforces this). [OBS lifecycle, kept]
- Removing a service from the selection, or applying, never deletes persistent data; volume claims and database clusters survive release removal, and deleting data is a separate, explicitly confirmed teardown. [OBS lifecycle: additive by default, kept]
- The migration Job runs and succeeds before the new API version is rolled out, from the same image. [CD schema changes]

**Workload baseline** (every workload, application or platform, where the upstream chart allows it)

- Runs under the Pod Security Standard `restricted` profile: nonroot, no privilege escalation, read-only root filesystem where the image supports it. [CONV, SEC]
- Declares CPU and memory requests and a memory limit. [CONV]
- Has readiness and liveness probes. [CONV, OBS health]
- Each namespace denies ingress by default and allows only the traffic the composition needs. [CONV] → **D5**
- Secrets are Kubernetes Secrets referenced by name; no secret value is in the repository, a values file or a command line. How they are created per environment (by hand, External Secrets, a cloud secret store) is outside the definition. [SEC] → **D5**

**Not required (proposed)**

- A GitOps controller in the cluster (it can consume the same charts and values later). → **D2**
- Multi-cluster, multi-region or cluster autoscaling.

### WL: application workloads

- Web, API and Worker each run as a Deployment from an immutable image referenced by digest, with probes, resources, graceful termination and a PodDisruptionBudget when replicas are more than one. [CONV, CD rollout]
- The Worker workload exists, so story writing runs in the release environment. (not built) [REL: the whole infrastructure as a real company runs it; deployment view gap]
- One route: API paths to the API, everything else to Web, attached to the Gateway named in values. [current section, kept]
- The migration Job is rendered separately and run before the application upgrade; the application release excludes it. [CD schema changes, current section]
- Configuration reaches the applications through environment variables and Secret references, one binding per backing service. [CONV, Twelve-Factor]
- Rolling updates keep old and new versions serving together. [CD rollout]

### PG: PostgreSQL

- The CloudNativePG operator at a pinned version and one PostgreSQL `Cluster` with an instance count set in values (one locally; three for a highly available environment). [CONV] → **D5**
- Separate migration and runtime roles, plus one role and database pair per further consumer (Temporal history and visibility). [SEC, current section]
- Continuous backup (base backups and WAL archiving) to object storage, with a stated retention, and a tested restore procedure. [CONV, DUR] Objectives PG-13 and PG-14: 5-minute recovery point, 1-hour recovery time, daily base backups kept 30 days. → **D5**
- Connection details reach consumers only through the Secrets the operator generates.
- Topology changes (instance count) are a values change applied like any other; there is no separate topology tool. [CONV; replaces `topology/`]

### GW: edge

- A Gateway API implementation at a pinned version (Traefik today) and one Gateway, named in values.
- TLS terminates at the Gateway with certificates issued by cert-manager, from an issuer chosen per environment (a self-signed or local CA on Kind, a public ACME issuer when hosted). [CONV, SEC Needs clarification] → **D5**
- HTTP redirects to HTTPS where TLS is enabled.

### TMP, RDS, MQ, OS: other platform services

Each is the upstream chart or operator at a pinned version with environment values; the requirements state the service level each must give its consumers, not installer behavior.

- **TMP:** Temporal persisted on the PostgreSQL roles above; schema setup is part of the chart's install and upgrade; application namespaces are declared in values. [current section, CONV]
- **RDS:** a cache that requires authentication and is never an authority; persistence off; eviction policy stated. [DEV parity, cache `CA` set]
- **MQ:** a broker through the RabbitMQ Cluster Operator; durable queues on a persistent volume; authenticated, cluster-internal. [PES keep, CONV]
- **OS:** an S3-compatible endpoint with one bucket and one scoped credential per consumer; on a hosted environment the same binding points at the provider's object storage. [current section, CONV]

### OBR: release observability

- The applications export OpenTelemetry to one Collector; metrics, logs and traces are stored and shown with dashboards provisioned from the repository. [current set, CONV]
- Telemetry history survives the loss of the cluster: it is retained outside the cluster's failure domain. [REL] Settled 2026-12-11 by industry practice: the cluster only collects and exports; hosted environments use a managed backend or a stack in a separate cluster or account, and Kind uses a workstation Compose release instance of the observability group (OBG-33 to OBG-36).

### KND: the Kind cluster

- One Kind configuration creates a local cluster that meets every `KUB` cluster requirement: a default StorageClass, a local image registry the nodes pull from (instead of loading images onto nodes), and the Gateway reachable from the workstation on a stated port. [CONV: Kind's local-registry guide]
- Its API server and exposed ports bind to loopback only. [EE local environments]
- Creating and deleting it are plain Kind commands; deleting it deletes its data. Nothing in `infra/kubernetes/` refers to it. [OWN]
- One release cluster definition replaces the two today (`kind-offscreen-test`, `kind-offscreen-release`). → **D3**

### IMG: images

- Web, API and Worker images build reproducibly from the pinned toolchain and lockfile, run as nonroot, and are published to a registry and referenced by digest. [EE, CD rollout, current section]
- The Worker image exists. (not built) [REL]

### DEV: development

The current [section](../../../../../../infra/development/REQUIREMENTS.md) is a candidate set. It is rewritten in the same shape; its only infrastructure change proposed here is that Compose service definitions mirror the release services' major versions. [CD environment parity, CONV]

## Owner decisions

All seven were approved as recommended by the owner on 2026-12-11, including the retirements in D3 and D7. The owner also delegated every remaining open question to industry practice; those are settled in the sets. The CONV statements above are therefore approved for the sets.

- **D1 Lifecycle model (system requirement change).** The current [infrastructure lifecycle](../../../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) rule forbids overwriting and upgrading; it is why every installer is a fresh-only state machine. Kubernetes practice is declarative reconciliation: apply the desired state, converge, upgrade by changing a pin. **Recommendation:** rewrite the rule for both environments as: declarative and idempotent apply to an explicit target; never adopt or delete what the definition did not create; never delete persistent data except by an explicit teardown; an operator or migration with an unknown outcome is inspected before re-apply. Drop: fresh-only install, pending fences, custody locks, receipts.
- **D2 Tool.** **Recommendation:** Helm charts (upstream where one exists) orchestrated by one Helmfile with one environment per target. Alternatives: an umbrella Helm chart (cannot order CRDs and operators cleanly), Kustomize (weak for third-party charts), Argo CD or Flux (needs an in-cluster controller; can be added later over the same charts and values).
- **D3 One release cluster.** Replace `kind-offscreen-test` and `kind-offscreen-release` with one Kind definition, and retire the toolkit installers, `environments/`, `platform/common/` and the Kind-specific image distribution as each service gets its conventional replacement. This is retirement of infrastructure source; no running cluster or data is touched without a separate operation.
- **D4 External backing services.** Make every backing service switchable between in-cluster and external per environment (needed for EKS with managed services). Recommended.
- **D5 Production safeguards in scope now.** Recommended as required in the definition (enabled or sized per environment): TLS through cert-manager, PostgreSQL continuous backup to object storage with retention, default-deny NetworkPolicies, Pod Security `restricted`, PodDisruptionBudgets, an HA instance count as a value. Secrets stay plain Kubernetes Secrets created per environment; External Secrets is not required now.
- **D6 Workstation tooling.** `host/` and `monitoring/` are workstation tools, not product infrastructure. **Recommendation:** move them to `tools/` in their conformance issue; `monitoring/` keeps its set.
- **D7 Verification.** Replace `infra/verification/` (custom verify and diagnostic engines, the chaos controller, past work-item acceptance such as `turn03`, `release-acceptance`, skeleton fixtures) with a `helm test` smoke per release plus one end-to-end release smoke (route, API health, migration applied). This retires those tools; their still-required guarantees are restated as `KUB`/`WL` statements first.

## Scope

- **In scope:** the requirement set and its specification tests, as the Outcome states.
- **Out of scope:** changes to production or harness source; each unmet statement is `(not built)` and owned by its own conformance issue.

## Specification impact

| Specification | Disposition | Evidence or decision                                 |
| ------------- | ----------- | ---------------------------------------------------- |
| Product       | Unchanged   | No product behavior                                  |
| System        | Unchanged   | Rules cited as sources keep their statements         |
| Component     | Changed     | The unit's requirement set, written by this issue    |
| Related pages | Changed     | The component requirements epic lists the unit's set |

## Plan

Write the set unit by unit, then its specification tests, then record the conformance findings in this record.

## Verification plan

- **Acceptance criteria:** every machine-checkable statement has a passing specification test; every other statement is marked inspection or `(not built)`.
- **Checks:** the unit's specification tests and `pnpm docs:check`.

## Footprint

Documentation and specification tests only; counts are in `git log` for the branch.

## Progress

| Unit                            | Set                                                                                                                                                                                                                                                                        | Spec tests                                                                  | State                                        |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------- |
| System rule (D1, D5)            | [infrastructure lifecycle](../../../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [durability](../../../../../../docs/system/durability-and-recovery.md), [security](../../../../../../docs/system/security-boundaries.md#not-required) | n/a                                                                         | rewritten                                    |
| `KUB`                           | [infra/kubernetes](../../../../../../infra/kubernetes/REQUIREMENTS.md)                                                                                                                                                                                                     | `infra/kubernetes/tests/definition.test.mjs`: all PASS                      | built (INFRA-01)                             |
| `WL`, `PG`, `GW`                | under [infra/kubernetes](../../../../../../infra/kubernetes/)                                                                                                                                                                                                              | one `tests/*.test.mjs` per unit: all PASS                                   | built (INFRA-01)                             |
| `KND`                           | [infra/kind](../../../../../../infra/kind/REQUIREMENTS.md)                                                                                                                                                                                                                 | `infra/kind/tests/cluster.test.mjs`: PASS but KND-4 todo (old image loader) | built (INFRA-01) except KND-4, KND-9, KND-10 |
| `TMP`, `RDS`, `MQ`, `OS`, `OBR` | under [infra/kubernetes](../../../../../../infra/kubernetes/)                                                                                                                                                                                                              | one `tests/*.test.mjs` per unit, all todo                                   | written; INFRA-02                            |
| `IMG`                           | [infra/images](../../../../../../infra/images/REQUIREMENTS.md)                                                                                                                                                                                                             | `native-artifacts.test.mjs`: IMG-7 todo                                     | written; INFRA-03                            |
| `DEV`                           | [infra/development](../../../../../../infra/development/REQUIREMENTS.md)                                                                                                                                                                                                   | `environment.test.mjs` and retitled launcher tests: 4 todo                  | written; INFRA-04                            |

**INFRA-01 (release definition), on `main` as `eb2f3a8b2`.** Demonstrated on a new Kind cluster `storyhand-local` on 2026-12-11: registry, cluster and Secrets created; the whole definition applied with the API and Web images by digest; migrations applied as the `storyhand-migration` release; Web `200` and API `401` through the Gateway over HTTPS with the local CA's certificate; the PostgreSQL release test passed as the runtime role (PG-11); a Pod outside the allowed namespaces could not reach the database (PG-7, KND-3); a second `diff` showed no change; the node used 2.2 GiB; deleting the cluster removed only its node, volume and context, and the registry and its images survived (KND-8). Corrections the run found: the database roles are `game_migrate` and `game_runtime`, the names the applied migration history grants to (DB-33); the API Service is `game-api`, the one origin Web accepts; database connections are encrypted (PG-15, new); the runtime role needs `CONNECT`; `kind delete cluster` takes the name; the Web production build no longer type-checks the browser tests, which import from `infra/` outside the image context. The merge with `main` also built WL-14 to WL-19 (rendered, not re-run on a cluster). The control edits landed as owner-approved tooling issue INFRA-TOOL-01 (`8ec7adfba`, reviewed revision `920e4b85b`): the CI infrastructure job runs `pnpm release:check` with pinned Helm and Helmfile, and `.prettierignore` covers the new templates. Owner-approved tooling issue INFRA-TOOL-02 (`38f60972c`, reviewed revision `8148e513e`) builds Story Play before the development tests, which the Provision CLI tests need, and runs `pnpm release:check` as its own step even when those fail; the infrastructure job passed on GitHub for the first time since at least `743f698ab` (run on `b5e675d82`: development 210 pass, release 52 pass). Removed: `infra/workloads/` (chart moved; its old chart test and release profile are superseded by `WL` and the environment values) and the separate migrate runbook (migration is a release of `apply`). Runbook coverage of that run: [create the cluster](../../../../../../docs/runbooks/release/create-cluster.md) steps 1 to 4 and its verification; [deploy a version](../../../../../../docs/runbooks/release/deploy.md) steps 1, 2 and 4 and verification 1 to 4, with placeholder GitHub OAuth values so sign-in was not exercised, and step 3 not exercised.

### Untraced tests (DEV)

- `docker-identity.test.mjs` (18 tests) and the launcher tests of engine, bind-source and per-service ownership verification: implementation tests of machinery DEV declares not required; they go with that machinery in conformance.
- `usage-operator.test.mjs`, `provision-cli.test.mjs` and the Admin launcher tests: they prove Usage provisioning, story-writing lanes and local Admin, which their own units own; they move with that tooling, not into DEV.
- The remaining launcher and config tests are implementation tests of today's launcher; conformance replaces the launcher with plain Compose commands and keeps only tests that prove DEV statements.
