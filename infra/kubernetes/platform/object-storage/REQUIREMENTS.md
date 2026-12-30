# infra/kubernetes/platform/object-storage requirements

- **ID prefix:** `OS`
- **Kind:** infrastructure unit
- **Owns:** what the S3-compatible store that is attached to a released environment has to do: its buckets, who may use which, the rules by which objects expire, and how a program is told of it.
- **Does not own:** how objects are named, written and read ([Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md)), what is in them ([Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md), [Image Jobs](../../../../packages/ai/image-jobs/REQUIREMENTS.md#required-behavior)), the backups and their retention ([PostgreSQL platform](../postgres/REQUIREMENTS.md)), or the store itself and how it is run: a provider's, and on the local cluster the one beside it ([Kind](../../../kind/REQUIREMENTS.md)).

## Purpose

The programs of a released environment keep large bytes in an S3-compatible store: texts that do not fit into a history of Temporal, images, and the backups of the database ([0010](../../../../docs/decisions/0010-s3-object-storage.md)).
No store runs in the cluster: it is attached from outside (KUB-33), as a hosted environment does with S3.
Consumers: the API, the Worker and the [PostgreSQL platform](../postgres/REQUIREMENTS.md).

## Promises

- **OS-P1** **What was stored stays until its owner lets it go.** No installation and no upgrade empties the store, a program that asks for a free name never overwrites, and a stored image does not expire.
  For: [routine operations delete no data](../../../../docs/system/durability-and-recovery.md#required-behavior), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-P1), [Image Jobs](../../../../packages/ai/image-jobs/REQUIREMENTS.md#required-behavior) (IMJ-42).
- **OS-P2** **What was erased is really gone.** A deleted object leaves no older copy behind. The texts kept for Temporal expire by themselves, so that nothing erased is left among them after a week, and a check shows that this rule is in force; the backups of the database that lie here follow later (PG-20).
  For: [erasure](../../../../docs/system/privacy-and-data-lifecycle.md#erasure), [the bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), [Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-P3).
- **OS-P3** **Each program reaches only its own part of the store.** Nobody reaches any of it without a credential, and no program holds the key to all.
  For: [secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials), [private media has no public address](../../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **OS-P4** **The programs need not know which store it is.** A provider's store and the one beside the local cluster are described to them in the same way.
  For: [0010](../../../../docs/decisions/0010-s3-object-storage.md#decision-drivers), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-P7), [the release definition](../../REQUIREMENTS.md) (KUB-4).

## Interface

### Offers

| Name                                                        | Kind    | Statements       |
| ----------------------------------------------------------- | ------- | ---------------- |
| The S3 endpoint of the attached store                       | Service | OS-11 to OS-14   |
| A bucket for each consumer                                  | bucket  | OS-2, OS-8, OS-9 |
| A Secret for each consumer, such as `object-storage-worker` | Secret  | OS-3, OS-4       |
| `infra/kind/objects.sh check`, for the store of Kind        | command | OS-6, OS-10      |

### Errors

None: the store answers with the errors of S3, which [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md#errors) turns into its own.

### Configuration

| Setting                                         | Required      | Checked by                                                                         | Statements |
| ----------------------------------------------- | ------------- | ---------------------------------------------------------------------------------- | ---------- |
| `services.objectStorage.mode`                   | No            | [Rendering](../../REQUIREMENTS.md) (KUB-33)                                        | OS-4       |
| The bucket of each consumer                     | Yes           | The store                                                                          | OS-2       |
| `services.objectStorage.external.payloadExpiry` | With a Worker | The [Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-67 to WRK-69) and OS-10 | OS-8       |

## Required behavior

### Storing

- **OS-2** Each consumer has a bucket of its own, the API and the Worker one between them, since each reads what the other stored.
  A bucket is there before its program starts; no installation or upgrade of the release empties or deletes one. (inspection) (for OS-P1, OS-P3)
- **OS-11** When a program asks to store only under a free name, the store refuses a taken one.
  Without it, [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) would overwrite one object with another. (for OS-P1)
- **OS-12** The store keeps no earlier version of an object that was deleted.
  Without it, an erased picture would stay. (for OS-P2)
- **OS-13** The store keeps nothing of an upload that broke off. (inspection)
  Without it, parts of an erased text would stay where no name leads to them. (for OS-P2)
- **OS-14** A store that is reached over a network that others share is reached over `https:`. (inspection)
  Without it, images would cross that network as they are. (for OS-P3)
- **OS-6** One command checks an attached store with the credential of a consumer: it stores, reads, lists and deletes one object, is refused a taken name (OS-11) and is refused the bucket of another. (not built: for a provider's store) (for OS-P3)

### Expiry

- **OS-8** The store ends what [Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md) stores, after the period that the environment declares (`services.objectStorage.external.payloadExpiry`).
  The period leaves nothing of what was erased [after 7 days](../../../../docs/system/privacy-and-data-lifecycle.md#bounds) and outlasts every history that needs the objects; the Worker checks both (WRK-68, WRK-69). (for OS-P2)
- **OS-10** The check of OS-6 reads the rules of the bucket from the store, and fails unless its Temporal prefix expires after the declared period. (not built: for a provider's store)
  Without it, a rule that was never applied would show only when erased text is still there. (for OS-P2)
- **OS-9** No expiry rule covers the images, under `image-jobs/` or under that name behind the prefix that a consumer sets for all its objects: they stay until [Image Jobs](../../../../packages/ai/image-jobs/REQUIREMENTS.md#required-behavior) deletes them (IMJ-42, IMJ-61). (for OS-P1)

### Who gets in, and to what

- **OS-3** The credential of a consumer, from a Secret of its own, can only read, write, delete and list objects in that bucket; the API's cannot delete.
  Without the right to list, a missing object would look like a refusal. (for OS-P3)
- **OS-4** Each consumer is told of its bucket by a Secret with the keys `bucket`, `region`, `endpoint`, `forcePathStyle`, `accessKeyId` and `secretAccessKey`, whichever store it is. (for OS-P4)

## Services

None: the unit is a contract for a store outside the release, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                        | Kept until                    | Erased by                                                        | Statements |
| --------------------------- | ----------------------------- | ---------------------------------------------------------------- | ---------- |
| The texts kept for Temporal | The period of their rule      | The store                                                        | OS-8       |
| The images                  | What they belong to is erased | [Image Jobs](../../../../packages/ai/image-jobs/REQUIREMENTS.md) | OS-9       |
| The backups of the database | Their retention               | The [PostgreSQL platform](../postgres/REQUIREMENTS.md)           | OS-2       |

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

None: the period of OS-8 is the environment's; the most that it may be follows from [the system's limit](../../../../docs/system/privacy-and-data-lifecycle.md#bounds) of 7 days.

## Best effort

None: an object that the store has confirmed is kept.

## Concerns

| Concern                   | Answer                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authorization             | OS-3, OS-6                                                                                                                                                   |
| Untrusted input           | None: only a holder of a credential is answered, and the bytes mean nothing here.                                                                            |
| Secrets and personal data | OS-3, OS-4, OS-14; the texts for Temporal arrive encrypted, and images and backups [as they are](../postgres/REQUIREMENTS.md#for-the-tech-lead-to-find-out). |
| Concurrent calls          | OS-11                                                                                                                                                        |
| Repetition and retry      | OS-11                                                                                                                                                        |
| A dependency fails        | None: the store depends on no other part of the release.                                                                                                     |
| Atomicity                 | OS-13: each object is stored by itself, whole or not at all, as S3 defines it.                                                                               |
| Retention and erasure     | OS-8 to OS-10, OS-12, OS-13                                                                                                                                  |
| Telemetry                 | None: the calls are measured by [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md), where they are made.                       |
| Paid or external calls    | None: the release calls the store through its programs only; what a provider charges for it is its operator's choice.                                        |

## Not required

- A store in the cluster, a bucket that the public can read, or creating buckets and credentials at a provider: the operator of a hosted environment does that.

## Open questions

### Defects to fix

- **OS-6, OS-10:** only the store beside the Kind cluster has a check. Target: the same check runs against a store that an operator attaches. Decides: the tech lead, how. Waits: the first hosted environment.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** where do the backups of the database lie, so that the cluster's own credentials cannot delete them? A provider's store keeps several copies of what it holds and does not go with the cluster, but a backup that the cluster can delete is lost with a cluster that is broken into. Recommended: a bucket of their own, without the right to delete. Decides: the tech lead, before people from outside use an environment. Waits: PG-P1.
