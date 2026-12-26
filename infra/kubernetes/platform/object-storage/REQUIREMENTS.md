# infra/kubernetes/platform/object-storage requirements

- **ID prefix:** `OS`
- **Kind:** infrastructure unit
- **Owns:** the S3-compatible store of a released environment, its buckets, who may use which, and the rules by which objects expire.
- **Does not own:** how objects are named, written and read ([Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md)), what is in them ([Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md), [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md#image-jobs)), the backups and their retention ([PostgreSQL platform](../postgres/REQUIREMENTS.md)), or that its volume outlives a release ([release definition](../../REQUIREMENTS.md): KUB-20, KUB-21).

## Purpose

This unit keeps large bytes for the programs of a released environment: texts that do not fit into a history of Temporal, images, and the backups of the database ([0010](../../../../docs/decisions/0010-s3-object-storage.md)).
Where a provider's storage, for example S3, is attached instead (KUB-4), this unit is not used.
Nothing of it is built, so every statement is a target.
Consumers: the API, the Worker and the [PostgreSQL platform](../postgres/REQUIREMENTS.md).

## Promises

- **OS-P1** **What was stored stays until its owner lets it go.** No installation and no upgrade empties the store, a program that asks for a free name never overwrites, and a picture in a story does not expire. This is not built yet.
  For: [routine operations delete no data](../../../../docs/system/durability-and-recovery.md#required-behavior), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-P1), [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md#image-jobs) (MEX-157).
- **OS-P2** **What was erased is really gone.** A deleted object leaves no older copy behind. The texts kept for Temporal expire by themselves, so that nothing of an erased story is left among them after a week, and a check shows that this rule is in force; the backups of the database that lie here follow later (PG-20). This is not built yet.
  For: [erasure](../../../../docs/system/privacy-and-data-lifecycle.md#erasure), [the bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), [Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-P3).
- **OS-P3** **Each program reaches only its own part of the store.** Nobody outside the cluster reaches any of it, and no program holds the key to all. This is not built yet.
  For: [secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials), [private media has no public address](../../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **OS-P4** **The programs need not know which store it is.** One in the cluster and one at a provider are described to them in the same way. This is not built yet.
  For: [0010](../../../../docs/decisions/0010-s3-object-storage.md#decision-drivers), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-P7), [the release definition](../../REQUIREMENTS.md) (KUB-4).

## Interface

None of it is built.

### Offers

| Name                                                                | Kind    | Statements               |
| ------------------------------------------------------------------- | ------- | ------------------------ |
| The S3 endpoint                                                     | Service | OS-1, OS-5, OS-11, OS-12 |
| A bucket for each consumer                                          | bucket  | OS-2, OS-8, OS-9         |
| A Secret for each consumer, such as `object-storage-worker`         | Secret  | OS-3, OS-4               |
| `helmfile --environment <name> --selector name=object-storage test` | command | OS-6, OS-10              |

### Errors

None: the store answers with the errors of S3, which [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md#errors) turns into its own.

### Configuration

| Setting                                | Required              | Checked by                                                                         | Statements |
| -------------------------------------- | --------------------- | ---------------------------------------------------------------------------------- | ---------- |
| `services.objectStorage.mode`          | No                    | [Rendering](../../REQUIREMENTS.md) (KUB-5)                                         | OS-1       |
| The bucket of each consumer            | Yes                   | The store                                                                          | OS-2       |
| When the objects under a prefix expire | For Temporal's prefix | The [Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-67 to WRK-69) and OS-10 | OS-8       |

## Required behavior

### Storing

- **OS-1** One S3-compatible server runs at a pinned version, with storage that outlives a restart. (not built) (for OS-P1)
- **OS-2** Each consumer has a bucket of its own, named in the values; apply creates one that is absent, and never empties or deletes one. (not built) (for OS-P1, OS-P3)
- **OS-11** When a program asks to store only under a free name, the store refuses a taken one; a store attached from outside does the same. (not built)
  Without it, [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) would overwrite one object with another. (for OS-P1)
- **OS-12** The store keeps no earlier version of an object that was deleted, also one attached from outside. (not built)
  Without it, an erased picture would stay. (for OS-P2)
- **OS-6** The `helm test` of the release writes, reads and deletes one object with the credential of a consumer, and is refused the bucket of another. (not built) (for OS-P3)

### Expiry

- **OS-8** Apply gives each bucket exactly the expiry rules in the values, also when they change; one ends what [Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md) stores. (not built)
  Its period leaves nothing of an erased story [after 7 days](../../../../docs/system/privacy-and-data-lifecycle.md#bounds) and outlasts every history that needs the objects; the Worker checks both (WRK-68, WRK-69). (for OS-P2)
- **OS-10** The `helm test` of the release reads the rules of that bucket from the store, and fails unless its Temporal prefix expires after the declared period. (not built)
  Without it, a rule that was never applied would show only when erased text is still there. (for OS-P2)
- **OS-9** No expiry rule covers the images, under `image-jobs/` or under that name behind the prefix that a consumer sets for all its objects: they stay until [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md#image-jobs) deletes them (MEX-157, MEX-160). (not built) (for OS-P1)

### Who gets in, and to what

- **OS-3** The credential of a consumer, from a Secret, can only read, write, delete and list objects in its own bucket. (not built)
  Without the right to list, a missing object would look like a refusal. (for OS-P3)
- **OS-5** The store takes connections only from the API, the Worker, the [PostgreSQL platform](../postgres/REQUIREMENTS.md) for its backups, its release test and the Collector of OBR-2, and its administrative interfaces none from outside the cluster. (not built) (for OS-P3)
- **OS-4** Each consumer is told of its bucket by a Secret with the keys `bucket`, `region`, `endpoint`, `forcePathStyle`, `accessKeyId` and `secretAccessKey`; a store attached from outside has the same keys. (not built) (for OS-P4)

## Services

None: the unit is the values of an upstream chart, and holds no server-side logic.

## Files

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                        | Kept until                         | Erased by                                                                  | Statements     |
| --------------------------- | ---------------------------------- | -------------------------------------------------------------------------- | -------------- |
| The texts kept for Temporal | The period of their rule           | The store                                                                  | OS-8           |
| The images                  | Their story or their job is erased | [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md) | OS-9           |
| The backups of the database | Their retention                    | The [PostgreSQL platform](../postgres/REQUIREMENTS.md)                     | OS-2           |
| The volume with all buckets | The environment is torn down       | The teardown, which is not built                                           | KUB-20, KUB-21 |

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

None: the period of OS-8 is not chosen yet; the most that it may be follows from [the system's limit](../../../../docs/system/privacy-and-data-lifecycle.md#bounds) of 7 days.

## Best effort

None: an object that the store has confirmed is kept.

## Concerns

| Concern                   | Answer                                                                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | OS-3, OS-5, OS-6                                                                                                                                      |
| Untrusted input           | None: only our own programs reach it (OS-5), and the bytes mean nothing here.                                                                         |
| Secrets and personal data | OS-3, OS-4; the texts for Temporal arrive encrypted, and images and backups [as they are](../postgres/REQUIREMENTS.md#for-the-tech-lead-to-find-out). |
| Concurrent calls          | OS-11                                                                                                                                                 |
| Repetition and retry      | OS-2, OS-8, OS-11                                                                                                                                     |
| A dependency fails        | None: the store depends on no other service.                                                                                                          |
| Atomicity                 | None: each object is stored by itself, whole or not at all, as S3 defines it.                                                                         |
| Retention and erasure     | OS-8 to OS-10, OS-12                                                                                                                                  |
| Telemetry                 | None: the calls are measured by [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md), where they are made.                |
| Paid or external calls    | None: the store calls nobody.                                                                                                                         |

## Not required

- High availability, or a bucket that the public can read.

## Open questions

### Defects to fix

- Nothing is built: a release stores objects only in a store attached from outside. The Kind environment has none, so its database has [no place for backups](../../README.md#known-gaps) and its Worker does not run.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** what is left when the store itself is lost? Pictures have no second copy anywhere, and the backups of the database are lost with it, and with the cluster, when the store runs beside the database. Recommended: a hosted environment attaches a provider's store, which keeps several copies, and puts the backups where the cluster's own credentials cannot delete them; a store in the cluster is for the rehearsal. Decides: the tech lead, before people from outside use an environment. Waits: OS-P1, PG-P1.
- **Needs clarification:** what else does a store have to do that is attached from outside? [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md#for-the-tech-lead-to-find-out) names three things beside OS-11 and OS-12: to leave nothing of an upload that broke off, to let a program list its part (OS-3), and to be reached over `https:`. Recommended: the page on attaching one, which does not exist yet, asks for them, and OS-6 is run against it too. Decides: the tech lead. Waits: the first attached store.
