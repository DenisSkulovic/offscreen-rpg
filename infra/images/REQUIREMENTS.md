# Images requirements

Component requirements of `infra/images/`, ID prefix `IMG`. **Owns:** the release images of Web, API and Worker and how they are published. **Does not own:** reproducible builds and declared dependencies in general ([engineering system](../../docs/system/engineering-environment.md#engineering-system)); how images are referenced and run ([release definition](../kubernetes/REQUIREMENTS.md), KUB-9; [application workloads](../kubernetes/charts/storyhand/REQUIREMENTS.md)). The source map is in the [README](README.md).

## Purpose

Produce the immutable images that the release definition deploys, identical for every environment, and publish them to a registry by digest ([rollout](../../docs/system/compatibility-and-delivery.md#rollout)).

## Required behavior

**Building.**

- **IMG-1** Each image builds from the repository root, from a base image pinned by digest, with the pinned package manager and the lockfile, installing only the pruned workspace of its application.
- **IMG-2** The build identity is the only build argument; no secret, credential, environment file or deployment origin enters an image or its build context.
- **IMG-3** Each runtime image runs as a nonroot numeric user and starts its application directly with Node.
- **IMG-4** Each runtime image holds production build output and production dependencies only: no first-party source maps, compiler state, tests, development entry points or assets of the API's description page, which only local entry points serve ([API-82](../../apps/api/REQUIREMENTS.md)).
- **IMG-5** The API image carries the migration command that the migration Job runs (WL-7) and the `reconcile` command that the billing repair runs (WL-22).
- **IMG-6** The Web image has no API origin built in, so one image serves every environment.
- **IMG-7** The Worker image is built like the others. (not built)
- **IMG-8** Every image carries the source revision it was built from as its `org.opencontainers.image.revision` label.

**Publishing.**

- **IMG-9** One command builds the images of a revision, pushes them to the registry the caller names and reports each image's digest for the environment's values (KUB-9). If a build or push fails, it reports which image failed and reports no digest for it. (not built) (demonstration)

## Not required

- Multi-architecture images, image signing or a software bill of materials.
- Distributing images onto cluster nodes: nodes pull from a registry (KND-4).
