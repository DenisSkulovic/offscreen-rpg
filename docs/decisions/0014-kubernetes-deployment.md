# 0014 | Release is one Kubernetes definition for any conforming cluster: upstream Helm charts under one Helmfile, rehearsed on Kind

- **Status:** Accepted
- **Date:** 2026-12-11
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand runs as three applications with PostgreSQL behind them, and the owner wants the release path rehearsed the way a company would run it: immutable images, an edge, a managed database, explicit migrations and repeatable upgrades from one version to the next. Running Kubernetes is also a deliberate learning goal for the owner. No hosted environment exists, and spending on one is not authorized.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md) started with containers and a straightforward deployment, and its [delivery notes](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/delivery-and-validation.md) placed Kubernetes later as a deliberate exercise, warning against operators and Helm abstractions added only for appearance. The owner then selected a [local Kubernetes cluster](https://github.com/DenisSkulovic/offscreen-rpg/blob/4962e373a3ff6dcb1b09d42050c113ff0950a37f/docs/technical/platform/topology.md#distributed-learning-target): a disposable Kind cluster, PostgreSQL under an operator and a Gateway API edge served by Traefik.

That cluster grew into a large custom estate: daily development inside Kubernetes, custom installers, reconcilers, release receipts and image loaders. A later review measured it at tens of thousands of lines outside the product. [INFRA-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/application-deployment/E1.md), together with DEV-D01, moved daily development to Docker Compose and host processes. It kept one dedicated one-node Kind cluster for deployment testing only, built from the upstream CloudNativePG operator, the upstream Traefik Gateway controller and one ordinary Helm chart, with no custom installer or reconciler. Its [release sequence](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/application-deployment/RELEASE.md) chose ordinary Helm upgrades over the earlier create-only custody, so that one release can follow another on the same database.

The [infrastructure requirements](https://github.com/DenisSkulovic/offscreen-rpg/blob/a9fc85ddb0f45524fe4680fa562686d1c6614b49/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md) then asked what the release must be, not only how the local rehearsal runs. On 2026-12-11 the owner chose a definition that any conforming cluster can run, hosted or local, with every backing service either in the cluster or attached as an external managed service per environment, and Helm charts orchestrated by one Helmfile with one values file per environment. The comparisons below of Kind with k3d or minikube, of the Gateway API with Ingress and of CloudNativePG with a plain PostgreSQL chart are judged after the fact; the comparison of Helmfile with an umbrella chart, Kustomize and Argo CD or Flux was made in that decision.

## Decision drivers

- **A repeatable, ordered release path.** Immutable images, migrations applied with their own database role before the application rolls out, a separate runtime role, and compatible upgrades on the same database ([schema changes](../system/compatibility-and-delivery.md#schema-changes), [rollout](../system/compatibility-and-delivery.md#rollout), [environment parity](../system/compatibility-and-delivery.md#environment-parity)).
- **Daily development stays light.** No Kubernetes on the daily path ([local environments](../system/engineering-environment.md#local-environments)).
- **Industry convention and learning value.** The owner's stated purpose is to practice Kubernetes as companies run it.
- **Maintainability.** Upstream tools and native commands instead of custom infrastructure code.
- **Portability.** The same definition deploys to a local cluster or a hosted one such as EKS, with managed services attached, changing only per-environment values ([environment parity](../system/compatibility-and-delivery.md#environment-parity)).
- **Cost.** Rehearsed locally, with no paid hosting.
- **Workstation resource footprint.** The cluster fits beside development work on one machine.

## Considered options

**One Kubernetes definition for any conforming cluster: upstream Helm charts (CloudNativePG, Traefik for the Gateway API, cert-manager) and the application chart, orchestrated by one Helmfile with one values file per environment; each backing service in the cluster or external per environment; rehearsed on a local Kind cluster; development stays on Compose.** Kind is the Kubernetes project's own tool for local clusters. CloudNativePG gives PostgreSQL with declared roles, credentials and backups under an operator, the way a company would run it. The Gateway API is the successor to Ingress, and Traefik implements it. Helm gives release history, upgrade and rollback with no custom release code, and Helmfile orders the releases (CRDs and operators, platform services, migration, applications) and keeps one environment per values file. It meets every driver; its cost is several upstream components to pin and upgrade, and a local single-node cluster that proves nothing about high availability.

**Keep the existing custom estate, including Kubernetes for daily development.** Covers more operations, and the work was already done. It carries a large body of custom installers, receipts and reconcilers to maintain, and it loads the workstation on every development session. Fails maintainability and the light-development driver.

**Compose only, no Kubernetes.** The simplest option, and enough for development. It gives no rehearsal of images, edge, operator-managed database or rolling upgrades, and it drops the owner's learning purpose. Fails the release-path and convention drivers.

**A managed cloud cluster or a platform-as-a-service host as the only target.** Closest to production. It costs money that is not authorized, and it is not disposable on one machine. Fails the cost driver; the chosen definition still deploys there when a hosted environment is funded.

**Other ways to package the same Kubernetes release: one umbrella Helm chart, Kustomize or raw manifests, or Argo CD or Flux.** An umbrella chart cannot order CRDs and operators cleanly before what depends on them. Kustomize and raw manifests are weak for third-party charts and have no release history, so upgrade and rollback would need custom code. Argo CD and Flux need a controller in the cluster; they can be added later over the same charts and values. Each does worse on maintainability or footprint today.

**Kubernetes with different parts: k3d or minikube instead of Kind; Ingress instead of the Gateway API; a plain PostgreSQL chart instead of an operator.** k3d and minikube would serve about as well as Kind. Ingress is the older API that the Gateway API replaces. A plain PostgreSQL chart leaves roles, credentials, backup and recovery to custom scripts, which an operator provides. Each does the same or worse on maintainability and convention.

## Decision

We will describe the release once, as Kubernetes desired state that any conforming cluster can run: upstream Helm charts for CloudNativePG, Traefik as the Gateway API implementation and cert-manager, and the application chart, applied in order by one Helmfile with one values file per environment, with each backing service either in the cluster or attached as an external service. We will rehearse it on a disposable local Kind cluster, while daily development stays on Docker Compose and host processes.

## Consequences

- The release path uses only upstream tools and native commands, so it can be followed from their documentation.
- Releases follow each other with ordinary upgrades on the same database, and a rollback, when the schema allows it, uses Helm's own history.
- A hosted environment is one more values file; managed PostgreSQL, Redis or object storage are attached instead of deployed.
- Migrations run as their own release before the applications, so the order lives in the Helmfile rather than in any one chart.
- Each further component, such as the Worker, Temporal or Redis, needs its own chart or upstream chart in the definition.
- A one-node local cluster says nothing about high availability, hosted networking or capacity.
- The operators, Traefik, cert-manager and the Kind node image each need pinning and upgrading against the Kubernetes version.

## Revisit when

- A hosted deployment is selected and funded and needs a packaging, edge or GitOps controller the definition does not have.
- A required property, such as failover or rolling upgrade under load, cannot be shown on a local Kind cluster.
- The workstation can no longer run the cluster beside development work within its memory.

## Realized in

- [Release definition requirements](../../infra/kubernetes/REQUIREMENTS.md)
- [Kind cluster requirements](../../infra/kind/REQUIREMENTS.md)
- [Deployment: release](../architecture/deployment.md#release)
- [Compatibility and delivery: rollout](../system/compatibility-and-delivery.md#rollout)
- [Compatibility and delivery: schema changes](../system/compatibility-and-delivery.md#schema-changes)
- [Engineering environment: local environments](../system/engineering-environment.md#local-environments)
