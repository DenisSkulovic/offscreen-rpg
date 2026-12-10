# Object storage platform

S3-compatible object storage for Kubernetes, part of the infrastructure toolkit: the provider chart and installer, scoped workload authorization and the resolved binding that consumers read. Operation is [below](#operating). The storage client contract belongs to [`@offscreen/object-storage`](../../../packages/foundation/object-storage/README.md); daily development uses the Compose object store of [infra/development](../../development/README.md#requirements).

## Requirements

### Purpose

Provide a minimal local S3-compatible store on a Kubernetes cluster and a single validated binding through which every consuming workload reaches its own bucket. It is not a production storage platform.

### Required behavior

- **Fresh-only install.** Install requires authoritative absence of the namespace, reserved resources and release history. A repeat observes the exact installed manifest, values, history and live identity and writes nothing. There is no adoption, upgrade, forced install, rollback, uninstall or implicit deletion, and partial, foreign or unknown state refuses ([infrastructure lifecycle](../../../docs/system/observability-and-operability.md#infrastructure-lifecycle)). One installer and one observer exist.
- **Mutation custody.** Each context has one private mutation owner. A durable pending record precedes the first write and is cleared only by a verified complete operation; it is never cleared, retried or recovered automatically. Every mutation is validated against the captured target identity, down to the provider's Pod, claim and volume, before and after it. Disposable cleanup deletes only with an exact identity precondition, never by name; a conflict or unknown result retains the record. A pending record refuses whichever operation wrote it.
- **Scoped authorization.** For each consuming workload, the bucket, identity, policy and credential are created only when all of them are absent, and a complete exact set is reused read-only; a partial, foreign or unreadable set refuses. The policy grants only object read, write and delete on that bucket and listing of that bucket; duplicate, additional or conditional grants, extra keys and orphan policies refuse. Only the scoped credential reaches a consuming namespace ([security boundaries](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **One resolved binding.** Every workload and fixture consumes the same validated binding: bucket, region, optional endpoint and prefix, addressing style, and the credential source (a named secret or the default credential chain). An invalid addressing flag or a half-supplied key pair refuses. Deployment values carry no secret values.
- **Runtime never provisions.** Runtime consumers only check that their bucket exists; a missing or denied bucket is unavailable, and there is no bucket creation or local fallback. A test-only bootstrap refuses an existing bucket and never overwrites. The Web application receives no storage credentials.
- **Occupied store refused.** Ordinary ensure against an occupied store left by an earlier installation refuses mutation and never silently provisions tenants or projects credentials onto it.

### Invariants

- Key material never appears in arguments, logs or receipts.

### Not required

- High availability, hooks, an operator, public exposure, generic provider management, a hosted identity or deployment.
- Identity-policy export or recovery, broad grants, or certification of access lists on existing objects.
- Atomic fencing of the package manager against uncooperative writers.

> **Needs clarification:** whether an occupied store left by an earlier installation should ever be admitted, or whether refusing it is the permanent contract. Owner decision.

## Operating

The installer targets `offscreen-release`. Create it first ([clusters](../../clusters/README.md#create-check-and-delete-offscreen-release)). Then, from the repository root:

```sh
infra/platform/object-storage/install.sh
```

The installer takes no arguments. It installs one SeaweedFS process in namespace `lab-objects`, behind the `ClusterIP` Service `object-store` on port 8333. Its data is on a `local-path` volume, and its access keys are in the Secret `object-store-s3`. It refuses when memory is short or when a foreign Docker volume would be lost, and it checks loopback-only exposure afterwards. A Ready Pod does not show that an object can be stored. Deleting the cluster deletes the stored objects, because the volume is on the node disk.

If the store Pod stays unready, read its events and stop. Never publish the store on a host port.
