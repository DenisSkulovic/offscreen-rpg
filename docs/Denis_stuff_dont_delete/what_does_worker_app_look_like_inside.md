# **Anatomy of a production worker application**

The architecture you're describing is a legitimate and widely used production pattern. The key distinction is between **what an application can execute, what a particular process is configured to execute, and how that process is deployed.**

A well-designed worker application is primarily a **composition root and execution host**. It assembles dependencies, connects to messaging infrastructure, registers handlers, executes work and manages its process lifecycle.

It should not be where the business itself is implemented.

Conceptual dependency direction. Domains are vertically encapsulated business modules, not one enormous global services layer.

The API and worker are different entry points into the business system. Neither should own all its business logic.

And importantly, **one worker application in the repository does not necessarily mean one type of worker in Kubernetes.** You can have multiple independently configured, scaled and deployed worker fleets originating from the same application.

## **1. What a worker actually is**

Think of the API and worker as siblings.

## **&#x20;API application**

Request-driven process

HTTP request

Controller

Business use case

HTTP response

## **&#x20;Worker application**

Task-driven process

Message / task

Handler

Business use case

Completion / ACK

They have remarkably similar architectural responsibilities.

| API                 | Worker                            |
| ------------------- | --------------------------------- |
| HTTP server         | Consumer or task poller           |
| Routes              | Handler registrations             |
| Controllers         | Consumers, processors, activities |
| Request validation  | Message validation                |
| Request context     | Task execution context            |
| HTTP response       | Acknowledgement or task result    |
| Connection draining | Task draining                     |
| Business modules    | Business modules                  |

A worker doesn't necessarily need Express, Fastify or even an HTTP listener. NestJS, for example, explicitly supports standalone application contexts without network listeners.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.nestjs.com\&sz=32)

NestJS - A progressive Node.js framework+1



## **2. What the monorepo could look like**

Here is a deliberately realistic, moderately mature TypeScript monorepo. The domain names are illustrative.

repository/

&#x20;**apps/**

&#x20;web/

&#x20;api/

worker/

&#x20;admin/

&#x20;**packages/**

&#x20;domain/

campaign/story/library/billing/notifications/

&#x20;platform/

process-runtime/observability/health/

&#x20;foundation/

database/messaging/temporal/logging/object-storage/

&#x20;ai/

agents/inference/

&#x20;**infra/**

helm/environments/

&#x20;package.json

&#x20;pnpm-workspace.yaml

&#x20;turbo.json

The important thing is that `packages/domain/story` is itself an encapsulated module. It can contain its own models, use cases, persistence interfaces, implementations, workflow definitions and tests.

You are not building one gigantic horizontal layer of controllers, another of services and another of repositories.

The applications assemble independently owned capabilities.

## **3. Inside the worker application**

This is the part I think you're most interested in.

For an established application consuming multiple types of asynchronous work, I would expect something resembling this:

&#x20;**apps/worker/**

&#x20;**src/**

main.ts

Entry point

bootstrap.ts

Startup

&#x20;**config/**

env.ts

worker-config.ts

&#x20;**composition/**

dependencies.ts

modules.ts

&#x20;**roles/**

story.ts

inference.ts

notifications.ts

billing.ts

&#x20;**consumers/**

queue/

send-email.tsindex-document.ts

events/

campaign-created.tspayment-completed.ts

&#x20;**temporal/**

create-worker.ts

activities.ts

workflows.ts

&#x20;**lifecycle/**

shutdown.ts

&#x20;**health/**

server.ts

readiness.ts

&#x20;**test/**

bootstrap.test.tsshutdown.test.tsconsumers/integration/

Dockerfile

package.json

tsconfig.json

.env.example

README.md

This is a representative structure, not a mandatory template. A small worker might need only four or five source files. I would not create these directories before they have something meaningful to contain.

### **Responsibilities**

| Location       | Responsibility                                  |
| -------------- | ----------------------------------------------- |
| `main.ts`      | Executable entry point                          |
| `bootstrap.ts` | Assemble and start the application              |
| `config/`      | Validate environment and runtime configuration  |
| `composition/` | Instantiate and connect domain modules          |
| `roles/`       | Select what the process runs                    |
| `consumers/`   | Receive, validate and dispatch messages         |
| `temporal/`    | Register workflows and activities with Temporal |
| `lifecycle/`   | Coordinate application-specific shutdown        |
| `health/`      | Expose operational health information           |
| `test/`        | Verify wiring, delivery and lifecycle behavior  |

