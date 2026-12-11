# Object storage platform

Requirements: the target set is the [object storage platform](../../kubernetes/platform/object-storage/REQUIREMENTS.md); conformance replaces this source.

S3-compatible object storage for Kubernetes, part of the infrastructure toolkit: the provider chart and installer, scoped workload authorization and the resolved binding that consumers read. Operation is [below](#operating). The storage client contract belongs to [`@offscreen/object-storage`](../../../packages/foundation/object-storage/README.md); daily development uses the Compose object store of [infra/development](../../development/README.md#requirements).

## Operating

The installer targets `offscreen-release`. Create it first ([clusters](../../clusters/README.md#create-check-and-delete-offscreen-release)). Then, from the repository root:

```sh
infra/platform/object-storage/install.sh
```

The installer takes no arguments. It installs one SeaweedFS process in namespace `lab-objects`, behind the `ClusterIP` Service `object-store` on port 8333. Its data is on a `local-path` volume, and its access keys are in the Secret `object-store-s3`. It refuses when memory is short or when a foreign Docker volume would be lost, and it checks loopback-only exposure afterwards. A Ready Pod does not show that an object can be stored. Deleting the cluster deletes the stored objects, because the volume is on the node disk.

If the store Pod stays unready, read its events and stop. Never publish the store on a host port.
