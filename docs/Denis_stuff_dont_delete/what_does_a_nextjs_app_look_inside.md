Yes. What you're describing is a very legitimate architectural model for a production monorepo: **applications as deployable composition roots, rather than containers for the entire product implementation.**

Your recollection from the cybersecurity company is consistent with that model. However, there is an important distinction between keeping applications lean and extracting absolutely everything into packages. The latter can produce a different kind of architectural mess, with artificial package boundaries and endless indirection.

The useful distinction is this:

| Layer               | Responsibility                                 |
| ------------------- | ---------------------------------------------- |
| `apps/`             | Running, assembling and exposing the system    |
| Domain packages     | Understanding and implementing the business    |
| Feature packages    | Delivering user-facing capabilities            |
| Platform packages   | Providing shared technical capabilities        |
| Foundation packages | Providing general-purpose technical primitives |
| `infra/`            | Deploying and operating the system             |

An application should primarily know **how to run the product**, while the domain should know **what the product does**.

This applies to Next.js applications, HTTP APIs, background workers, scheduled jobs and other independently deployable processes.

In fact, Nx explicitly recommends thin application shells containing entry points, configuration and feature composition, with implementation living in domain-oriented libraries. Turborepo similarly recommends that applications sit at the terminal ends of the package dependency graph.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://nx.dev\&sz=32)

Nx+1



## **1. The mental model of a production monorepo**

DEPLOYABLE APPLICATIONS

**Web**

Next.js

**API**

HTTP server

**Worker**

Background jobs

Import, configure and assemble

PRODUCT CAPABILITIES

Library

Campaigns

Accounts

Storyteller

Billing

Notifications

PLATFORM CAPABILITIES

Authentication

AI / LLM

Database

Job execution

Observability

API clients

TECHNICAL FOUNDATIONS

Cache

Storage

Logging

Messaging

The critical thing here is that the product capabilities are **vertically encapsulated**, rather than horizontally scattered across enormous repositories of controllers, services, repositories and DTOs.

You organize primarily around what the software does, and secondarily around how it does it.

The applications are the places where these capabilities become running software.

## **2. What a lean production Next.js application actually looks like**

Here is a structure I would consider entirely reasonable for a substantial, package-oriented production system.

## **apps/web/**

public/

Static application assets

src/

app/

Next.js routing tree

layout.tsx

Root layout

page.tsx

Landing page entry

error.tsx

Error boundary

not-found.tsx

404 page

(authenticated)/

Protected route group

layout.tsx

Authenticated shell

library/

page.tsx

/library

[documentId]/

page.tsx

/library/:id

campaigns/

page.tsx

/campaigns

api/

HTTP route handlers

health/

route.ts

Health endpoint

components/

App-specific shell components

providers/

Global React providers

server/

Server-side composition

config/

Application configuration

proxy.ts

Request interception

instrumentation.ts

Runtime instrumentation

tests/

App integration and E2E

next.config.ts

Next.js configuration

tsconfig.json

package.json

Dependencies and commands

Dockerfile

Container build

Notice what is deliberately absent:

- Business rules and database repositories.
- Large feature implementations.
- A general-purpose component library.
- AI orchestration logic.
- Billing calculations.
- Domain state machines.
- A homemade Kubernetes lifecycle framework.

Next.js dictates some file conventions, particularly the `app/` routing tree, but is otherwise largely unopinionated about how implementation code is organized. It explicitly supports importing and transpiling local monorepo packages.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub+1



## **3. Where do the actual pages live?**

This is probably the most interesting distinction for you.

**A route and a screen are two different things.**

APPLICATION

## **Route**

URL, route parameters, rendering policy, metadata and access boundary.

FEATURE PACKAGE

## **Screen**

Editor, components, forms, interactions, feature state and data loading.

Imagine a Library feature with five screens. Its package might look like this:

```
packages/features/library/
├── src/
│   ├── screens/
│   │   ├── library-screen.tsx
│   │   ├── document-screen.tsx
│   │   ├── document-editor-screen.tsx
│   │   ├── document-history-screen.tsx
│   │   └── document-create-screen.tsx
│   ├── components/
│   │   ├── document-list/
│   │   ├── document-editor/
│   │   └── version-history/
│   ├── hooks/
│   ├── state/
│   ├── api/
│   └── index.ts
├── tests/
├── package.json
└── tsconfig.json
```

Meanwhile, the Next.js application has actual filesystem routes:

```
apps/web/src/app/(authenticated)/library/
├── page.tsx
├── new/
│   └── page.tsx
└── [documentId]/
    ├── page.tsx
    ├── edit/
    │   └── page.tsx
    └── history/
        └── page.tsx
```

And what does the Next.js page contain?

