# 0014 | Release runs on Kubernetes, with CloudNativePG, the Gateway API and a plain Helm chart, on any conforming cluster

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand runs as three applications with PostgreSQL behind them, and the owner wants the release path rehearsed the way a company would run it: immutable images, an edge, a managed database, explicit migrations and repeatable upgrades from one version to the next. Running Kubernetes is also a deliberate learning goal for the owner. No hosted environment exists, and spending on one is not authorized.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md) started with containers and a straightforward deployment, and its [delivery notes](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/delivery-and-validation.md) placed Kubernetes later as a deliberate exercise, warning against operators and Helm abstractions added only for appearance. The owner then selected a [local Kubernetes cluster](https://github.com/DenisSkulovic/offscreen-rpg/blob/4962e373a3ff6dcb1b09d42050c113ff0950a37f/docs/technical/platform/topology.md#distributed-learning-target): a disposable Kind cluster, PostgreSQL under an operator and a Gateway API edge served by Traefik.

That cluster grew into a large custom estate: daily development inside Kubernetes, custom installers, reconcilers, release receipts and image loaders. A later review measured it at tens of thousands of lines outside the product. [INFRA-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/application-deployment/E1.md), together with DEV-D01, moved daily development to Docker Compose and host processes. It kept one dedicated one-node Kind cluster for deployment testing only, built from the upstream CloudNativePG operator, the upstream Traefik Gateway controller and one ordinary Helm chart, with no custom installer or reconciler. Its [release sequence](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/application-deployment/RELEASE.md) chose ordinary Helm upgrades over the earlier create-only custody, so that one release can follow another on the same database.

The repository records the reasons for dropping the custom estate and for keeping Kubernetes off the daily path. It does not record a comparison of Kind with k3d or minikube, of Helm with Kustomize, of the Gateway API with Ingress, or of CloudNativePG with a plain PostgreSQL chart. Those comparisons below are the realistic mainstream alternatives, judged after the fact.

## Decision drivers

- **A repeatable, ordered release path.** Immutable images, migrations applied with their own database role before the application rolls out, a separate runtime role, and compatible upgrades on the same database ([schema changes](../system/compatibility-and-delivery.md#schema-changes), [rollout](../system/compatibility-and-delivery.md#rollout), [environment parity](../system/compatibility-and-delivery.md#environment-parity)).
- **Daily development stays light.** No Kubernetes on the daily path ([local environments](../system/engineering-environment.md#local-environments)).
- **Industry convention and learning value.** The owner's stated purpose is to practice Kubernetes as companies run it.
- **Maintainability.** Upstream tools and native commands instead of custom infrastructure code.
- **Cost.** Local, no paid hosting.
- **Workstation resource footprint.** The cluster fits beside development work on one machine.

## Considered options

**Kubernetes with CloudNativePG, the Gateway API with Traefik and one plain Helm chart for the release environment, portable to any conforming cluster, hosted or local, with Kind as the local cluster; development stays on Compose.** Kind is the Kubernetes project's own tool for local clusters and loads locally built images directly. CloudNativePG gives PostgreSQL with declared roles and credentials under an operator, the way a company would run it. The Gateway API is the successor to Ingress, and Traefik implements it. A plain Helm chart gives release history, upgrade and rollback with no custom release code. Daily development is unaffected. It meets every driver; its cost is three upstream components to pin and upgrade and a single-node cluster that proves nothing about high availability.

**Keep the existing custom estate, including Kubernetes for daily development.** Covers more operations, and the work was already done. It carries a large body of custom installers, receipts and reconcilers to maintain, and it loads the workstation on every development session. Fails maintainability and the light-development driver.

**Compose only, no Kubernetes.** The simplest option, and enough for development. It gives no rehearsal of images, edge, operator-managed database or rolling upgrades, and it drops the owner's learning purpose. Fails the release-path and convention drivers.

**A managed cloud cluster or a platform-as-a-service host.** Closest to production. It costs money that is not authorized, and it is not disposable on one machine. Fails the cost driver.

**Kubernetes with different parts: k3d or minikube instead of Kind; Kustomize or raw manifests instead of Helm; Ingress instead of the Gateway API; a plain PostgreSQL chart instead of an operator.** k3d and minikube would serve about as well as Kind. Kustomize and raw manifests have no release history, so upgrade and rollback would need custom code. Ingress is the older API that the Gateway API replaces. A plain PostgreSQL chart leaves roles, credentials and recovery to custom scripts, which an operator provides. Each does the same or worse on maintainability and convention.

## Decision

We will rehearse deployment on a disposable one-node Kind cluster that runs PostgreSQL through the CloudNativePG operator, routes traffic through the Gateway API with Traefik, and installs Web and API from one plain Helm chart, while daily development stays on Docker Compose and host processes.

## Consequences

- The release path uses only upstream tools and native commands, so it can be followed from their documentation.
- Releases follow each other with ordinary Helm upgrades on the same database, and a rollback, when the schema allows it, uses Helm's own history.
- Migrations sit outside the Helm release and run first as an explicit job, so Helm alone does not express the full release order.
- The cluster rehearses only what the chart holds. Each further component, such as the Worker, Temporal or Redis, needs its own template or upstream chart.
- A one-node local cluster says nothing about high availability, hosted networking, TLS or capacity.
- The previous release estate stays in place as recovery until a release environment design decides its disposition.
- The CloudNativePG operator, Traefik and the Kind node image each need pinning and upgrading against the Kubernetes version.

## Revisit when

- The owner selects a release environment design that needs a different packaging or edge.
- A hosted deployment is selected and funded.
- A required property, such as failover or rolling upgrade under load, cannot be shown on a single Kind node.
- The workstation can no longer run the cluster beside development work within its memory.

## Realized in

- [Deployment](../architecture/deployment.md)
- [INFRA-D01 deployment target](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/deployment-and-compatibility.md#ratified-infra-d01-deployment-target-2026-12-03)
- [Compatibility and delivery: rollout](../system/compatibility-and-delivery.md#rollout)
- [Compatibility and delivery: schema changes](../system/compatibility-and-delivery.md#schema-changes)
- [DEV-D01 development target](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/developer-environments.md#ratified-dev-d01-e1-development-target-2026-12-03)