Notice what is missing: a gigantic `services/`, `repositories/`, `entities/` or `business-logic/` directory.

Those responsibilities already belong elsewhere.

## **4. What replaces API endpoints?**

The worker still has entry points. They simply aren't HTTP endpoints.

**API**

**Worker**

POST /documents

index-document

POST /emails

send-email

POST /campaigns

campaign.created

POST /scenes

generateSceneWorkflow

Illustrative comparison of synchronous and asynchronous entry points.

Different messaging technologies express these entry points differently.

| Technology     | Address of incoming work            | Handler terminology        |
| -------------- | ----------------------------------- | -------------------------- |
| RabbitMQ       | Queue, exchange and routing key     | Consumer                   |
| BullMQ         | Queue and job name                  | Processor                  |
| Kafka          | Topic and consumer group            | Consumer / message handler |
| Google Pub/Sub | Subscription                        | Subscriber                 |
| Temporal       | Task queue and registered task type | Workflow / activity        |

The consumer or processor is essentially the asynchronous equivalent of a controller.

### **Example: an email handler**

```
// apps/worker/src/consumers/queue/send-email.ts

import { SendEmailJobSchema } from "@repo/notifications";

export function createSendEmailHandler(notifications) {
    return async (job) => {
        const input = SendEmailJobSchema.parse(job.data);

        return notifications.sendEmail(input);
    };
}
```

The handler knows about the delivery mechanism and input contract. It delegates the actual business operation.

The notifications domain owns email policies, preferences, templates, delivery history, duplicate protection and other business decisions. The queue SDK normally manages task acquisition and completion according to its own semantics.

### **Where should the message contracts live?**

Usually alongside the capability that owns them, or in a dedicated public contracts package when there is a genuine dependency boundary.

```
packages/domain/notifications/
└── src/
    ├── contracts/
    │   └── send-email-job.ts
    ├── application/
    │   └── send-email.ts
    ├── domain/
    ├── infrastructure/
    └── index.ts
```

Both the producer and consumer can import the same message schema without the API importing the worker application.

That is a healthy dependency boundary.

## **5. One worker application, multiple worker fleets**

This is where your intuition about Kubernetes is particularly useful.

You can separate these five things:

**Source application**

apps/worker

**Build artifact**

worker:1.4.0

**Runtime role**

story / inference / billing

**Deployment**

Independent Kubernetes workload

**Replica**

Individual running Pod

You can build one image from `apps/worker` and instantiate it with different roles.

All three deployments run the same application image. But they initialize different capabilities.

This isn't a hypothetical enterprise pattern. **GitLab does essentially this with its Sidekiq Helm chart**, allowing separate deployments to process different queues with their own scaling and configuration. Sentry's self-hosted configuration also runs the same application image with different consumer and worker commands.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.gitlab.com\&sz=32)

GitLab Docs+1



### **How roles are implemented in code**

The simplest way is an explicit selection at startup.

```
// apps/worker/src/main.ts

import { loadConfig } from "./config/env";

async function main() {
    const config = loadConfig();

    switch (config.role) {
        case "story":
            return (await import("./roles/story")).run(config);

        case "inference":
            return (await import("./roles/inference")).run(config);

        case "notifications":
            return (await import("./roles/notifications")).run(config);

        default:
            throw new Error("Unsupported worker role");
    }
}
```

This is simplified to demonstrate the mechanism. Error handling and lifecycle coordination would also be necessary.

The `story` role initializes the story dependencies and starts Temporal polling. The `notifications` role initializes notification dependencies and starts the relevant message consumers.

No arbitrary plugin discovery. No recursive registration engine. No custom worker orchestration framework.

Just explicit code.

## **6. What Kubernetes controls**

Kubernetes doesn't know what a story, an email or an inference task is. It launches a container with the configuration you give it.

An abbreviated deployment definition might look like this:

```
apiVersion: apps/v1
kind: Deployment
metadata:
  name: worker-story

spec:
  replicas: 2

  selector:
    matchLabels:
      app: worker-story

  template:
    metadata:
      labels:
        app: worker-story

    spec:
      terminationGracePeriodSeconds: 60

      containers:
        - name: worker
          image: registry.example.com/worker:1.4.0

          env:
            - name: WORKER_ROLE
              value: story

            - name: TEMPORAL_TASK_QUEUE
              value: story

          resources:
            requests:
              cpu: 250m
              memory: 256Mi

            limits:
              memory: 512Mi
```

