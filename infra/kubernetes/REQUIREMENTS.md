# infra/kubernetes requirements

- **ID prefix:** `KUB`
- **Kind:** infrastructure unit
- **Owns:** what the release definition guarantees as a whole: that it deploys to any conforming cluster, what it requires of that cluster, how it is previewed, applied, upgraded, checked and torn down, and the baseline that every workload in it meets.
- **Does not own:** the application workloads ([charts/storyhand](charts/storyhand/REQUIREMENTS.md)), what each platform service provides (its own set under [`platform/`](platform/)), the local cluster ([infra/kind](../kind/REQUIREMENTS.md)), the images ([infra/images](../images/REQUIREMENTS.md)), the lifecycle rule for all infrastructure ([infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle)), or the order and compatibility of schema changes ([compatibility and delivery](../../docs/system/compatibility-and-delivery.md)).

## Purpose

This unit describes a released environment once, as desired state that any conforming Kubernetes cluster can run: a local [Kind cluster](../kind/REQUIREMENTS.md) for the rehearsal, a hosted one later.
Nothing is released today; what the last rehearsal on a cluster showed, and what it left out, is in the [README](README.md).
Consumers: the operator, through the [release runbooks](../../docs/runbooks/README.md), and the units it composes: the [application chart](charts/storyhand/REQUIREMENTS.md) and the [platform services](platform/).

## Promises

