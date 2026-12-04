# WRK-D01 | Worker guidance carried over

**Binding laws now live in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) (owner 2026-12-03); where this file differs, the rule wins. This dossier keeps rationale, sketches and references.** **Standing:** advisory input distilled from [worker note 1](../../../../docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_1.md) (general anatomy), [worker note 2](../../../../docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_2.md) (written for this repository; **note 2 is the later, repo-specific one and wins where they differ**) and the worker section of the [Next.js note](../../../../docs/Denis_stuff_dont_delete/what_does_a_nextjs_app_look_inside_1.md). Not ratified. Note 2 was written against the repository right after the demolition; where it describes the repo, it has been checked against current source (see the last section). Cross-cutting rules, lifecycle ownership and probes: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

**Central principle:** a worker is a deployable execution host, not a business domain and not a messaging framework. Its job is to connect existing capabilities to asynchronous entry points and run them responsibly. Opening `apps/worker` and reading bootstrap and registration for five minutes must tell you what it does, what it connects to, what work it accepts and how it stops. It should be pleasantly boring. Distinguish **what an application can execute, what a process is configured to execute, and how it is deployed.**

## Worker as sibling of the API

| API | Worker |
| --- | --- |
| HTTP server | Consumer or task poller |
| Routes / controllers | Handler registrations / consumers, processors, activities |
| Request validation, context | Message validation, task execution context |
| HTTP response | Acknowledgement or task result |
| Connection draining | Task draining |
| Business modules | Business modules (same ones) |