Another deployment uses the same image but sets `WORKER_ROLE=inference`, with different resource allocations and scaling rules.

In Helm, you can parameterize a common worker deployment template instead of duplicating the entire YAML definition.

&#x20;**infra/helm/**

&#x20;worker/

Chart.yaml

values.yaml

&#x20;templates/

deployment.yamlscaled-object.yamlservice-account.yamlnetwork-policy.yaml

&#x20;environments/

development.yamlproduction.yaml

This gives you reusable deployment infrastructure without requiring a generic, overly abstract application.

## **7. Why separating worker fleets matters**

Different workloads have radically different operational characteristics.

Consider a game application with AI-generated scenes, notifications and billing.

| Characteristic    | Story           | AI inference       | Notifications    | Billing                |
| ----------------- | --------------- | ------------------ | ---------------- | ---------------------- |
| Work duration     | Variable        | Seconds to minutes | Usually short    | Usually short          |
| Main bottleneck   | Orchestration   | Provider latency   | Network I/O      | Database / correctness |
| Scaling signal    | Task backlog    | Backlog and quotas | Queue depth      | Queue depth            |
| Concurrency       | Moderate        | Rate-limited       | Potentially high | Carefully bounded      |
| Credentials       | Story resources | AI provider        | Email provider   | Payment provider       |
| Failure isolation | Important       | High               | Moderate         | High                   |

These are illustrative workload characteristics, not measured requirements.

Imagine all four run in an identical, indiscriminate worker fleet. Suddenly, thousands of AI requests enter the system.

### **Scenario A: Shared execution capacity**

Worker capacity

Saturated

AI inference

Unrelated workloads may wait behind the AI surge if they share constrained resources.

### **Scenario B: Independent worker fleets**

Inference

100% utilized

Story

30% utilized

Notifications

20% utilized

Billing

15% utilized

Hypothetical utilization. The inference fleet is saturated, but other workloads retain their own execution capacity.

That is the **bulkhead isolation pattern**.

Even when all the code resides in one repository and ships in one Docker image, separate runtime fleets can have distinct resource budgets and failure boundaries.

Shared databases and external dependencies can still become common bottlenecks, so the isolation is not absolute.

### **Autoscaling**

Kubernetes can use an ordinary Horizontal Pod Autoscaler for CPU, memory or custom metrics. For event-driven workers, there is also **KEDA**, which integrates with RabbitMQ, Kafka, Temporal and many other messaging systems.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://keda.sh\&sz=32)

KEDA+2



### **Interactive worker autoscaling example**

Simplified queue-depth scaling model

Pending tasks

## **180**

Target backlog per replica

10 tasks20 tasks50 tasks

Desired replicas

# **9**

Other worker fleets

# **Unchanged**

Illustrative minimum of 1 replica and maximum of 20. Actual scaling also depends on metric definitions, cooldowns, in-flight work, downstream limits and processing capacity.

Adding more inference pods doesn't necessarily improve throughput if your LLM provider imposes a global rate limit. Scaling must respect downstream capacity.

## **8. Who owns lifecycle management?**

Your other intuition is also correct. Some lifecycle management is shared across applications, while some is worker-specific.

There are three separate owners.

**Kubernetes**

Container creation, scheduling, termination signals, restarts, replicas, probes and resource limits.

**Application runtime**

Signal handling, startup ordering, configuration validation, shutdown deadlines and resource cleanup.

**Worker application and SDKs**

Consumer registration, polling, task draining, acknowledgements, cancellation and messaging-specific cleanup.

Kubernetes manages the lifecycle of the container. Your application manages the lifecycle of the resources and work inside it.

### **Startup**

1. Load and validate configuration.
2. Initialize logging and telemetry.
3. Connect to required infrastructure.
4. Instantiate required domain modules.
5. Register consumers, workflows or activities.
6. Start accepting work.
7. Report readiness.

### **Graceful shutdown**

Suppose Kubernetes is performing a rolling deployment.

If the process exceeds Kubernetes' termination grace period, it can be forcibly killed.

Kubernetes normally sends `SIGTERM`, allows a termination grace period and eventually uses `SIGKILL` if the container doesn't exit.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+1



The application needs to cooperate with that mechanism.

One critical subtlety: **a failing Kubernetes readiness probe does not automatically stop a worker from consuming RabbitMQ, Kafka or Temporal tasks.** It primarily affects Kubernetes traffic routing. The application or SDK must explicitly stop accepting asynchronous work.