- **KUB-P1** **What was rehearsed is what is released.** The environment is described once. The same description can run on one workstation and at a hosting company, with exactly the same programs, and only one short file says what differs.
  For: [environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity), [artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout), [one definition for any conforming cluster](../../docs/decisions/0014-kubernetes-deployment.md#decision), [the Kind cluster](../kind/REQUIREMENTS.md).
- **KUB-P2** **The operator looks first, and changes only what they named.** They can see what a change would do before it is made. It reaches only the environment they named, touches nothing that somebody else put there, and a setup that lacks a service it needs is refused before anything happens. One hole is left: a service that is asked for inside the cluster, but is not part of the description yet, is passed over without a word.
  For: [infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [operator control](../../docs/system/observability-and-operability.md#operator-control), [operators inspect before they change anything](../../docs/product/policies/operator-authority.md#acting).
- **KUB-P3** **A release that fails leaves people with the version that works.** The steps go in their order. When one fails, the operator is told which, the steps that need it are not begun, and the running version goes on. What a failed update of the applications changed is put back.
  For: [schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes), [rollout](../../docs/system/compatibility-and-delivery.md#rollout), [failures leave a safe next step](../../docs/system/observability-and-operability.md#operator-control).
- **KUB-P4** **No ordinary step deletes what people wrote or paid for.** Installing, upgrading, switching off or removing a part keeps its data. Deleting an environment's data is a step of its own, for which its name has to be typed; that step is not built yet.
  For: [environment operations](../../docs/system/durability-and-recovery.md#required-behavior), [data survives everything but teardown](../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [history is exact and persistent](../../docs/product/foundations/vision.md#history-is-exact-and-persistent).
- **KUB-P5** **Whoever breaks into one part does not get the rest.** Each part runs without special rights and can be reached only by those that need it. No password stands in the description or in its commands.
  For: [least secret per process](../../docs/system/security-boundaries.md#invariants), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [the threat model](../../docs/architecture/threat-model.md).
- **KUB-P6** **One part in trouble does not take the others down.** No part can use up a machine's memory, nobody is sent to a part that is not ready, and emptying a machine for maintenance takes the copies of a part that runs more than once one after another. That more copies than the database can serve are refused is not built yet.
  For: [work is bounded by construction](../../docs/system/performance-and-capacity.md#invariants), [capacity admission](../../docs/system/performance-and-capacity.md#admission-and-bounds), [more processes carry more load](../../docs/system/performance-and-capacity.md#design-load).
- **KUB-P7** **"It works" means that a person can tell a story there.** An environment counts as working only after somebody signed in, played, came back and found their story, and never because its parts say that they are healthy. The journey is run by hand, with sessions made for it and without a fork; no check runs by itself.
  For: [status tells the truth](../../docs/system/observability-and-operability.md#operator-control), [artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout), [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior).

## Interface

The steps are in the [release runbooks](../../docs/runbooks/README.md).

### Offers

| Name                                      | Kind        | Statements                    |
| ----------------------------------------- | ----------- | ----------------------------- |
| `environments/<name>.yaml`                | values file | KUB-1, KUB-4, KUB-7 to KUB-10 |
| `helmfile --environment <name> diff`      | command     | KUB-13                        |
| `helmfile --environment <name> apply`     | command     | KUB-12, KUB-14 to KUB-17      |
| The teardown of an environment, not built | command     | KUB-21                        |
| The namespaces, with their baseline       | resources   | KUB-20, KUB-22, KUB-25        |

### Errors

| Error                                                          | Means                                                    | What changed                          | Statements             |
| -------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------- | ---------------------- |
| `storyhand needs postgres: …`, `the worker needs <service>: …` | A backing service is neither deployed nor attached       | Nothing                               | KUB-5                  |
| `object storage does not run in the cluster: …`                | `services.objectStorage.mode` is `in-cluster` or unknown | Nothing                               | KUB-33                 |
| `the model stand-in is only for …`                             | A reachable environment names the stand-in               | Nothing                               | KUB-34                 |
| `kubeContext is required`, `hostname is required`              | The environment does not name its target                 | Nothing                               | KUB-5, KUB-12          |
| Helm's refusal of the Kubernetes version                       | The cluster is outside the supported range               | Nothing                               | KUB-6                  |
| Helm's refusal to take over a resource                         | A resource of that name is there already                 | Nothing of that release               | KUB-16                 |
| Helmfile names a release as failed                             | It was not ready in time, or its Job failed              | That release; none that depends on it | KUB-15, KUB-17, KUB-28 |

### Configuration

The values and their defaults are in [`environments/defaults.yaml`](environments/defaults.yaml).

| Setting                                                           | Required                             | Checked by            | Statements     |
| ----------------------------------------------------------------- | ------------------------------------ | --------------------- | -------------- |
| `kubeContext`, `hostname`                                         | Yes                                  | Rendering             | KUB-5, KUB-12  |
| `images.registry` and a digest for each image                     | Yes, for each image that is deployed | The application chart | KUB-9          |
| `services.<service>.mode`: `in-cluster`, `external` or `disabled` | No                                   | Rendering             | KUB-4, KUB-5   |
| `modelStandIn`                                                    | No                                   | Rendering             | KUB-34, KUB-35 |
| `storageClass`                                                    | No                                   | The cluster           | KUB-7          |
| `gatewayApi.provided`, `gateway.service.type`                     | No                                   | Nothing               | KUB-8, KUB-10  |
| `replicas.<application>`                                          | No                                   | Nothing yet (KUB-30)  | KUB-26, KUB-30 |
| The other values of a unit, such as `billing.enabled`             | No                                   | That unit             | KUB-1          |

## Required behavior

### One description for every cluster

- **KUB-1** No chart, template or shared values file names a cluster, kubeconfig context, node, host address, cloud provider or a mechanism that only one kind of cluster has.
  Such facts appear only in one environment's values file under `environments/`; adding an environment adds that file and changes no chart or template. (for KUB-P1)
- **KUB-4** Each backing service (PostgreSQL, Redis, RabbitMQ, object storage, Temporal, telemetry export) is, per environment and independently of the others, deployed in the cluster, attached as an external endpoint, or disabled. (not built: RabbitMQ in the cluster)
  Only one in the cluster renders resources; the applications receive the same Secret and configuration keys either way. (for KUB-P1)
- **KUB-33** Object storage is the exception to KUB-4: it is attached or disabled, and asking for anything else, the cluster among it, is refused at rendering.
  Without it, a store would be asked for that no release holds ([object storage](platform/object-storage/REQUIREMENTS.md)). (for KUB-P2)
- **KUB-9** Every image is referenced by registry, repository and digest taken from values; no workload uses a mutable tag alone or depends on images placed on nodes by hand.
  Without it, a tag that was moved could bring in a program that nobody tested. (for KUB-P1)

### What a cluster must provide

- **KUB-6** Every chart declares the Kubernetes versions it supports; applying to a cluster outside that range is refused before any change. (for KUB-P2)
- **KUB-7** Persistent volumes are requested from the StorageClass named in the environment's values, or from the cluster's default StorageClass when none is named.
  The cluster provides dynamic provisioning for that class. (for KUB-P1)
- **KUB-8** The Gateway API CRDs, at the version the definition pins, are installed by the definition unless the environment's values declare that the cluster provides them.
  Without the exception, it would replace the CRDs that others on that cluster use. (for KUB-P1, KUB-P2)
- **KUB-10** How the Gateway is exposed (ClusterIP, NodePort or LoadBalancer) is a value; no environment needs a cloud load balancer.
  Without it, nothing could be rehearsed on a workstation. (for KUB-P1)
- **KUB-34** An environment may name a stand-in for the model supplier (`modelStandIn: true`, [WL-46](charts/storyhand/REQUIREMENTS.md#telling-stories)) only if its certificate comes from a local authority of its own (`tls.localCa: true`), which no other person's browser trusts; any other is refused at rendering.
  Without it, people could spend their allowance on text that nobody wrote for them. (for KUB-P2, KUB-P7)
- **KUB-35** Naming the stand-in adds a release of its own and changes no resource of another: the applications run the images and settings of a release without it.
  Without it, a rehearsal would show another program than the one that is released. (for KUB-P1)
- **KUB-11** The cluster's network plugin enforces NetworkPolicy. (inspection)
  Without it, every rule about who may reach whom (KUB-25) would be written down and followed by nobody. (for KUB-P5)

### Previewing and applying

Constrained by the [infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle).

- **KUB-5** If an enabled application needs a backing service that the environment neither deploys nor attaches, rendering fails with a message naming the service, and nothing is applied.
  The same happens for a service that is to run in the cluster and that the definition does not contain. (not built: this second case) (for KUB-P2)
- **KUB-13** One command shows what an apply would change, without changing the cluster. (demonstration) (for KUB-P2)
- **KUB-12** One command applies one environment's selected composition to the context named there, on an empty cluster too, in dependency order: CRDs and operators, platform services, the migration Job, then the applications. (demonstration)
  No command of this unit reads or changes the kubeconfig's current context: a release could go to whatever cluster the operator last looked at. (for KUB-P2, KUB-P3)
- **KUB-14** Applying an unchanged definition changes no resource; applying a changed one, including a version upgrade, brings the cluster to it. (demonstration)
  Without it, a repeated apply could stop what runs, and a preview would not be the whole truth. (for KUB-P2)
- **KUB-16** If a resource the definition would create already exists and was not created by it, apply refuses that release and leaves the resource unchanged. (demonstration) (for KUB-P2)

### When a step fails

- **KUB-15** Apply waits for each release to become ready within that release's timeout; if a release is not ready in time, apply reports that release as failed and applies no release that depends on it. (demonstration)
  At an installation the database counts as ready when the operator has made it, and the Gateway when it has its first certificate. (for KUB-P3)
- **KUB-17** If the migration Job fails, the applications are not upgraded and the running version keeps serving. (demonstration)
  Without it, the new version would meet a database that it does not know. (for KUB-P3)
- **KUB-32** When an update of the applications fails, everything that it changed is put back, and the version before runs on with its own settings.
  Without it, the settings of the failed try stay, and applying the version that worked fails, too. (for KUB-P3)
- **KUB-31** While a release stands as failed, a further apply does not pass over it: nothing that depends on it is applied until it is ready. (demonstration)
  Without it, repeating the command after a failed migration would bring in the new version all the same. (for KUB-P3)

### Checking an environment

- **KUB-19** After apply, one end-to-end smoke check confirms that the route reaches Web, that the API reports ready, and that the database holds at least the migrations of the running version. (not built)
  Without it, an apply that ends well could leave an address that answers nobody. (for KUB-P7)
- **KUB-29** An environment is accepted only on a demonstrated journey through its route, never on health or smoke results alone. (not built: the fork, and signing in through GitHub) (demonstration)
  A participant signs in, writes, reads back and forks a story; another is refused it (SP-99); it outlives a stop of each program and the database. (for KUB-P7)

### Data

Constrained by [durability and recovery](../../docs/system/durability-and-recovery.md#required-behavior).

- **KUB-20** Every persistent volume claim and database cluster the definition creates is kept when its release is upgraded or removed, also when it goes because its service was switched off. (for KUB-P4)
- **KUB-21** Teardown of an environment is a separate command that requires the environment and context to be confirmed by name; only it deletes persistent data. (not built) (for KUB-P4)

### What every workload meets

These hold for every workload in the definition, application or platform. A platform workload that its upstream chart cannot bring into line is listed in that service's set with the reason.

- **KUB-22** Every namespace the definition creates enforces the Pod Security Standard `restricted`. (for KUB-P5)
- **KUB-25** Every namespace denies ingress by default; NetworkPolicies allow only the flows the composition needs, named in the set of the service that receives them. (for KUB-P5)
- **KUB-23** Every container declares CPU and memory requests and a memory limit.
  Without it, one that leaks memory could push the database off its machine. (for KUB-P6)
- **KUB-24** Every container that receives traffic through a Service has a readiness probe, so the Service sends traffic only to ready Pods. (for KUB-P6)
- **KUB-26** Every workload with more than one replica has a PodDisruptionBudget, which lets at most one of its Pods be taken away at a time.
  Without it, emptying a machine could stop all copies at the same time. (for KUB-P6)
- **KUB-30** If all connections that a rollout may open to a database in the cluster exceed what it accepts, rendering fails and names both numbers. (not built)
  Counted are the old and new replicas, the migration, the billing repair, the clearing of expired sign-ins and Temporal's stores.
  Without it, adding copies would lock everybody out of the database. (for KUB-P6)

### Secrets

Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).

- **KUB-27** No secret value appears in the repository, a values file or an argument of this unit's commands; workloads reference Kubernetes Secrets by name. (inspection) (for KUB-P5)
- **KUB-28** When a Secret that a workload references is missing, the workload does not start, and its release fails (KUB-15); the [README](README.md#use) names every Secret an environment needs, with its keys. (demonstration)
  Without it, the API could take absent payment settings for payments that are switched off. (for KUB-P2, KUB-P3)

## Services

None: the unit is desired state for Helm and Helmfile, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                                                       | Kept until                   | Erased by                        | Statements     |
| ---------------------------------------------------------- | ---------------------------- | -------------------------------- | -------------- |
| Every volume and database cluster of an environment        | The environment is torn down | The teardown, which is not built | KUB-20, KUB-21 |
| The revisions of each release, which Helm keeps as Secrets | Helm's limit of revisions    | Helm                             | KUB-14, KUB-15 |

What is in the volumes, and its backups, belongs to the platform service that holds it.

## Invariants

None: every rule that always holds stands with the baseline under Required behavior, beside the step or workload it binds.

## Bounds

| Policy value                      | Value                                                              | Serves |
| --------------------------------- | ------------------------------------------------------------------ | ------ |
| `timeout` of a release            | 600 s, in [`helmfile.yaml.gotmpl`](helmfile.yaml.gotmpl)           | KUB-15 |
| `kubeVersion` of the local charts | From 1.35 up to and including 1.37, in each `Chart.yaml`           | KUB-6  |
| `postgres.maxConnections`         | 100, in [`environments/defaults.yaml`](environments/defaults.yaml) | KUB-30 |

## Best effort

None: an apply ends with every release ready, or names the one that is not.

## Concerns

| Concern                   | Answer                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: whoever holds the credential of the named cluster may apply; who gets it is decided outside this unit.                                                        |
| Untrusted input           | None: only the operator's own files and arguments are read; what comes from the network meets the [Gateway](platform/gateway/REQUIREMENTS.md).                      |
| Secrets and personal data | KUB-27, KUB-28                                                                                                                                                      |
| Concurrent calls          | None: Helm refuses to change a release while another change of it is under way.                                                                                     |
| Repetition and retry      | KUB-14, KUB-31                                                                                                                                                      |
| A dependency fails        | KUB-5, KUB-6, KUB-15, KUB-17, KUB-24                                                                                                                                |
| Atomicity                 | KUB-15: each release by itself, in order; the whole of an apply is not one step.                                                                                    |
| Retention and erasure     | KUB-20, KUB-21                                                                                                                                                      |
| Telemetry                 | None: `helmfile`, `helm` and `kubectl` report to the operator; the cluster's own signals are the [release observability's](platform/observability/REQUIREMENTS.md). |
| Paid or external calls    | None: the definition orders nothing from a hosting company; volumes and a load balancer that an environment asks for are its operator's choice.                     |

## Not required

- An in-cluster GitOps controller (Argo CD, Flux). It can be added later over the same charts and values.
- Managed secret storage or DNS management: each environment creates its Secrets and records ([security boundaries](../../docs/system/security-boundaries.md#not-required)).
- Multi-cluster, multi-region or autoscaling of the cluster.
- A status or diagnostic tool of its own: `helmfile`, `helm` and `kubectl` report status ([operator control](../../docs/system/observability-and-operability.md#operator-control)).
- Limiting what a workload may reach outside the cluster: whether a release needs that is open in [compatibility and delivery](../../docs/system/compatibility-and-delivery.md#not-required).
- Restoring a database: the [PostgreSQL platform](platform/postgres/REQUIREMENTS.md) (PG-10).

## Open questions

### Defects to fix

- **KUB-4, KUB-5:** with RabbitMQ set to `in-cluster`, everything renders without a word and without that service. This was rendered.
- **KUB-19, KUB-21:** neither the smoke check nor the teardown exists. The deploy runbook checks the route and the migration by hand, and nothing but deleting the whole cluster removes an environment's data.
- **KUB-29:** forks are not built, so the [journey](README.md#the-journey) does not fork. It makes its sessions with the sign-in package's code, so signing in through GitHub itself is not shown. Its judge in `scripts/repo-tools/stack-browser-proof.mjs` expects a 401 or 403 where the product answers 404, and nothing feeds it.
- **Defect:** in a release nobody can be given an allowance, because Admin runs in development only, so nobody there can write. The journey gives it with Usage's own code and the migration login. Decides: the owner, how an operator of a release does this. Waits: KUB-P7.
- **KUB-30:** 200 copies of the API render without a word, against a database that accepts 100 connections.
- **KUB-8:** switching `gatewayApi.provided` to true in a running environment removes the CRDs that the definition installed, and with them every route on that cluster. This was read, not tried. Decides: the tech lead, how they are kept.
- Backups are off in every environment, although the system asks for a [continuous backup](../../docs/system/durability-and-recovery.md#required-behavior), and nothing refuses or warns. Target: an environment with its database in the cluster names a destination (PG-8), or says in its file that its data may be lost.
- No runbook says how to replace a Secret. A running program keeps the value it started with, and an apply sees no difference, so the runbook restarts the programs that use it.
- **Defect:** a release does not record the revision of its definition. Going back puts the old images under the definition that is checked out then, so a changed setting that caused the trouble stays. Decides: the tech lead, how. Waits: KUB-P3 ([#328](https://github.com/DenisSkulovic/offscreen-rpg/issues/328)).

### Questions for the owner

- **Needs clarification:** how do we keep the program that faces the internet from reading the others' secrets? Traefik, with the usual rights of its chart, may read every Secret of the cluster, though it needs only the certificate, and the chart offers no setting that limits this together with the Gateway API. No released environment exists. Choices: Traefik with rights of our own, limited to the namespaces it serves, or another gateway without such rights. To be settled before the first hosted run. Decides: the owner, on a design that compares both. Waits: KUB-P5 ([#327](https://github.com/DenisSkulovic/offscreen-rpg/issues/327)).

### For the tech lead to find out

None is open: how each defect above is fixed is decided with its fix.
