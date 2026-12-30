# infra/kind requirements

- **ID prefix:** `KND`
- **Kind:** infrastructure unit
- **Owns:** the local Kubernetes cluster on a workstation on which the release definition is rehearsed, its image registry, the object store beside it, and the Secrets of that environment.
- **Does not own:** anything deployed into it and the values of its environment, `infra/kubernetes/environments/kind.yaml` ([release definition](../kubernetes/REQUIREMENTS.md)), the images ([infra/images](../images/REQUIREMENTS.md)), or development, which needs no cluster ([local environments](../../docs/system/engineering-environment.md#local-environments)).

## Purpose

This unit gives one workstation a disposable Kubernetes cluster that meets every [cluster requirement](../kubernetes/REQUIREMENTS.md#what-a-cluster-must-provide) of the release definition, so that a release is rehearsed on a real cluster.
Kind is one place to run the release; nothing in the release definition depends on it.
Consumers: the operator who rehearses a release ([create the cluster](../../docs/runbooks/release/create-cluster.md)), and the [release definition](../kubernetes/REQUIREMENTS.md).

## Promises

- **KND-P1** **A release can be tried on one machine, for nothing.** A real cluster is there after a few known commands, gets its programs in the same way as a hosted one, and is thrown away when it is no longer needed.
  For: [the release path is rehearsed for real](../../docs/system/compatibility-and-delivery.md#environment-parity), [the decision for Kind](../../docs/decisions/0014-kubernetes-deployment.md#decision), [the release definition](../kubernetes/REQUIREMENTS.md) (KUB-P1).
- **KND-P2** **The cluster and its passwords stay with the operator.** It and everything it offers answer only on the workstation itself, and its passwords are shown to no other program there. One gap is left: while they are made, another program on the machine could read them.
  For: [local environments](../../docs/system/engineering-environment.md#local-environments), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).
- **KND-P3** **Throwing it away hurts nothing else.** The cluster goes with all its data, and everything else on the machine stays as it was.
  For: [only what it owns](../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [the release definition](../kubernetes/REQUIREMENTS.md) (KUB-P4).
- **KND-P4** **The machine stays usable.** The rehearsal leaves room for development beside it. That is an aim: it was never measured with everything running.
  For: [local environments keep the workstation's headroom](../../docs/system/performance-and-capacity.md#admission-and-bounds), [the footprint on a workstation](../../docs/decisions/0014-kubernetes-deployment.md#decision-drivers).
- **KND-P5** **What happened can still be read when the cluster is gone.** Its records go to a place outside of it. What the cluster itself knows is not among them yet.
  For: [release observability](../kubernetes/platform/observability/REQUIREMENTS.md) (OBR-7), [runtime evidence](../../.agents/rules/runtime-evidence.md).

## Interface

The commands and their order are in the [README](README.md#use).

### Offers

| Name                                                                | Kind               | Statements             |
| ------------------------------------------------------------------- | ------------------ | ---------------------- |
| `cluster.yaml`, for `kind create cluster` and `kind delete cluster` | Kind configuration | KND-1 to KND-3, KND-5  |
| `registry.sh start`, `registry.sh connect`                          | commands           | KND-1, KND-4, KND-5    |
| `observability.sh start`, `observability.sh stop`                   | commands           | KND-9                  |
| `objects.sh start`, `objects.sh stop`, `objects.sh check`           | commands           | KND-13 to KND-16       |
| `secrets.sh`                                                        | command            | KND-11, KND-12, KND-18 |

### Errors

| Error                                                | Means                                         | What changed | Statements |
| ---------------------------------------------------- | --------------------------------------------- | ------------ | ---------- |
| Kind's refusal of a name that is taken               | The cluster exists already                    | Nothing      | KND-1      |
| `usage: … start\|connect`                            | The registry command is not one of the two    | Nothing      | KND-1      |
| `set GITHUB_CLIENT_ID …`, `set GITHUB_CLIENT_SECRET` | A value that only the operator has is missing | Nothing      | KND-11     |
| `usage: … start\|stop\|check`                        | The store command is not one of the three     | Nothing      | KND-13     |
| `run infra/kind/objects.sh start first`              | The store has not made its binding yet        | Nothing      | KND-11     |
| `check failed: …`                                    | The store does not do what it must            | Nothing      | KND-13     |

### Configuration

| Setting                                    | Required                                        | Checked by   | Statements |
| ------------------------------------------ | ----------------------------------------------- | ------------ | ---------- |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | For `secrets.sh`, in the operator's environment | `secrets.sh` | KND-11     |

## Required behavior

### The cluster

- **KND-1** One Kind configuration file defines the cluster; creating it is Kind's own `create cluster` with that file and deleting it is `delete cluster` with the name the file gives. (demonstration)
  Only starting the local registry comes before, and only pointing the nodes at it comes after (KND-4). (for KND-P1)
- **KND-2** The node image is pinned by version and digest, and its Kubernetes version is within the range the release definition supports ([KUB-6](../kubernetes/REQUIREMENTS.md#what-a-cluster-must-provide)). (for KND-P1)
- **KND-3** The cluster has a default StorageClass with dynamic provisioning and a network plugin that enforces NetworkPolicy (KUB-7, KUB-11). (demonstration)
  Without the plugin, a rehearsal would not show that a program is cut off from what it needs. (for KND-P1)

### Images and Secrets

- **KND-4** A local image registry on the workstation serves images to the cluster's nodes, which pull from it like any registry ([KUB-9](../kubernetes/REQUIREMENTS.md#one-description-for-every-cluster)); images are never loaded onto nodes directly. (not built: the older way that loads them is still in the repository)
  Without it, the rehearsal would skip a step on which a real release can fail. (for KND-P1)
- **KND-13** `objects.sh start` runs one object store beside the cluster, from development's image, with the Worker's bucket, a login for the Worker and one for the API, and the expiry of Temporal's texts in force.
  Without it, the Worker of the rehearsal would have nowhere to store, and an erased text would stay. (for KND-P1)
- **KND-17** If the login in an existing `object-storage-worker` or `object-storage-api` is not the one that the store made, `secrets.sh` says so and fails.
  Without it, a program would be refused by the store, and nobody would know why. (for KND-P1)
- **KND-15** `objects.sh start` run again keeps what it made, and `stop` keeps the data.
  When a file with keys is lost, the next start makes new ones that the store takes.
  Without it, a second start would lock the Worker out. (for KND-P1)
- **KND-16** `objects.sh check` shows that the running store does what [object storage](../kubernetes/platform/object-storage/REQUIREMENTS.md) asks of one (OS-6, OS-10).
  Without it, a store that ignores a rule would pass for one that keeps it. (for KND-P1)
- **KND-11** `secrets.sh` creates the Secrets that this environment needs, `object-storage-worker`, `object-storage-api` and `storyhand-worker` among them, and never replaces one that exists.
  The latter's writer reaches no supplier, so nothing there costs money.
  Without it, a second run would sign everybody out, and running programs would hold a database password that no longer works. (for KND-P1)
- **KND-18** The writer route that `secrets.sh` puts into `storyhand-worker` leads to the model stand-in of the cluster ([WL-46](../kubernetes/charts/storyhand/REQUIREMENTS.md#telling-stories)).
  Without it, no story could be written on the local cluster. (for KND-P1)
- **KND-12** No value of a Secret is given to a program as a command argument. (not built)
  Without it, every other program on the machine can read it while the command runs. (for KND-P2)

### The border of the workstation

Constrained by [local environments](../../docs/system/engineering-environment.md#local-environments).

- **KND-5** The cluster publishes one port, which leads to the Gateway's NodePort named in the Kind environment's values (KUB-10); that port, the API server, the registry and the object store bind to loopback only.
  The port is 443, as in the address that the applications are given.
  Without it, GitHub sends people to a dead address. (for KND-P1, KND-P2)

- **KND-14** The Pods reach the object store on the network of Kind at the name that its Secret holds, and only its S3 service, on two ports that both ask for a login: its own parts that ask for no login listen inside its container. (for KND-P2)

### Telemetry

- **KND-9** The Kind environment sends its telemetry out of the cluster (OBR-3), to the part of the workstation's [observability group](../platform/observability/dev/REQUIREMENTS.md) that keeps a release's records (OBG-33). (demonstration) (for KND-P5)

### Deletion

- **KND-8** Deleting the cluster deletes every volume and database inside it, and nothing else: other Docker containers, volumes, networks and kubeconfig contexts are unchanged. (demonstration)
  The registry and its images survive, as do the object store and its data. (for KND-P3)

## Services

None: the unit is a Kind configuration and short scripts around Kind, Docker and `kubectl`, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                                                 | Kept until                                                | Erased by                                            | Statements    |
| ---------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------- | ------------- |
| Every volume, database and Secret inside the cluster | The cluster is deleted                                    | `kind delete cluster`                                | KND-8, KND-11 |
| The images in the local registry                     | The registry's container is removed                       | The operator, with Docker                            | KND-8         |
| The objects in the store beside the cluster          | Their rule, their owner, or the store's volume is removed | The store, the programs, or the operator with Docker | KND-8, KND-13 |
| The keys of the store, in two files of the checkout  | The operator removes them                                 | The operator                                         | KND-13        |

## Invariants

None: the borders of the cluster are its required behavior (KND-5, KND-8).

## Bounds

- **KND-10** **Objective:** with the full composition running and ordinary local traffic, the cluster's node uses at most 6 GiB of memory, measured as the node container's memory usage. (demonstration) (not built: never measured) (for KND-P4)

## Best effort

None: the cluster is there or its creation fails; nothing in it is meant to last.

## Concerns

| Concern                   | Answer                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: whoever uses the workstation's account may do everything with the cluster; KND-5 keeps others out.            |
| Untrusted input           | None: only the operator's commands and two values of theirs come in.                                                |
| Secrets and personal data | KND-11, KND-12, KND-14                                                                                              |
| Concurrent calls          | None: one operator on one machine runs the commands one after another.                                              |
| Repetition and retry      | KND-11, KND-13; `registry.sh` changes nothing when it is run again, and Kind refuses a second cluster of that name. |
| A dependency fails        | None: when Docker, Kind or `kubectl` fails, the command stops there, and the cluster is deleted and made anew.      |
| Atomicity                 | None: a cluster that was made only halfway is deleted; nothing in it is worth keeping.                              |
| Retention and erasure     | KND-8, KND-13                                                                                                       |
| Telemetry                 | KND-9                                                                                                               |
| Paid or external calls    | None: everything runs on the workstation; only public images are fetched.                                           |

## Not required

- More than one node, high availability, or data of the cluster that survives deleting it. Backups in this environment protect against database failure, not against deleting the cluster.
- Access from another machine.
- A guard script around Kind: Kind refuses to create a cluster that exists, and deletion names the cluster.
- Keeping the kubeconfig's current context when the cluster is created. Kind makes the new cluster current, as it documents; development needs no cluster, and every release command names its context instead of reading the current one ([KUB-12](../kubernetes/REQUIREMENTS.md#previewing-and-applying)).
- That nothing but this unit and its environment file names the cluster: the [release definition](../kubernetes/REQUIREMENTS.md#one-description-for-every-cluster) (KUB-1).

## Open questions

### Defects to fix

- **KND-12:** `secrets.sh` hands every value of the database and sign-in Secrets to `kubectl` as `--from-literal=…`, the operator's GitHub secret among them. Decides: the tech lead, how; `kubectl` can read them from its input instead.
- **KND-4:** the registry works, but the older way that loads images onto nodes is still in the repository ([known gaps](README.md#known-gaps)).
- **KND-10:** the memory was only seen with Web, the API and PostgreSQL running, at 2.9 GiB of the 6.
- **Defect:** instructions still describe the old cluster: `infra/README.md` names it as the one the release runs on and calls a test failing that was reported as passing, and older READMEs under `infra/platform/` tell how to use it. A reader can build an outdated cluster. Decides: the tech lead, how. Waits: KND-4 ([#333](https://github.com/DenisSkulovic/offscreen-rpg/issues/333)).
- **Defect:** older scripts under `infra/clusters/kind/release`, `infra/platform`, `infra/monitoring` and `infra/verification` end a pipe with `grep -q` under `pipefail`, so a name that is listed can be reported as missing now and then. Decides: the tech lead, how ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)).

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

None is open: whether the definition still runs is settled by its next run on a cluster, which waits by decision ([release definition](../kubernetes/README.md)).