`apps/web/src/app/(authenticated)/library/page.tsx`

```
import { LibraryScreen } from '@offscreen/library-feature';

export default function Page() {
    return <LibraryScreen />;
}
```

A more involved route:

`apps/web/src/app/(authenticated)/library/[documentId]/page.tsx`

```
import { DocumentScreen } from '@offscreen/library-feature';

export default async function Page({
    params,
}: {
    params: Promise<{ documentId: string }>;
}) {
    const { documentId } = await params;

    return <DocumentScreen documentId={documentId} />;
}
```

That's it. Entirely legitimate architecture.

The screen can contain hundreds or thousands of lines of implementation distributed throughout its feature package. The application simply exposes it through a URL.

The same applies to layouts, route handlers and other framework entry points, although framework-specific configuration generally remains in the application.

## **4. Should frontend components live inside domain packages?**

I would distinguish between **a business domain and its presentation**.

I would not put React components directly alongside core business entities and transactional logic without an explicit separation.

There are two reasonable organizational approaches.

**A. Grouped by package role**

Simple and explicit

```
packages/
├── domain/
│   ├── library/
│   └── campaigns/
├── features/
│   ├── library/
│   └── campaigns/
├── ui/
│   └── design-system/
└── platform/
    └── database/
```

**B. Grouped by business domain**

Stronger domain locality

```
packages/
├── library/
│   ├── core/
│   ├── server/
│   ├── contracts/
│   └── web/
├── campaigns/
│   ├── core/
│   ├── server/
│   └── web/
└── shared/
    └── ui/
```

Both can provide proper encapsulation. The folder hierarchy matters less than the actual dependency boundaries.

For each business capability, you can have:

### **Library domain**

**Web feature**

Screens, editor, hooks, user interactions

Uses API client

**Public contracts**

Request and response schemas, public types

Implemented by server-side capability

**Server implementation**

Use cases, persistence, transactions, authorization

**Domain core**

Entities, invariants, business rules

But don't automatically create four separate packages for every business domain. They can initially be folders inside one cohesive package with appropriate public entry points, splitting when there is a concrete dependency, runtime or ownership reason.

Especially important: the browser must not accidentally import database drivers, secrets or server-only implementations through a barrel export.

## **5. What about the worker application?**

A worker is arguably an even clearer example of a composition root than Next.js.

It is a running process that receives work, invokes product capabilities and reports results.

For example, a Temporal-based worker:

## **apps/agent-worker/**

src/

main.ts

Process entry point

config/

Environment and worker settings

env.ts

Validated configuration

bootstrap/

Runtime assembly

dependencies.ts

Construct dependencies

worker.ts

Create Temporal worker

registration/

Select executable work

activities.ts

Activity registration

workflows.ts

Workflow exports

health/

Operational health endpoints

server.ts

Probe HTTP server

lifecycle/

If custom coordination is needed

shutdown.ts

Graceful resource cleanup

tests/

Composition and lifecycle tests

Dockerfile

Container build

package.json

tsconfig.json

The worker itself may have very little code.

Its startup logic is conceptually something like:

```
async function main() {
    const config = loadConfig();
    const dependencies = await createDependencies(config);

    try {
        const worker = await createWorker({
            config,
            dependencies,
        });

        await worker.run();
    } finally {
        await dependencies.close();
    }
}
```

This is schematic code illustrating responsibilities, not a complete production lifecycle implementation.

The actual workflows and activities would normally live in the packages responsible for the corresponding business capabilities.

For example:

```
packages/domain/storyteller/
└── src/
    ├── generation/
    ├── context/
    ├── workflows/
    └── activities/
```

The worker registers those workflows and activities, configures concurrency and task queues, and runs them. Temporal already implements the machinery for polling task queues and executing workflow and activity tasks.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.temporal.io\&sz=32)

Temporal Documentation+1



You don't need to reinvent a general-purpose job execution engine on top of a job execution engine.

### **How are endpoints presented?**

A worker doesn't necessarily expose business HTTP endpoints at all.

**Next.js application**

HTTP request

**API application**

Starts workflow

**Temporal service**

Task queues and durable execution

Polls tasks / returns results

**Worker pod**

Replicable

REGISTERED WORK

Generate scene

Build context

Persist result

OPERATIONAL HTTP

/health/live

/health/ready

/metrics

Invokes domain functionality

**Product packages**

The worker's business interface is effectively its registered task handlers. Kubernetes health endpoints and metrics are an entirely separate concern.

## **6. Who manages the lifecycle of the Kubernetes pod?**

There are three distinct lifecycle responsibilities, which should not be confused.