A worker needs no HTTP framework; Nest supports standalone application contexts. Entry-point equivalents: `POST /documents` ↔ `index-document`, `campaign.created`, `generateSceneWorkflow`. Address of work by technology: RabbitMQ queue+exchange+routing key (consumer); BullMQ queue+job name (processor); Kafka topic+consumer group; Pub/Sub subscription; Temporal task queue + registered type (workflow/activity). A handler knows the delivery mechanism and input contract (parse with the owner's schema, then delegate); the owning domain holds policies, templates, history, duplicate protection and decisions. Message contracts live with the owning capability (or a public contracts package), importable by producer and consumer without the API importing the worker.

## One application, many roles, many deployments

Separate five things: source app (`apps/worker`), build artifact (one image), runtime role, deployment (independent Kubernetes workload), replica (pod). **Kubernetes selects the role, TypeScript defines the role, the SDK executes the role.** A role is a composition function: construct dependencies, register handlers or workflows with the SDK. Selection is an explicit startup `switch` over a validated `WORKER_ROLE` (compiled composition), e.g. `general` first, later `story`, `inference`, `notifications`, `billing`. Env settings per deployment: `WORKER_ROLE`, `TEMPORAL_TASK_QUEUE`, concurrency limits, resources, replicas. Precedent: GitLab's Sidekiq chart (a deployment per queue set), Sentry self-hosted (same image, different commands).

**Architecture choice** (note 1): A universal worker (every process runs everything: simple, poor isolation), B **role-based worker (one app and image, separate roles; start here)**, C separate apps per worker (best build/dependency/release isolation, more overhead; adopt when a worker needs a different runtime, very different dependencies, an independent release cycle, a stricter security boundary or its own team). Note 2 recommends: one worker application, multiple possible roles, initial active role `general`, initial transport Temporal.

**Explicitly refuse** (note 2): dynamic module discovery, loading function names from env vars, reflection-based registration, plugin marketplace, arbitrary plugin discovery or recursive registration engines, universal job-execution engine, custom distributed scheduler, worker registry in PostgreSQL, Redis heartbeat system, generic acknowledgement protocol, custom pod autoscaler, common retry engine across transports, speculative `worker-core`/`worker-framework` package, and any universal `Job`/`JobQueue`/`JobReceipt`/`ExecutionEnvelope`/`SettlementCoordinator` abstraction. Explicit imports are boring, readable, type-safe, debuggable. An environment variable selecting a role **is not a security boundary**: each deployment receives only the credentials, permissions and network access it needs.

## Transports are different; do not flatten them

**The worker should be transport-extensible, but transports should not be artificially interchangeable.** Temporal: durable workflow execution, timers, activities, retries (a story turn through recoverable stages). RabbitMQ: routing, competing consumers, acknowledgements (notifications). Kafka: partitioned persistent streams, consumer groups, offsets, replay (analytics events). Each already distributes work, controls consumption and recovers; use those mechanisms. The composition root may use each SDK's native options directly (Temporal options, RabbitMQ channel options, Kafka consumer options); there is nothing wrong with it knowing what it assembles. Each transport package is a thin integration with a mainstream SDK centralizing real reuse (connection, configuration, lifecycle); they need not share an interface. Add RabbitMQ and Kafka support only when a first real use case exists (`packages/foundation/rabbitmq`, `kafka` "when needed").

## Business logic injection

Dependency injection and explicit composition. Domain packages (e.g. storyteller: `services/`, `workflows/`, `activities/`, `repositories/`) own the logic; the worker imports and **registers** it; activities are never implemented inside the worker app. Native Temporal composition sketch:

```ts
const worker = await Worker.create({
  connection, namespace: config.namespace, taskQueue: config.taskQueue,
  workflowsPath: workflowEntrypoint,
  activities: { ...createStoryActivities({ db, models }), ...createDocumentActivities({ db, storage }) },
  maxConcurrentActivityTaskExecutions: 8,
});
await worker.run();
```

Workflow bundle code must be deterministic and separate from activity implementations that touch PostgreSQL, providers, filesystem or network (workflows cannot freely import DB clients or networking; side effects belong in activities). Temporal workers poll **explicitly named task queues**; start with one general queue and split routing when workload characteristics demand it; compatible workers on a queue must support everything routed to it. Activity-only workers (e.g. a future inference role) are a legitimate shape.

## Responsibility table (who owns what)

Starting/restarting containers: Kubernetes. Choosing what the process runs: worker app. Polling/receiving: transport SDK. Distributing among replicas: Temporal/RabbitMQ/Kafka. Local concurrency and backpressure: SDK + app configuration. Acks and offset commits: transport-specific integration. Business retry policy: workload owner. Executing business operations: domain packages. Preventing duplicate business effects: domain + persistence. Graceful shutdown: worker app + SDK. Adding/removing replicas: Kubernetes/autoscaler.

## Workload and resource management: three separate problems

1. **Concurrency/backpressure**: how many jobs per pod. Excess work stays upstream, never in an unbounded in-memory array. Native mechanisms: Temporal activity/workflow task slots and worker tuners (evaluate resource-based slot suppliers before any custom adaptive algorithm); RabbitMQ prefetch and bounded handler concurrency; Kafka partition concurrency, bounded batches, pause/resume. Start with conservative **fixed** limits (the whole local environment must fit in WSL).
2. **Rate limiting**: how fast work may start. Owners by constraint: pod CPU/memory: Kubernetes; in-flight activities: Temporal SDK; PostgreSQL connections: connection pool; provider requests/second: provider integration; customer spending limits: commerce/business logic; cross-pod shared quotas: distributed enforcement when needed. A universal worker resource manager cannot understand these better than their owners. Eight concurrent activities may be fine for reads and catastrophic if each fans out expensive AI calls. Scaling pods does not raise a provider's global rate limit.
3. **Scaling**: the worker never creates pods. Kubernetes HPA, or KEDA scalers (Temporal task queues, RabbitMQ, Kafka). Start with one manually configured replica; autoscaling is a later infrastructure enhancement, not code in `apps/worker`. Illustrative queue-depth model: desired replicas ≈ pending tasks ÷ target backlog per replica, bounded by min/max, cooldowns, in-flight work and downstream limits.

**Bulkhead isolation:** separate fleets keep an AI-inference surge from starving story, notification or billing work (different duration, bottleneck, scaling signal, concurrency and credentials per role). Isolation is not absolute: shared databases and external dependencies remain common bottlenecks.

## Failure and recovery (invest engineering here, not in abstractions)

| Failure | Expected recovery |
| --- | --- |
| Activity throws | Temporal applies configured retry policy |
| RabbitMQ consumer crashes before ack | Unacked message eligible for redelivery |
| Kafka consumer crashes before offset commit | Records may replay |
| Pod crashes | Kubernetes restarts/replaces it |
| PostgreSQL unavailable | Operation fails safely or retries per its policy |
| Provider slow | Operation timeout and cancellation |
| Message permanently invalid | Transport-specific terminal failure or quarantine |
| Out of memory | Pod terminates; durable work remains recoverable |
| Deployment update | Graceful drain then termination |

Temporal detects lost attempts via timeouts and heartbeats; RabbitMQ requeues unacked deliveries when the channel closes; Kafka resumes from committed offsets. **The crash-after-commit problem:** the same operation can execute more than once even when the transport behaves correctly (provider accepts a charge, worker dies before ack, job retried). Only the business operation knows what duplication means (saving a document version twice, charging twice and paying for an AI inference twice differ). **Idempotency belongs primarily to the operation owner**, with stable operation identities, careful transaction boundaries, provider idempotency keys where supported, and reconciliation of ambiguous outcomes. Temporal gives durable execution, not exactly-once external side effects.

## Does the worker own PostgreSQL or Redis tables? No (for now)

PostgreSQL only when an operation needs durable business state, transactionality, idempotency or an outbox/inbox, and then the domain or platform package owns the tables. Redis only for real caching, distributed rate limits or justified coordination, never as a second scheduler over Temporal. Temporal/RabbitMQ/Kafka own their histories, deliveries and positions; no mirrored bookkeeping. A worker is disposable: live connections, caches and in-flight work are fine, sole authority over anything that must survive its destruction is not.

## Lifecycle

App owns process lifecycle; SDKs own consumer lifecycle. Startup: load and validate configuration; initialize logging and telemetry; connect infrastructure; instantiate domain modules; register consumers/workflows/activities; start accepting work; report ready. **Graceful shutdown order:** (1) report not ready; (2) explicitly stop accepting new work through the SDK; (3) let in-flight work finish within a bounded deadline; (4) cooperatively cancel what remains; (5) close transport connections and business dependencies after execution has stopped; (6) exit; flush telemetry. Readiness 503 does not stop Temporal polling or queue consumption; do it explicitly. Do not restart every worker because Postgres or Temporal blipped. Kubernetes SIGTERM then SIGKILL after the grace period. Existing worker deadlines noted in the source (90 s startup, 35 s shutdown) must be reconciled with SDK shutdown settings (e.g. `shutdownGraceTime`) and `terminationGracePeriodSeconds` before real workloads (illustration used 60 s grace and 45 s SDK grace). Shared with other apps: signal registration, logging and telemetry initialization, shutdown deadline utilities, often the health server. Worker-specific: consumer draining, startup composition. Check Nest, Temporal and BullMQ facilities before any `process-runtime` package.

## HTTP on a worker: operational only

An optional small internal server (illustration `:8081`): `/livez`, `/readyz`, `/startupz`, `/metrics`; no public ingress or business API. Kubernetes also supports exec, TCP and gRPC probes, so HTTP is not mandatory. Liveness must not depend on every remote service.

## Suggested shape

Mature (illustrative, create nothing before it has content): `main.ts`, `bootstrap.ts`, `config/{env,worker-config}`, `composition/{dependencies,modules}`, `roles/{story,inference,...}`, `consumers/{queue,events}`, `temporal/{create-worker,activities,workflows}`, `lifecycle/shutdown`, `health/{server,readiness}`, `test/`, Dockerfile, `.env.example`, README. No giant `services/`, `repositories/`, `entities/` or `business-logic/` dir. **Starting shape:** `main.ts`, `config.ts`, `temporal/{worker,workflows,activities}`, `test/`, Dockerfile. Deployment definitions (Deployment per role, Helm parameterized worker template with `deployment`, `scaled-object`, `service-account`, `network-policy`, per-environment values) live in `infra/`.

## Worker development roadmap (note 2, proposed)

1. Review the existing Temporal foundation; simplify unnecessary wrappers; fix connection ownership. 2. Worker configuration and composition: one explicitly configured role, lifecycle able to host real work. 3. First native Temporal workload: a small provider-free workflow and activity; verify execution, bounded concurrency, clean shutdown. 4. Reconcile Kubernetes deployment: entrypoints, resources, env, termination budgets. 5. Failure and recovery testing: kill during execution, restart, retries, duplicate effects, transport outages. 6. Introduce real domain workloads slowly, via explicit composition. Success measure: in six months, add a new role in a small composition file, deploy it, and understand exactly what happens when someone pulls the plug.

## Temporal foundation review

Owned by [TMP-D01](../temporal-runtime/README.md), which carries the assessment table checked against current source. Summary at 2026-12-03: the worker-only host (no client connection) and activity-only workers are now supported; generation/state machinery and a namespace safeguard remain open design items.

## Where the worker stands today (checked 2026-12-03)

Already realized in `apps/worker`: `main.ts`, `bootstrap.ts`, validated `config/env.schema.ts`, health server, diagnostics, a first role (`roles/temporal-probe`) with provider-free workflow and activity, native-process and native-history tests, and a canonical Kubernetes worker Deployment (`game-worker`) with legacy control/executor/relay provisioning retired. The inactive-by-default image runs without `WORKER_ROLE` until a deployment supplies configuration. Defaults: startup 90 s, shutdown 35 s (`DEFAULT_*_TIMEOUT_MS`); the probe role passes `shutdownGraceTime` = half the shutdown timeout to the SDK. Still to reconcile with `terminationGracePeriodSeconds` and to generalize into a role-selection model for real workloads.

## Appendix: sketches and tables retained from the source

**Four-stage evolution (note 1 §13):** (1) one functional worker: one workflow, real activities, config, graceful shutdown; (2) specialized runtime roles when workload characteristics justify independent capacity (story, inference); (3) additional consumers when product needs them (notifications, billing); (4) operational maturity: autoscaling, specialized resources, failure isolation, independently released apps where justified. Do not implement RabbitMQ, Kafka and Temporal simultaneously because an enterprise worker might someday.

**Note 2 decision table:** worker applications: one. Possible deployment roles: multiple. Initial active role: general. Initial transport: Temporal. Workload registration: explicit, typed composition. Concurrency: native SDK mechanisms. Retry and delivery semantics: transport-specific. Business execution: owning packages. Worker-owned database tables: none initially. Worker-owned Redis coordination: none initially. Autoscaling: external infrastructure when justified. Universal execution abstraction: no.

**Initial deployment (note 2 §3):** three application pods, one general-purpose role; possible later roles and replica counts are illustrative, each with its own CPU, memory, credentials, concurrency limits, connections and replicas.

**Role selection sketch (note 1):** `main()` loads config and switches on `config.role` (`story`, `inference`, `notifications`), dynamically importing `./roles/<role>` and calling `run(config)`; unknown role throws. Env for the general role: `WORKER_ROLE=general`, `TEMPORAL_TASK_QUEUE=offscreen-general`, `TEMPORAL_MAX_CONCURRENT_ACTIVITIES=8` (illustrative names).

**Worker Deployment fragment (note 1 §6):** Deployment `worker-story`, `replicas: 2`, `terminationGracePeriodSeconds: 60`, image `worker:1.4.0`, env `WORKER_ROLE=story` and `TEMPORAL_TASK_QUEUE=story`, requests cpu 250m / memory 256Mi, limit memory 512Mi; another deployment of the same image sets `WORKER_ROLE=inference` with different resources and scaling. Helm: parameterize one common worker template (`deployment.yaml`, `scaled-object.yaml`, `service-account.yaml`, `network-policy.yaml`) with per-environment values (`development.yaml`, `production.yaml`).

**Next.js-note worker sketch (`apps/agent-worker`):** `main.ts` entry; `config/env.ts` validated config; `bootstrap/{dependencies.ts (construct dependencies), worker.ts (create Temporal worker)}`; `registration/{activities.ts, workflows.ts}`; `health/server.ts` probe server; `lifecycle/shutdown.ts` if custom coordination is needed; `tests/` for composition and lifecycle; Dockerfile. Startup shape: `config = loadConfig(); dependencies = await createDependencies(config); try { worker = await createWorker({config, dependencies}); await worker.run(); } finally { await dependencies.close(); }` (schematic, not a full lifecycle). Request flow: Next.js request → API starts a workflow → Temporal service (task queues, durable execution) → replicable worker pod polls and runs registered work (generate scene, build context, persist result) → product packages. Operational HTTP (`/health/live`, `/health/ready`, `/metrics`) is a separate concern from the business interface (registered handlers). Lifecycle ownership table: Kubernetes owns scheduling, restarts, rollouts, termination signals; Temporal SDK starts polling; the application constructs database connections, registers handlers and closes owned resources; runtime plus application complete or safely interrupt in-flight work; Temporal plus correct workflow implementation recover interrupted workflows. Seven-step lifecycle: container starts, initialize (validate config, connect, register), become ready, operate (jobs, metrics, failures), SIGTERM, drain, close and exit.

**Handler sketch (note 1):** `createSendEmailHandler(notifications)` returns `async job => notifications.sendEmail(SendEmailJobSchema.parse(job.data))`: the handler knows the delivery mechanism and input contract, the domain owns policy. Contracts live under the owning package (`contracts/send-email-job.ts` beside `application/`, `domain/`, `infrastructure/`).

**Capacity illustration:** with N slots per pod and R replicas, tasks beyond N×R wait upstream (e.g. 8 slots, 1 replica, 20 tasks: 8 executing, 12 waiting, 100% utilization). Queue-depth scaling example: 180 pending tasks at target 20 per replica ≈ 9 replicas, min 1 max 20, other fleets unchanged.

**Reference links:** see the cross-cutting appendix.
