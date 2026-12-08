# Applications and monorepo | industry guidance (cross-cutting)

**Binding laws now live in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) (owner 2026-12-03); where this file differs, the rule wins. This dossier keeps rationale, sketches and references.** **Standing (2026-12-03):** Advisory engineering know-how, distilled without loss of substance from four ChatGPT responses the owner preserved in [docs/Denis_stuff_dont_delete](../../../../docs/Denis_stuff_dont_delete/). Not a ratified decision, policy or restructuring commission. Each design dossier decides what it adopts. Companion to [PACKAGE-ARCHITECTURE](PACKAGE-ARCHITECTURE.md). App-specific guidance lives with the design that owns it: [web](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/web-app-foundation/GUIDANCE.md), [API](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/api-app-foundation/GUIDANCE.md), [worker](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/worker-pod/GUIDANCE.md).

**Caveats carried from the source.** It was reference architecture, not an audit of this repository. Folder names, percentages and endpoint paths are illustrative. Repository-specific remarks (worker, `temporal-runtime`) were checked against current source on 2026-12-03; findings are in the worker and Temporal designs.

## 1. Mental model

Applications are deployable **composition roots**, not containers for the product. An app knows how to *run* the product; the domain knows what the product *does*. This holds for Next.js, HTTP APIs, workers, scheduled jobs and any other independently deployable process. Nx recommends thin app shells (entry points, configuration, feature composition) with implementation in domain-oriented libraries; Turborepo recommends apps sit at the terminal ends of the dependency graph.

| Layer | Responsibility |
| --- | --- |
| `apps/` | Running, assembling and exposing the system |
| Domain packages | Understanding and implementing the business |
| Feature packages | Delivering user-facing capabilities (screens, editors) |
| Platform packages | Shared technical capabilities (auth, AI/LLM, database, job execution, observability, API clients) |
| Foundation packages | General technical primitives (cache, storage, logging, messaging) |
| `infra/` | Deploying and operating the system |

Product capabilities are **vertically encapsulated** (library, campaigns, accounts, storyteller, billing, notifications), not scattered horizontally across giant layers of controllers, services, repositories and DTOs. Organize by what the software does first, how it does it second. Domain encapsulation does not require microservices; several domains can run inside one API process. Capabilities must be usable by an API, a worker, another API, a CLI or a scheduled job **without importing an application**.

A monorepo is a repository arrangement, not an architecture. Spaghetti with 80 `package.json` files is possible.

## 2. Rules to enforce

1. Applications may import packages; packages never import applications.
2. Domain packages must not depend on Next.js, Express/Nest or Kubernetes.
3. Frontend features talk to backend capabilities through explicit contracts.
4. Business authorization and invariants belong to the owning business capability, never only to the transport.
5. Packages expose intentional public interfaces, not unrestricted deep imports.
6. Framework-specific lifecycle machinery stays with the framework whenever possible.
7. Shared abstractions must justify their existence. A new folder does not automatically deserve a new package.
8. Do not create empty scaffolding; grow structure when it has something to contain.

The goal is **high cohesion, low coupling, obvious ownership**, not the minimum line count in `apps/`. Apps are small in *responsibility*, not necessarily in file count.

## 3. Where code lives

| Functionality | Owner |
| --- | --- |
| URL routing, global navigation shell, root providers, page metadata | App |
| Document editor, campaign screen, feature state and hooks | Feature package |
| Button, dialog, design tokens | Shared UI |
| Business validation, database transactions, repository implementation | Domain |
| Workflow definitions | Domain |
| Activity/handler **registration** | App (worker composition) |
| Database connection primitives, LLM provider integration | Platform |
| Structured logger | Foundation |
| Pod replica count, memory and CPU limits | Infra |

## 4. Package granularity