| Responsibility                                   | Owner                                      |
| ------------------------------------------------ | ------------------------------------------ |
| Scheduling pods                                  | Kubernetes                                 |
| Creating and restarting containers               | Kubernetes                                 |
| Rolling deployments                              | Kubernetes                                 |
| Sending termination signals                      | Kubernetes                                 |
| Starting the Next.js HTTP server                 | Next.js                                    |
| Starting Temporal task polling                   | Temporal SDK                               |
| Constructing database connections                | Application                                |
| Registering business handlers                    | Application                                |
| Completing or safely interrupting in-flight work | Runtime + application                      |
| Closing owned resources                          | Application                                |
| Durable recovery of interrupted workflows        | Temporal + correct workflow implementation |

Kubernetes manages the container lifecycle and communicates termination to the running process. The application cooperates by shutting down gracefully.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+1



### **Graceful worker lifecycle**

1. **Container starts**

   Kubernetes starts the application process.
2. **Initialize**

   Validate configuration, connect dependencies, register handlers.
3. **Become ready**

   Expose readiness and begin receiving work.
4. **Operate**

   Execute jobs, report metrics, handle failures.
5. **Receive SIGTERM**

   Kubernetes initiates graceful termination.
6. **Drain**

   Stop accepting new work. Finish or safely interrupt existing work within the allowed time.
7. **Close resources and exit**

   Release connections and flush telemetry.

One subtlety: Kubernetes readiness removes an HTTP pod from normal Service traffic, but it does not automatically stop a worker from polling Temporal or another queue. That must be handled through the worker runtime.

### **Should lifecycle management be shared between applications?**

Partially, yes.

| Functionality                              | Shared or local?   |
| ------------------------------------------ | ------------------ |
| Environment variable validation primitives | Shared             |
| Structured logging                         | Shared             |
| OpenTelemetry initialization helpers       | Shared             |
| Health check primitives                    | Potentially shared |
| Generic shutdown helpers                   | Potentially shared |
| Next.js server lifecycle                   | Next.js            |
| Temporal worker lifecycle                  | Temporal SDK       |
| API server lifecycle                       | API framework      |
| Which resources to initialize and close    | Each application   |
| Kubernetes probes and deployment settings  | Infrastructure     |

Next.js already implements server startup and graceful termination. You generally don't need to build a custom server just to run Next.js inside Kubernetes.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://nextjs.org\&sz=32)

Next.js



If three applications genuinely duplicate lifecycle code, a small shared runtime package could be justified.

```
packages/platform/runtime/
├── src/
│   ├── health.ts
│   ├── shutdown.ts
│   └── index.ts
└── tests/
```

But I would not create that package preemptively. Use the existing frameworks first.

## **7. What lives in a lean API application?**

An API has a similar pattern, except its responsibility is exposing business capabilities through HTTP.

```
apps/api/
├── src/
│   ├── main.ts
│   ├── app.ts
│   ├── config/
│   ├── bootstrap/
│   │   └── dependencies.ts
│   ├── routes/
│   │   ├── library.ts
│   │   ├── campaigns.ts
│   │   └── billing.ts
│   ├── middleware/
│   │   ├── authentication.ts
│   │   ├── request-id.ts
│   │   └── error-handler.ts
│   └── health/
├── tests/
├── Dockerfile
└── package.json
```

An API endpoint might conceptually be:

```
router.post('/documents', async (request, response) => {
    const input = createDocumentSchema.parse(request.body);

    const document = await library.createDocument({
        actor: request.user,
        input,
    });

    response.status(201).json(document);
});
```

The application knows HTTP. The library domain knows documents.

The domain operation is responsible for business authorization, invariants, transaction boundaries and persistence. It should not trust that the calling HTTP route has already enforced every business constraint.

You could even move complete routers into the respective domain's server-facing package and simply register them in the API app. That is another legitimate approach.

## **8. Where does Kubernetes infrastructure live?**

Outside the applications, normally.

```
infra/
├── kubernetes/
│   ├── web/
│   ├── api/
│   ├── agent-worker/
│   └── shared/
├── helm/
├── environments/
└── local/
```

This is where you define replica counts, memory limits, CPU requests, secrets injection, probes, networking, termination grace periods and scaling policies.

An application's Dockerfile can live alongside the application or in centralized infrastructure tooling.

The application should generally not need to know whether it is running in Kubernetes, Docker Compose, a VM or directly on your development machine.

## **9. Where should different kinds of code live?**

AllAppsProductTechnical

