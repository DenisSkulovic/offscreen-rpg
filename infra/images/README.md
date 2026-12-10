# Images

Builds the immutable API and Web images for the release environment (`Dockerfile.api`, `Dockerfile.web`), prepares their production workspace closure and loads them onto the release cluster's nodes.

## Requirements

### Purpose

Produce the API and Web images that [infra/workloads](../workloads/README.md#requirements) deploys, and place exactly those images on the cluster.

### Required behavior

- **Reproducible from pins.** Images are built from the pinned toolchain and the lockfile, with an explicit build and runtime dependency closure limited to the declared build inputs ([reproducible builds](../../docs/system/engineering-environment.md#engineering-system)).
- **Verified identity on every node.** Before use, the image's content identity is verified on every required cluster node, as [rollout](../../docs/system/compatibility-and-delivery.md#rollout) requires of every deployed artifact.

### Not required

- A Worker image: none exists until a real Worker workload is selected.