### **Should lifecycle code be shared?**

Yes, where the behavior is genuinely shared.

| Responsibility               | Shared?                    |
| ---------------------------- | -------------------------- |
| OS signal registration       | Yes                        |
| Logging initialization       | Yes                        |
| Shutdown deadline utilities  | Yes                        |
| Health HTTP server           | Often                      |
| Telemetry initialization     | Yes                        |
| Database pool implementation | Yes                        |
| HTTP request draining        | API-specific               |
| Consumer draining            | Worker-specific            |
| Temporal shutdown            | Temporal SDK / integration |
| Startup composition          | Application-specific       |

If you use NestJS, much of the generic application lifecycle is already provided by the framework. Temporal and BullMQ also supply their own shutdown mechanisms.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.nestjs.com\&sz=32)

NestJS - A progressive Node.js framework+2



I would investigate those before building `packages/platform/process-runtime`.

A small amount of repeated bootstrap code is substantially better than a giant homegrown universal lifecycle engine.

## **9. Does a worker expose HTTP endpoints?**

Frequently, yes. Just not **business endpoints**.

A worker can run a tiny internal HTTP server for operational purposes.

### **Worker process**

Business interface

**Messaging SDK**

Task polling

Message consumption

Activity execution

Acknowledgements

Operational interface

**HTTP :8081**

GET /livez

GET /readyz

GET /metrics

GET /startupz

No public ingress or business REST API is necessary.

| Endpoint    | Question answered                                 |
| ----------- | ------------------------------------------------- |
| `/livez`    | Is the process functioning, or should it restart? |
| `/readyz`   | Is it initialized and available to perform work?  |
| `/startupz` | Has initialization completed?                     |
| `/metrics`  | How is the application performing?                |

Kubernetes also supports executable, TCP and gRPC probes, so HTTP is not mandatory.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+1



Avoid making liveness depend on every remote service. A temporary database or messaging outage shouldn't necessarily cause every worker to enter an endless restart loop.

## **10. Temporal deserves special treatment**

Temporal workers are a little different from ordinary message consumers because the Temporal SDK provides an execution model of its own.

Temporal lets you separate workflow execution from activity execution, and route tasks to workers through named task queues. This is explicitly supported as a production scaling strategy.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+1



Consider how responsibilities might be distributed.

```
packages/domain/story/
└── src/
    ├── application/
    ├── domain/
    ├── workflows/
    │   └── generate-scene.ts
    ├── activities/
    │   ├── load-campaign.ts
    │   ├── generate-narrative.ts
    │   └── persist-scene.ts
    └── infrastructure/
```

```
apps/worker/src/
├── main.ts
├── roles/
│   ├── story.ts
│   └── inference.ts
└── temporal/
    ├── workflows.ts
    ├── activities.ts
    └── create-worker.ts
```

The domain owns what the workflow does. The application owns how it is registered and executed.

For the TypeScript SDK, you also need a clean workflow import boundary because workflow execution has determinism requirements. Workflows cannot freely import ordinary database clients or networking code. External side effects belong in activities.

A Temporal worker entry point can be very small:

```
import { Worker } from "@temporalio/worker";
import { createStoryActivities } from "@repo/story";

export async function run(config, dependencies) {
    const worker = await Worker.create({
        connection: dependencies.temporal,
        taskQueue: config.taskQueue,
        workflowsPath: require.resolve("../temporal/workflows"),
        activities: createStoryActivities(dependencies),
        shutdownGraceTime: "45s",
    });

    await worker.run();
}
```

The SDK provides the polling and execution machinery. You do not need to implement that yourself.

Temporal's official TypeScript examples even include a monorepo setup that separates the frontend, API, worker, workflows and activities.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub+2



## **11. Where production reliability actually lives**

This is worth distinguishing because a worker app is not inherently reliable just because it has an impressive folder tree.

**Messaging infrastructure**

Durable delivery, redelivery, scheduling, offsets, retry mechanisms.

**Worker and SDK**

Bounded concurrency, graceful shutdown, validation, acknowledgement and execution context.

**Business domain**

Idempotency, transaction integrity, business invariants and side-effect correctness.

**Kubernetes**

Process recovery, replica availability, resource isolation and rolling deployments.

For example, consider this failure sequence:

Worker receives charge-customer job

Payment provider accepts charge

&#x20;Worker crashes before acknowledgement

Another worker receives retried job

**Without idempotency**

Potential double charge

**With idempotency**

Existing charge recognized