| Functionality                  | Owner      | Why                              |
| ------------------------------ | ---------- | -------------------------------- |
| URL routing                    | App        | Next.js route convention         |
| Global navigation shell        | App        | Application-specific composition |
| Root providers                 | App        | Runtime configuration            |
| Page metadata                  | App        | Route-specific configuration     |
| Document editor                | Feature    | Business-facing presentation     |
| Campaign screen                | Feature    | Product capability               |
| Feature state and hooks        | Feature    | Feature-owned behavior           |
| Button and dialog              | Shared UI  | Reusable visual primitives       |
| Design tokens                  | Shared UI  | Visual consistency               |
| Business validation            | Domain     | Business invariants              |
| Database transactions          | Domain     | Business operation integrity     |
| Repository implementation      | Domain     | Domain-specific persistence      |
| Workflow definitions           | Domain     | Durable business orchestration   |
| Activity registration          | App        | Worker composition               |
| Database connection primitives | Platform   | Technical capability             |
| LLM provider integration       | Platform   | Technical capability             |
| Structured logger              | Foundation | General technical primitive      |
| Pod replica count              | Infra      | Deployment policy                |
| Memory and CPU limits          | Infra      | Resource allocation              |

## **10. Are serious production applications always this lean?**

No. There are several legitimate approaches.

| Architecture                                    | Advantages                                                                   | Disadvantages                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| Everything inside Next.js                       | Simple navigation, fast initial development                                  | Boundaries can erode as the product grows             |
| Shared technical packages, features inside apps | Good pragmatic compromise                                                    | Feature reuse and isolation are harder                |
| Thin apps, domain and feature packages          | Strong ownership, explicit dependencies, independently testable capabilities | More package configuration and boundaries             |
| Extreme micro-packaging                         | Fine-grained dependency graph                                                | Indirection, fragmentation, architectural bureaucracy |

For example, the open-source production company Dub uses a Turborepo monorepo with a Next.js web application and shared UI and utility packages. It still keeps substantial implementation inside its web application. There isn't one universally adopted enterprise structure.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub+1



The objective is not the minimum possible number of lines inside `apps/`. The objective is **high cohesion, low coupling and obvious ownership**.

## **11. What I would aim for in your project**

Given the cleanup and engineering reset you're undertaking with Off-screen RPG, I think the thin-app model is particularly appropriate.

Conceptually, I would aim for something resembling this:

```
offscreen-rpg/
│
├── apps/
│   ├── web/                 Next.js composition
│   ├── api/                 HTTP composition
│   └── agent-worker/        Temporal composition
│
├── packages/
│   ├── domain/              Business capabilities
│   │   ├── library/
│   │   ├── campaigns/
│   │   └── storyteller/
│   │
│   ├── features/            User-facing capabilities
│   │   ├── library/
│   │   ├── campaigns/
│   │   └── player/
│   │
│   ├── ui/                  Design system
│   ├── ai/                  AI capabilities
│   ├── commerce/            Commercial capabilities
│   ├── platform/            Technical services
│   └── foundation/          Technical primitives
│
├── infra/                   Deployment
├── tools/                   Developer tooling
└── docs/                    Documentation
```

This is an illustrative target architecture, not a review of your current repository or a ratified restructuring proposal. I haven't inspected the current repository for this explanation.

### **How lean should the apps be?**

ILLUSTRATIVE ENGINEERING TARGETS

Approximate distribution of handwritten implementation code, excluding tests, generated files and dependencies. These are judgment-based targets, not industry statistics.

**Next.js web**

15% app / 85% packages

**HTTP API**

15% app / 85% packages

**Background worker**

8% app / 92% packages

Application composition

Package implementation

I wouldn't enforce those percentages. They're intended to communicate the architectural direction.

A healthy worker application might genuinely have only a few hundred lines of handwritten production code, even when the capabilities it executes contain tens of thousands.

A Next.js application might have hundreds of route files, but most of those could be short, readable entry points mounting independently owned features.

The application is not necessarily small in file count. It is small in **responsibility**.

## **12. The architectural rules I would enforce**

- Applications may import packages. Packages must not import applications.
- Domain packages must not depend on Next.js, Express or Kubernetes.
- Frontend features communicate with backend capabilities through explicit contracts.
- Business authorization and invariants belong to the owning business capability.
- Packages expose intentional public interfaces, rather than unrestricted internal imports.
- Framework-specific lifecycle machinery stays with the framework whenever possible.
- Shared abstractions must justify their existence.
- A new folder does not automatically deserve a new package.

The last two are especially important. Excessive abstraction can destroy readability just as effectively as putting everything inside one gigantic application.

**A monorepo is not an architecture. It is a repository arrangement.** You can have an excellent modular system inside one, or a distributed pile of spaghetti with 80 `package.json` files.

What you want is a modular product with explicit business ownership and thin deployable hosts. And yes, your intuition that the applications should be roots onto which independently developed capabilities are assembled is fundamentally sound.