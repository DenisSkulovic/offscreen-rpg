# Worker host | the process that runs background work

**Owns:** what the process that hosts background work holds, its limits and its shutdown. **Does not own:** how one piece of background work is designed ([background work](background-work.md)).

## `apps/worker` | the generic, faceless, configurable worker pod

The principle is [P1](../../../docs/architecture/solution-strategy.md#p1-applications-are-composition-roots); this section is how the Worker host is built.

**What it is.** A deployable execution host that knows _how to perform work well_ and has **no idea what the work is**. Kubernetes configuration alone selects its role, the work source(s) it listens to (Temporal task queues, RabbitMQ, Kafka, or any later source) and which injected logic it activates. One image serving every role is the **default**, not a law: a role may ship its own image when its dependency closure, size or credentials genuinely differ. What stays binding is that the worker never owns business logic.

**A role is for work that has a source to listen to.** Classify background work by [P9](../../../docs/architecture/solution-strategy.md#p9-background-work-gets-the-mechanism-of-its-kind) before you add one: periodic work of one bounded step is a CronJob, not a role and not a Temporal schedule.

**It owns, and invests engineering in:**

- role selection by an explicit, validated `WORKER_ROLES` (any set of the compiled roles, or `all`) over compiled composition functions (a `switch` or typed map, never dynamic discovery);
- hosting each transport **natively**: Temporal Worker/task queue options, RabbitMQ channel/prefetch, Kafka consumer groups and commit control; transports are not flattened behind a fake common engine;
- **bounded intake**: it accepts as much work as it can handle and no more. Concurrency is capped by explicit limits (Temporal activity/workflow slots and tuners, RabbitMQ prefetch, Kafka bounded batches and pause/resume); excess work stays upstream, never in an unbounded in-memory buffer. Start with conservative fixed limits; prefer SDK-native resource-based slot suppliers over custom adaptive algorithms, and only adopt a limit that was measured or deliberately chosen. Memory, CPU and event-loop pressure are first-class design inputs; an OOM kill, event-loop starvation or drowning in work is a worker defect;
- failure handling: timeouts, cancellation, heartbeats, retry policy _hosting_, poison-message handling per transport, crash-safe behavior, backpressure when dependencies fail;
- lifecycle: validated startup, readiness, ordered graceful drain (stop accepting → finish in-flight within a deadline → cancel remainder → close resources → flush telemetry → exit), shutdown deadlines reconciled with `terminationGracePeriodSeconds`;
- an operational-only HTTP surface (`/livez`, `/readyz`, `/startupz`); metrics use the selected native collection mechanism (OTLP or an internal `/metrics` endpoint, never both for the same signal); liveness never depends on remote services;
- structured logging, metrics and tracing for the above.

**Metrics collection.** The worker metrics transport is not tied to an HTTP scrape endpoint: native OTLP and an internal native scrape endpoint are alternative collection mechanisms, not duplicate requirements. Choosing one authorizes neither a deployment nor central export.

**It never owns:** activities, workflows' business meaning, message handlers' business logic, domain rules, tables, SQL, provider calls, prompts, spend decisions or idempotency semantics. Workflows, activities, consumers and handlers are **written in packages** and are **registered/injected** by an explicit composition file in the app. Business idempotency belongs to the operation owner, because exactly-once external effects do not exist at the transport level.

**Refused outright** (each needs an approved design and ADR to reverse): universal job/queue/envelope/receipt/settlement abstractions, a custom scheduler, a custom autoscaler, a worker registry or heartbeat system in PostgreSQL or Redis, a common retry engine across transports, plugin or dynamic module loading, loading handler names from environment variables, a speculative `worker-core`/`worker-framework` package, worker-owned business tables, and RabbitMQ/Kafka adapters before a first real use case. Pod count and scaling signals are Kubernetes/KEDA, not worker code. An environment variable selecting a role is not a security boundary: each deployment gets only the credentials and network access it needs.

**Shape:** `main.ts` is the generic entrypoint and explicit workload-role switch; `roles/<role>` holds workload composition, distinct from transport hosting when that distinction is useful; `transports/<native-sdk>.ts` hosts one real native transport and keeps that SDK's types and lifecycle (no shared transport interface for symmetry; no empty transport files); `config/` for the compiled workload; `health.ts` or `health/` only when probes exist; `bootstrap.ts` and `lifecycle/` only when they hold real code; `test/`. Only real registered roles are selectable—no default role, no transport-only role, no plugin registry. No `services/`, `repositories/`, `entities/` or `business-logic/` directories.

## Checklist

Any "no" is a finding.

- Is intake bounded, shutdown ordered, and business logic injected from a package rather than written in the app?
