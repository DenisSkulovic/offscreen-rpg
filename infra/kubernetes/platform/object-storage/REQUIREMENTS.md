# Object storage platform requirements

Component requirements of `infra/kubernetes/platform/object-storage/`, ID prefix `OS`. **Owns:** the in-cluster S3-compatible store of the release definition, its buckets and its scoped credentials. **Does not own:** what every release meets ([release definition](../../REQUIREMENTS.md)); the client and how objects are named ([`@offscreen/object-storage`](../../../../packages/foundation/object-storage/README.md)); what Web may hold (WL-11). The source map is in the [README](README.md).

## Purpose

Provide S3-compatible object storage to the API, the Worker and PostgreSQL backups on any cluster. An environment that uses a provider's object storage (for example S3) attaches it as an external service (KUB-4) and does not enable this unit.

## Required behavior

- **OS-1** One S3-compatible server at a pinned version, with persistent storage. (not built)
- **OS-2** Each consumer has its own bucket, named in values; apply creates a bucket when it is absent and never empties or deletes one. (not built)
- **OS-3** Each consumer's credential, from a Secret, may only read, write, delete and list objects in its own bucket.
- **OS-4** Each consumer receives its binding through a Secret with the keys `bucket`, `region`, `endpoint`, `forcePathStyle`, `accessKeyId` and `secretAccessKey`; an external store is attached with a Secret of the same keys (KUB-4). (not built)
- **OS-5** The S3 endpoint accepts connections only from inside the cluster, and only from its consumers; administrative interfaces are not reachable from outside the cluster. (not built)
- **OS-6** The release's `helm test` writes, reads and deletes one object with a consumer credential, and is refused access to another consumer's bucket. (not built)
- **OS-8** Expiry rules for a bucket prefix are declared in values and applied to the bucket, and apply converges a bucket's rules to those values. The Temporal payload prefix expires after a period longer than its namespace's history retention plus the longest open execution, as [Temporal payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md) relies on, and short enough for the [bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds). (not built)
- **OS-9** No expiry rule covers `image-jobs/`, behind the consumer's `OBJECT_STORAGE_PREFIX` when it has one: the images of image jobs, such as story illustrations, stay until [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md#image-jobs) deletes them (MEX-157, MEX-160). (not built)
- **OS-10** The release's `helm test` reads the rules of the Temporal payload bucket from the store and fails unless the payload prefix expires after the declared period. (not built)
  Without it, a rule that was never applied would show only when erased text is still there.

## Owned data

- **OS-7** Buckets and their objects are kept when the release is removed (KUB-20); only the release definition's teardown deletes them. (not built)

## Not required

- High availability, public buckets or object versioning.
