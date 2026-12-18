# 0010 | S3-compatible object storage holds large immutable bytes, with SeaweedFS locally

- **Status:** Accepted
- **Date:** 2026-12-11
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Temporal stores every activity input and result in workflow history ([0008](0008-temporal-durable-execution.md)). A writing step's input carries the message window of the turn, so payloads can be large, and history grows with each step. The [durable writer design (DUR-D01), section 9](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-10--first-playable/durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded), ratified on 2026-12-06, measured this with the pinned SDK: inline history grew quickly, and oversized activity inputs were refused and left the attempt stuck. Payloads also carry story content, so they are encrypted before they leave the Worker.

The design followed Temporal's documented claim-check pattern: a payload codec moves large encrypted payloads to object storage and leaves a content-hash reference in history. The SDK's own external storage was experimental at the pinned version and stored claims unencrypted, so it was not used.

Object storage was not new to the project. The 2026-09-17 architecture listed S3-compatible object storage for large media. A [2026-11-13 decision on shared document storage (ENG05)](https://github.com/DenisSkulovic/offscreen-rpg/blob/8d15c2f16a7ddbc626ce3cecba4a2032122409dc/docs/engine-architecture/decisions/eng05-shared-cas-contract.md) chose a private S3-compatible store over large PostgreSQL JSONB and over shared POSIX volumes. The [object storage renewal (OBJ-D01)](https://github.com/DenisSkulovic/offscreen-rpg/blob/0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc/work/designs/open/object-storage/E1.md), ratified on 2026-12-04, kept the AWS SDK S3 client and narrowed the package to write-once puts and bounded reads. The local provider is SeaweedFS; the [object storage runbook](https://github.com/DenisSkulovic/offscreen-rpg/blob/f39e4c9078223af30a938b5b6153cf6182907718/docs/runbooks/kubernetes/object-storage.md#why-this-store) records why it was chosen over Garage and MinIO.

## Decision drivers

- **Bounded execution history.** A step whose input exceeds its bound, or an attempt whose history reaches its cutoff, sends no further step ([writing execution](../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step)).
- **Erasure with a stated bound.** Encrypted, access-restricted claim copies held for the execution engine expire under their lifecycle bound ([erasure](../../packages/domain/story-play/REQUIREMENTS.md#erasure)).
- **Write-once bytes, owned keys.** The storage package does conditional immutable writes and exact bounded reads; callers own keys, authorization and reconciliation ([object storage requirements](../../packages/foundation/object-storage/REQUIREMENTS.md#required-behavior)).
- **Portability.** The same code runs against a local provider and a hosted one.
- **Cost and operability.** Keep the authoritative database and the workflow store free of bulk transient bytes.
- **Confidentiality.** Large payloads stay encrypted at rest, readable only by the service identities that need them.

## Considered options

1. **A private S3-compatible bucket, through the AWS SDK S3 client, with SeaweedFS locally.**
   - Bounded history: history holds only a short reference for each large payload.
   - Erasure: a bucket lifecycle rule expires claim blobs after a bounded time; nothing else needs a delete path.
   - Write-once: conditional `PutObject` under a content-hash key gives write-once behavior natively.
   - Portability: any S3-compatible provider, hosted or local, behind configuration.
   - Cost and operability: large transient bytes stay out of PostgreSQL and Temporal; one more service to run.
   - Confidentiality: payloads are encrypted before upload; bucket access is limited to the Worker and API identities.
2. **Keep every payload inline in Temporal history.**
   - Bounded history: fails. History grows with each step, and payloads above the SDK's ceiling are refused, leaving the attempt stuck.
   - Simplest otherwise: no extra service.
3. **Store large payloads in PostgreSQL.**
   - Write-once and confidentiality: achievable with a table and constraints.
   - Erasure: needs its own expiry job.
   - Cost and operability: adds bulk, short-lived bytes to the authoritative database's load and backups, which ENG05 ruled out for large documents.
   - Portability: no extra service.
4. **A shared filesystem volume.**
   - Portability: couples every Worker and API process to a mount, with network-filesystem locking and failure behavior; ENG05 ruled it out.
   - Write-once: possible with exclusive create, as the testing adapter does, but only on one host.

## Decision

We will keep large immutable bytes, today the encrypted Temporal payloads too large to keep in history, in a private S3-compatible bucket, written once under content-hash keys through the AWS SDK S3 client, with SeaweedFS as the local provider.

Workflow history keeps only a digest-and-size reference to each object. The storage package knows nothing of Temporal; the shared Temporal payload converter is its consumer.

## Consequences

- Workflow history stays small, so long attempts do not hit the SDK's payload ceiling.
- Changing provider is a configuration change, provided the provider supports conditional writes.
- The story routes need a running object store; when it is unavailable, workflow tasks retry until it recovers, and no activity runs meanwhile.
- Each environment provisions its bucket and scoped credentials, and the release environment its expiry rule; the application creates none of them. Development has no expiry rule.
- Erasure of story content is not instant for claim blobs: they stay encrypted and access-restricted until the lifecycle rule removes them.
- S3-compatible providers differ in edge behavior, such as conditional write races, so each provider is checked before it is relied on.

## Revisit when

- Temporal's SDK offers stable external payload storage that keeps claims encrypted, so the codec-level claim check could be replaced.
- Measured writing attempts produce no payload large enough to leave history.
- A release environment is chosen whose platform offers no S3-compatible store.

## Realized in

- [Information view](../architecture/information.md)
- [Building blocks](../architecture/building-blocks.md)
- [Durable execution](../architecture/concepts/durable-execution.md)
- [Deployment](../architecture/deployment.md)
- [Object storage requirements](../../packages/foundation/object-storage/REQUIREMENTS.md)
- [Object storage platform](../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)
- [Erasure](../../packages/domain/story-play/REQUIREMENTS.md#erasure)