- Do not automatically create four packages per domain (core / server / contracts / web). Start as folders inside one cohesive package with appropriate public entry points; split when there is a concrete dependency, runtime or ownership reason.
- Distinguish a business domain from its presentation. Do not put React components alongside entities and transactional logic without an explicit separation. Two organizations are both fine: by role (`domain/`, `features/`, `ui/`, `platform/`) or by domain (`library/{core,server,contracts,web}`). Dependency boundaries matter more than the folder hierarchy.
- The browser must never accidentally import database drivers, secrets or server-only code through a barrel export.
- Message and request/response contracts live with the capability that owns them (or in a dedicated public contracts package at a genuine boundary), so producer and consumer share a schema without the API importing the worker.
- Four organizational models exist: everything in the app (fast, boundaries erode); shared technical packages with features in apps (pragmatic); thin apps with domain and feature packages (strong ownership, more configuration); extreme micro-packaging (indirection, bureaucracy). Aim for the third, avoid the fourth. Production counter-example: Dub keeps substantial implementation in its Next.js app; there is no universal structure.

## 5. Process lifecycle: who owns what

Kubernetes owns pods: scheduling, container restart, rolling deployment, termination signals, replicas, probes, resource limits. The application owns its process: configuration validation, startup order, resource construction, signal handling, shutdown deadline, closing what it opened. SDKs and frameworks own their own loops (Next.js server, Nest module lifecycle, Temporal polling, queue consumers).

| Concern | Shared or local |
| --- | --- |
| Env-var validation primitives, structured logging, OpenTelemetry init, generic shutdown helpers, health primitives | Shared (potentially) |
| Next.js / Nest / Temporal lifecycle | The framework or SDK |
| Which resources to initialize and close | Each app |
| Probes and deployment settings | Infrastructure |

Do not create a shared `runtime` / `process-runtime` package preemptively; investigate framework and SDK facilities first. A little repeated bootstrap beats a homegrown universal lifecycle engine. If duplication across three apps is real, a small package (health, shutdown) is justified. Likewise no `LifecycleAuthorityOrchestratorService` that knows everything: the database package closes its pool, logging flushes, the API stops serving.

Probe rules: **liveness** = the process is alive and responsive; a temporary database or broker outage must not fail liveness (it would restart every replica at once: a restart storm). **Readiness** = can accept work now (dependencies failing belongs here). **Startup** (optional) = initialization finished. Kubernetes traffic removal and SIGTERM proceed concurrently, so traffic may still arrive after SIGTERM. Readiness failing does **not** stop a worker from polling or consuming; the app must stop that explicitly.

## 6. Infrastructure placement

Kubernetes configuration lives outside the TypeScript apps (`infra/kubernetes/<app>`, Helm charts, environments, local). Replica counts, memory/CPU, secrets injection, probes, networking, termination grace and scaling policy are infra. The app should not need to know whether it runs in Kubernetes, Compose, a VM or a laptop. Two kinds of reuse stay separate: Helm templates for deployment configuration, TypeScript packages for executable runtime functionality. The Dockerfile may sit with the app or in central infra tooling.

## 7. Reliability lives in layers

Messaging infrastructure: durable delivery, redelivery, offsets, retries. Worker/SDK: bounded concurrency, graceful shutdown, validation, acknowledgement. Business domain: **idempotency, transaction integrity, invariants, side-effect correctness**. Kubernetes: process recovery, replicas, isolation, rollouts. Example: charge accepted by the provider, worker crashes before ack, job retried: Kubernetes and the queue both behave correctly and the customer is charged twice unless the domain is idempotent. Correctness therefore belongs in the domain, not in a universal retry mechanism.

## 8. Illustrative sizing (not statistics, not enforced)

Handwritten implementation excluding tests: web ~15% app / 85% packages; API ~15/85; worker ~8/92. A healthy worker may be a few hundred lines. A thin API may still hold thousands of lines of legitimate transport code; one illustrative split for 30–50 endpoints: controllers/feature modules 30%, DTOs and mapping 35%, HTTP cross-cutting 20%, bootstrap/config 10%, health 5%. A Next.js app may have hundreds of short route files mounting features.

## 9. References named in the source

Nx module-boundary and library guidance; Turborepo structuring guidance; Next.js local-package transpilation; NestJS modules, request lifecycle, lifecycle hooks, standalone applications, Terminus; Temporal task queues, worker tuning, TypeScript monorepo sample (`temporalio/samples-typescript`); Kubernetes pod lifecycle and probes; KEDA scalers; GitLab Sidekiq Helm chart (separate deployments per queue); Sentry self-hosted (same image, different process roles); Dub (Turborepo with a substantial Next.js app).