Kubernetes can successfully restart the worker. The messaging infrastructure can successfully retry the task. Both systems can behave exactly as designed, and your application can still charge the customer twice.

This is why business correctness belongs inside the domain, not in some supposedly universal worker retry mechanism.

## **12. One generic worker or multiple separate applications?**

There are three legitimate architectural models.

A. Universal worker

worker

Story

Inference

Billing

Every process runs everything.

B. Role-based worker

worker

Story

Inference

Billing

Shared code, separate runtime roles.

C. Separate apps

Story worker

Inference worker

Billing worker

Separate builds and deployments.

| Characteristic       | A. Universal | B. Role-based | C. Separate apps |
| -------------------- | ------------ | ------------- | ---------------- |
| Initial simplicity   | High         | High          | Moderate         |
| Independent scaling  | Poor         | Excellent     | Excellent        |
| Runtime isolation    | Poor         | Good          | Good             |
| Build isolation      | None         | Limited       | Excellent        |
| Independent releases | Poor         | Possible      | Natural          |
| Dependency isolation | Poor         | Limited       | Excellent        |
| Operational overhead | Low          | Moderate      | Higher           |

**Model B is where I would start** for a modular monorepo with a small engineering team.

You get most of the deployment benefits of separate services without immediately multiplying the number of application projects, Dockerfiles and build pipelines.

Model C becomes attractive when a particular worker requires a different runtime, substantially different dependencies, an independently managed release cycle, a stricter security boundary or its own engineering team.

Remember that using an environment variable to activate a role is not a security boundary by itself. Each deployment should receive only the credentials, permissions and network access that it actually requires.

## **13. How I would initially approach Off-screen RPG**

Given your current effort to reclaim ownership and simplify the architecture, I would specifically **not** begin by building the full mature structure shown above.&#x20;

I would begin with something almost boring.

```
apps/worker/
├── src/
│   ├── main.ts
│   ├── config.ts
│   └── temporal/
│       ├── worker.ts
│       ├── workflows.ts
│       └── activities.ts
├── test/
├── Dockerfile
├── package.json
└── tsconfig.json
```

Initially, one worker deployment running the actual story-generation workflow is enough.

Then evolve it as concrete needs arise.

### **1**

**One functional worker**

One workflow, actual activities, configuration and graceful shutdown.

Story worker

### **2**

**Specialized runtime roles**

Introduce when workload characteristics justify independent execution capacity.

Story

Inference

### **3**

**Additional consumers**

Add messaging technologies when actual product requirements demand them.

Story

Inference

Notifications

Billing

### **4**

**Operational maturity**

Autoscaling, specialized resources, failure isolation and independently released applications where justified.

There is no need to implement RabbitMQ, Kafka and Temporal integrations simultaneously merely because an enterprise worker might eventually support them.

This is a conceptual architectural recommendation, not an audit of your current repository. I have not inspected its current worker implementation or verified its compatibility with this structure.

## **14. Production references worth studying**

| Reference                                                                                                                         | What to learn from it                                  |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [GitLab Sidekiq Helm chart](https://docs.gitlab.com/charts/charts/gitlab/sidekiq/?utm_source=chatgpt.com)                         | Multiple worker deployments from common infrastructure |
| [Sentry deployment configuration](https://github.com/getsentry/self-hosted/blob/master/docker-compose.yml?utm_source=chatgpt.com) | Same image, different process roles                    |
| [Temporal TypeScript samples](https://github.com/temporalio/samples-typescript?utm_source=chatgpt.com)                            | Worker composition and monorepo separation             |
| [NestJS standalone applications](https://docs.nestjs.com/standalone-applications?utm_source=chatgpt.com)                          | Application hosting without HTTP                       |
| [Kubernetes pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/?utm_source=chatgpt.com)              | Process lifecycle versus application lifecycle         |
| [KEDA](https://keda.sh/docs/latest/scalers?utm_source=chatgpt.com)                                                                | Event-driven worker autoscaling                        |

The central architectural principle I would retain from all of this is:

**A worker is a deployable execution host, not a business domain and not a messaging framework.**

Its job is to connect existing capabilities to asynchronous entry points and run them responsibly.

You should be able to open `apps/worker`, spend five minutes reading its bootstrap and registration code, and understand exactly what the process does, what it connects to, what work it accepts and how it stops.

The complexity of the business belongs in the business. The complexity of distributed execution should largely belong to mature infrastructure and SDKs.

The worker application itself has every reason to be pleasantly boring.