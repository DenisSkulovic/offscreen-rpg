# **Offscreen RPG | Designing the worker properly**

Your intuition is largely correct. The architecture you are describing is a **configurable worker service**, rather than a Temporal-specific application.

There is, however, one important distinction that will save us from producing another mountain of unnecessary code:

**The worker should be transport-extensible, but its transports should not be artificially interchangeable.**

Temporal, RabbitMQ and Kafka already implement sophisticated mechanisms for distributing work, controlling consumption, recovering from failures and coordinating distributed consumers. We should use those mechanisms, not build our own execution engine on top of them.

Recommended responsibility boundariesOne deployable application, multiple possible execution profiles, independently owned business logic.

The app is the **composition root**. It knows which components are assembled and run together. It does not need to understand how a story is generated, how a document is processed or how a payment is settled.

That is a very conventional architecture, and I think it is the right direction for our renewed repository.

## **1. Where our repository actually stands**

I inspected [published main at `0d5fa1ea`](https://github.com/DenisSkulovic/offscreen-rpg/commit/0d5fa1ea7c8f9e32a92dfbb5e4c387007552d695?utm_source=chatgpt.com), rather than relying on the architecture that we demolished.

**apps/worker**

Inactive skeleton

`main.ts`Process entrypoint and exit

`bootstrap.ts`Startup, signals, shutdown deadline

`config/`Environment validation

`health/`Startup, readiness and liveness endpoints

`diagnostics.ts`Lifecycle diagnostics

&#x20;Workload registration

&#x20;Transport connections

&#x20;Worker role configuration

We also already have [packages/foundation/temporal-runtime](https://github.com/DenisSkulovic/offscreen-rpg/tree/0d5fa1ea7c8f9e32a92dfbb5e4c387007552d695/packages/foundation/temporal-runtime?utm_source=chatgpt.com).

It wraps the official Temporal SDK, version `1.24.0` in our repository, and currently provides client connections and native worker lifecycle management.

So we are not starting entirely from zero. The skeleton is heading in the correct direction, although I see some restrictions in that Temporal wrapper which we should revisit.

## **2. How the industry actually handles workers**

The most important principle is **delegation of responsibility to the infrastructure that already implements it.**

| Responsibility                        | Proper owner                    |
| ------------------------------------- | ------------------------------- |
| Starting and restarting containers    | Kubernetes                      |
| Choosing what the process runs        | Worker application              |
| Polling and receiving work            | Transport SDK                   |
| Distributing work between replicas    | Temporal / RabbitMQ / Kafka     |
| Local concurrency and backpressure    | SDK + application configuration |
| Acknowledgements and offset commits   | Transport-specific integration  |
| Business retry policy                 | Workload owner                  |
| Executing business operations         | Domain packages                 |
| Preventing duplicate business effects | Domain packages + persistence   |
| Graceful process shutdown             | Worker app + SDK                |
| Adding or removing replicas           | Kubernetes / autoscaler         |

Notice how little custom infrastructure remains after assigning these responsibilities properly.

### **The three transports are fundamentally different**

**Temporal**

Durable workflow execution, orchestration, timers, activities and retries.

Example: generating a story turn through several recoverable stages.

**RabbitMQ**

Message routing, queued delivery, competing consumers and acknowledgements.

Example: background notification delivery.

**Kafka**

Persistent partitioned event streams, consumer groups, offsets and replay.

Example: processing product events for analytics.

Temporal already provides native task slots and resource-based worker tuning. RabbitMQ already provides bounded prefetch and acknowledgement-based delivery. Kafka already provides consumer-group partition assignment and committed offsets.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+2



We should **never** attempt to flatten all three into some universal `Job`, `JobQueue`, `JobReceipt`, `ExecutionEnvelope` and `SettlementCoordinator` abstraction.

That is exactly how an innocent worker becomes a 15,000-line homemade distributed systems framework.

## **3. One application, many worker roles**

This is where I particularly agree with your vision.

We should distinguish four separate concepts.

| Concept     | Meaning                                                      |
| ----------- | ------------------------------------------------------------ |
| Application | `apps/worker`, our executable code                           |
| Image       | The packaged worker application                              |
| Deployment  | A configured worker role with its own resources and replicas |
| Pod         | One running instance of that deployment                      |

We should not create a new application every time we introduce a new type of background work.

### **Initial deployment**

Three application pods. One general-purpose worker role.

### **Possible future deployment**

Illustrative future roles and replica counts, not a deployment proposal for today.

Every role can have its own CPU, memory, credentials, concurrency limits, connections and replica count.

Technically, Temporal workers poll **explicitly named task queues**, not everything happening in a Temporal namespace. Initially, we can route all our workloads to one general queue. Later, we can split routing as workload characteristics demand it. Compatible workers polling the same queue must support the work routed to them.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+2



This gives us horizontal scalability without prematurely fragmenting the application.

## **4. How does the worker receive the business logic?**

This is a solved problem in software engineering: **dependency injection and explicit composition.**

You absolutely should not implement storyteller activities inside the worker application. But importing and registering them there is perfectly legitimate.

Consider this illustrative future package structure.

&#x20;**packages/domain/storyteller/**

&#x20;`services/`&#x20;

Business operations



&#x20;`workflows/`&#x20;

Durable orchestration



&#x20;`activities/`&#x20;

Temporal bindings



&#x20;`repositories/`&#x20;

Persistence



&#x20;**apps/worker/**

&#x20;`bootstrap.ts`&#x20;

Process lifecycle



&#x20;`roles/`

&#x20;`general.ts`&#x20;

Initial composition



storyteller.ts

Future role

A role is simply a composition function. It constructs the required dependencies and registers the appropriate functions with the SDK.

For example, conceptually:

```
const worker = await Worker.create({
  connection,
  namespace: config.namespace,
  taskQueue: config.taskQueue,
  workflowsPath: workflowEntrypoint,
  activities: {
    ...createStoryActivities({ db, models }),
    ...createDocumentActivities({ db, storage }),
  },
  maxConcurrentActivityTaskExecutions: 8,
});

await worker.run();
```

This is essentially the native Temporal API. Nothing particularly exotic about it.

Temporal's workflow bundle must contain deterministic workflow code, separately from activity implementations that access PostgreSQL, providers, the filesystem or other external systems.

The role configuration selects a known, compiled composition:

```
env:
  - name: WORKER_ROLE
    value: general

  - name: TEMPORAL_TASK_QUEUE
    value: offscreen-general

  - name: TEMPORAL_MAX_CONCURRENT_ACTIVITIES
    value: "8"
```

These are illustrative variable names and settings.

**Kubernetes selects the role. TypeScript defines the role. The SDK executes the role.**

I would explicitly avoid dynamic module discovery, loading arbitrary function names from environment variables, reflection-based registration or a custom plugin marketplace.

Explicit imports are boring, readable, type-safe and easy to debug. Precisely what we want.

## **5. Workload and resource management**

There are actually three different problems hiding inside what you describe as managing its own workload.

**Concurrency**

How many jobs can this pod work on simultaneously?

**Rate limiting**

How quickly may this pod start work?

**Scaling**

How many pods should exist?

These should remain separate.

### **A. Concurrency and backpressure**

Imagine we configure the worker to execute eight activities simultaneously.

### **Worker capacity simulator**

Simplified model with homogeneous tasks and no external bottleneck.

Slots per pod

4816

Worker replicas

### **1**

Available tasks

### **20**

Worker pods

Pod 1

Executing

Available slot

Executing

# **8**

Waiting upstream

# **12**

Utilization

# **100%**

When the slots are occupied, excess work should generally remain in the upstream system, rather than accumulate in some unbounded in-memory array inside our worker.

| Transport | Native mechanism to use                              |
| --------- | ---------------------------------------------------- |
| Temporal  | Activity/workflow task slots, worker tuners          |
| RabbitMQ  | Prefetch, bounded handler concurrency                |
| Kafka     | Partition concurrency, bounded batches, pause/resume |

Temporal even has resource-based slot suppliers that adjust task admission based on resource utilization. We should evaluate those before ever considering a custom adaptive concurrency algorithm.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+1



For the beginning, I'd use conservative fixed concurrency limits. Especially considering that your entire local development environment needs to fit alongside everything else in WSL.

### **B. Rate limits and external resources**

Eight concurrent activities might be perfectly fine for document reads, but catastrophic if each activity initiates several expensive AI requests.

Different constraints need different owners.

| Constraint                   | Enforcement                          |
| ---------------------------- | ------------------------------------ |
| Pod memory and CPU           | Kubernetes                           |
| In-flight activities         | Temporal SDK                         |
| PostgreSQL connections       | Database connection pool             |
| Provider requests per second | Provider integration                 |
| Customer spending limits     | Commerce/business logic              |
| Cross-pod shared quotas      | Distributed enforcement, when needed |

A universal worker resource manager cannot understand all those constraints better than their actual owners.

### **C. Scaling replicas**

The worker should **not** create more worker pods when it becomes busy.

Kubernetes already provides horizontal autoscaling. KEDA provides workload-based scalers for Temporal task queues, RabbitMQ and Kafka.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+1



We can start with one manually configured replica. Autoscaling is a future infrastructure enhancement, not something we need to program inside `apps/worker`.

## **6. The really important part: failures and recovery**

This is where we should invest our engineering effort.

Not in abstract interfaces. Not in elaborate class hierarchies. In understanding what actually happens when things break.

| Failure                                     | Expected recovery                                        |
| ------------------------------------------- | -------------------------------------------------------- |
| Activity throws an error                    | Temporal applies its configured retry policy             |
| RabbitMQ consumer crashes before ACK        | Unacknowledged message is eligible for redelivery        |
| Kafka consumer crashes before offset commit | Records may be replayed                                  |
| Pod crashes completely                      | Kubernetes restarts or replaces it                       |
| PostgreSQL is unavailable                   | Operation fails safely or retries under its policy       |
| Provider is slow                            | Operation timeout and cancellation                       |
| Message is permanently invalid              | Transport-specific terminal failure or quarantine policy |
| Worker runs out of memory                   | Pod terminates; durable work remains recoverable         |
| Deployment is updated                       | Graceful drain followed by termination                   |

Temporal detects lost activity attempts through timeouts and heartbeats. RabbitMQ automatically requeues unacknowledged deliveries when their connection or channel closes. Kafka resumes consumption using the group's committed offsets.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+2



But there is one particularly nasty case that none of them can magically solve for us.

### **The crash-after-commit problem**

The worker can execute the same operation more than once even when the underlying transport behaves correctly.

Only the business operation knows what duplication means. Saving the same document version twice, charging twice, or paying for an AI inference twice have very different consequences.

That's why **idempotency belongs primarily to the operation owner**, not a generic worker engine.

We will need to design transaction boundaries and stable operation identities carefully as we rebuild our domains. External effects may also require provider-supported idempotency keys and reconciliation of ambiguous outcomes.

Temporal gives us durable execution. It does not give us magical exactly-once execution of arbitrary external side effects.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+1



## **7. Does the worker need PostgreSQL or Redis tables of its own?**

My answer for now is **no.**

**PostgreSQL**

Use it when an operation needs durable business state, transactionality, idempotency or an outbox/inbox.

The relevant domain or platform package owns those tables.

**Redis**

Use it for actual caching, distributed rate limits or other justified shared coordination.

Not as a second task scheduler layered over Temporal.

**Temporal / RabbitMQ / Kafka**

Own their respective execution histories, queued deliveries or consumer positions.

No duplicate application-level bookkeeping merely to mirror their state.

A worker process should generally be disposable. It may have live connections, caches and in-flight work, but it should not be the sole authority over anything that must survive its destruction.

This is why we use durable infrastructure in the first place.

## **8. The worker's own lifecycle**

This is a legitimate application responsibility and probably the first area worth developing.

The app should own the process lifecycle, while SDKs own their respective consumer lifecycles.

Graceful shutdown must follow a particular order:

1. Report that the worker is no longer ready.
2. Explicitly stop accepting new work through the SDK.
3. Allow in-flight operations to finish within a bounded deadline.
4. Cooperatively cancel remaining work where appropriate.
5. Close transport connections and business dependencies after execution has stopped.
6. Exit.

Importantly, making a Kubernetes readiness probe return `503` does **not** stop Temporal polling or RabbitMQ consumption. The application must explicitly initiate transport shutdown.

Similarly, we should not use liveness probes to restart every worker whenever PostgreSQL or Temporal briefly becomes unavailable. That can turn an infrastructure outage into a cluster-wide restart storm.

Our existing worker already has a 90-second startup deadline and a 35-second shutdown deadline. Those need to be reconciled with SDK shutdown settings and Kubernetes' termination grace period before real workloads are activated. Kubernetes ultimately has the authority to forcibly terminate a pod.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+2



## **9. What packages should we have?**

I would use the package organization that already exists, rather than introduce another architectural layer.

&#x20;**apps/**

&#x20;`api/`

&#x20;`web/`

&#x20;`worker/`

Composition and process lifecycle



&#x20;**packages/**

&#x20;`foundation/`

&#x20;`temporal-runtime/`

Existing



rabbitmq/

When needed

kafka/

When needed

&#x20;`db/`

&#x20;`cache/`

&#x20;`runtime-logging/`

&#x20;Other existing foundations

&#x20;`domain/`

Future domain packages

&#x20;`ai/`

&#x20;`commerce/`

&#x20;`platform/`

Each transport library should be a relatively thin integration with a mainstream SDK, centralizing genuine reusable connection, configuration and lifecycle concerns.

There is no requirement for those packages to implement the same interface.

In fact, I would allow the worker application to deal directly with native Temporal options, RabbitMQ channel options and Kafka consumer options. There is nothing wrong with the composition root knowing which technologies it is assembling.

### **What I would explicitly refuse to build**

Universal job execution engine

Custom distributed task scheduler

Worker registry backed by PostgreSQL

Redis-based worker heartbeat system

Generic acknowledgement protocol

Automatic domain module discovery

Custom pod autoscaler

Common retry engine for every transport

Speculative worker-core / worker-framework package

Unless some future, concrete requirement demonstrates that a particular mechanism is indispensable, none of these needs to exist.

## **10. What I noticed in our existing Temporal package**

After inspecting [`host.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/0d5fa1ea7c8f9e32a92dfbb5e4c387007552d695/packages/foundation/temporal-runtime/src/host.ts?utm_source=chatgpt.com), I have several concerns worth investigating before integrating it.

| Current behavior                                   | Assessment                                           |
| -------------------------------------------------- | ---------------------------------------------------- |
| Uses official Temporal SDK                         | Keep                                                 |
| Separates client-only imports from worker imports  | Keep                                                 |
| Explicit connection ownership                      | Keep                                                 |
| At most one native Worker per host                 | Fine as a local ownership boundary                   |
| Always acquires both native and client connections | Questionable when only execution is needed           |
| Requires exactly one workflow path or bundle       | Too restrictive for activity-only workers            |
| Custom worker generation/state machinery           | Review for unnecessary duplication of SDK behavior   |
| Namespace verification helper                      | Preserve legitimate environment isolation safeguards |

The restriction around workflow registration is particularly relevant to your vision.

An inference worker might eventually execute only activities, without hosting workflows at all. The SDK supports that architecture, but our current wrapper's validation prevents it.

So I would review and potentially simplify this package before we wire it into our application. I would not automatically demolish it or discard meaningful connection-cleanup safeguards.

## **11. How I would approach development**

Let's build it in small, understandable increments, each of which demonstrates something real.

### **Worker development roadmap**

Proposed

1. **Review the existing Temporal foundation**

   Understand exactly what the SDK already guarantees. Simplify unnecessary wrappers and establish correct connection ownership.

   Outcome: a trustworthy Temporal integration.
2. **Worker configuration and composition**

   Introduce one explicitly configured role and make process lifecycle capable of hosting real workloads.

   Outcome: a role-selectable executable, not a generic framework.
3. **First native Temporal workload**

   Use a small, provider-free test workflow and activity. Verify execution, bounded concurrency and clean shutdown.

   Outcome: real end-to-end execution.
4. **Reconcile Kubernetes deployment**

   Correct image entrypoints, resources, environment configuration and termination budgets.

   Outcome: a functioning worker pod.
5. **Failure and recovery testing**

   Kill the worker during execution, restart it, test retry behavior, duplicate effects and transport outages.

   Outcome: demonstrated recovery, not merely unit-tested promises.
6. **Introduce actual domain workloads**

   Develop real functionality slowly, registering it through explicit composition.

   Outcome: the worker becomes useful to the product.

RabbitMQ and Kafka support can be developed independently when we have their first real use cases. We should preserve the architectural freedom to introduce them, without paying their implementation and maintenance costs today.

## **12. Recommended engineering decisions**

| Decision                            | Recommendation                         |
| ----------------------------------- | -------------------------------------- |
| Number of worker applications       | **One**                                |
| Number of possible deployment roles | Multiple                               |
| Initial active role                 | General                                |
| Initial transport                   | Temporal                               |
| Workload registration               | Explicit, typed composition            |
| Concurrency                         | Native SDK mechanisms                  |
| Retry and delivery semantics        | Transport-specific                     |
| Business execution                  | Owning packages                        |
| Worker-owned database tables        | None initially                         |
| Worker-owned Redis coordination     | None initially                         |
| Autoscaling                         | External infrastructure when justified |
| Universal execution abstraction     | No                                     |

**Verification limits:** I inspected the published repository, not your local uncommitted changes. I also found that the worker README explicitly documents obsolete release and development entrypoints that still need reconciliation. I have not modified any repository files, executed native tests or completed a formal design review. The proposed roles, settings and future folder names are architectural suggestions, not existing implementations.

## **Where I think we should go next**

Before touching `apps/worker`, I would do a focused engineering review of `packages/foundation/temporal-runtime`.

We should understand every responsibility that package currently implements, compare it against the native SDK, and determine what genuinely deserves to remain.

Then we develop the worker around that foundation.

The ultimate measure of success is not how sophisticated our worker architecture looks. It is whether, six months from now, we can add a new worker role in a small composition file, deploy it through Kubernetes, and understand exactly what happens when someone pulls the plug.

That's the kind of boring, dependable engineering we want.