## 10. Appendix: sketches and references retained from the source

**Illustrative target tree (Next.js note §11, "not a ratified restructuring proposal"):** `apps/{web (Next.js composition), api (HTTP composition), agent-worker (Temporal composition)}`; `packages/{domain/{library,campaigns,storyteller}, features/{library,campaigns,player}, ui (design system), ai, commerce, platform (technical services), foundation (technical primitives)}`; `infra/`, `tools/`, `docs/`. NestJS note variant: `apps/{api,web,worker,admin}`; `packages/{domain/{accounts,campaigns,library,storytelling}, ai, commerce, platform, foundation}`; `infra/{helm,kubernetes}`; root `package.json`, `pnpm-workspace.yaml`, `turbo.json`. Worker note variant adds `platform/{process-runtime,observability,health}` and `foundation/{database,messaging,temporal,logging,object-storage}`. Note this repo currently names the app `apps/worker` and has no `features/` or `ui/` families.

**Package grouping options (Next.js note §4).** A, by role: `packages/{domain/{library,campaigns}, features/{library,campaigns}, ui/design-system, platform/database}`. B, by domain: `packages/{library/{core,server,contracts,web}, campaigns/{core,server,web}, shared/ui}`. Four facets per capability: web feature (screens, editor, hooks; uses API client), public contracts (schemas, types), server implementation (use cases, persistence, transactions, authorization), domain core (entities, invariants, rules).

**Possible shared platform packages once reuse is proven:** `packages/platform/runtime/{health,shutdown,index}` with tests; and `packages/platform/{runtime, observability, authentication, nest/{health,filters,interceptors}}`.

**Infra layouts.** `infra/kubernetes/{web,api,agent-worker,shared}`, `infra/helm`, `infra/environments`, `infra/local`. Or `infra/helm/application/{Chart.yaml,values.yaml,templates/{deployment,service,ingress,hpa,serviceaccount}.yaml}`. Deployment fragment: `replicas: 3`, `terminationGracePeriodSeconds: 30`, container `api` on 3000, `livenessProbe` GET `/health/live`, `readinessProbe` GET `/health/ready`. Helm templates can be shared across apps while each app has its own values, resource limits, health checks and scaling policy.

**Workload characteristics (worker note 1 §7; illustrative, not measured).**

| | Story | AI inference | Notifications | Billing |
| --- | --- | --- | --- | --- |
| Duration | Variable | Seconds to minutes | Usually short | Usually short |
| Bottleneck | Orchestration | Provider latency | Network I/O | Database / correctness |
| Scaling signal | Task backlog | Backlog and quotas | Queue depth | Queue depth |
| Concurrency | Moderate | Rate-limited | Potentially high | Carefully bounded |
| Credentials | Story resources | AI provider | Email provider | Payment provider |
| Failure isolation | Important | High | Moderate | High |

**Architecture models comparison (worker note 1 §12):** Universal / Role-based / Separate apps. Initial simplicity High/High/Moderate; independent scaling Poor/Excellent/Excellent; runtime isolation Poor/Good/Good; build isolation None/Limited/Excellent; independent releases Poor/Possible/Natural; dependency isolation Poor/Limited/Excellent; operational overhead Low/Moderate/Higher.

**Reference links named in the source (utm tracking removed):** GitLab Sidekiq Helm chart `https://docs.gitlab.com/charts/charts/gitlab/sidekiq/`; Sentry self-hosted compose `https://github.com/getsentry/self-hosted/blob/master/docker-compose.yml`; Temporal TypeScript samples `https://github.com/temporalio/samples-typescript`; NestJS standalone applications `https://docs.nestjs.com/standalone-applications`; Kubernetes pod lifecycle `https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/`; KEDA scalers `https://keda.sh/docs/latest/scalers`. Also cited without links: Nx (library/module-boundary guidance), Turborepo (structuring), Next.js (local package transpiling and graceful shutdown), NestJS docs (modules, request lifecycle, lifecycle hooks), Dub on GitHub.
