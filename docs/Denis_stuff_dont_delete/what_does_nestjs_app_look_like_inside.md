The architecture you're describing is a **modular, domain-oriented monorepo with independently deployable applications**. In that architecture, the NestJS API application is primarily an executable entry point, an HTTP transport layer and a composition root.

It is not supposed to be the place where your entire backend lives.

A well-designed API application answers five questions:

- How does this process start, run and shut down?
- Which business capabilities does it expose over HTTP?
- How are requests authenticated, validated and translated?
- Which domain modules and infrastructure implementations are assembled?
- How is this particular application configured, monitored and deployed?

The actual business capabilities can exist independently of the API, allowing a worker, another API, a CLI or a scheduled job to use them without importing the API application itself.

# **1. The API's place in a production monorepo**

**Kubernetes / Deployment infrastructure**

Scheduling · scaling · networking · probes · restarts

**NestJS API**

HTTP requests

**Worker**

Background jobs

**CLI / Jobs**

Scheduled tasks

#### **Business domains**

Accounts

Campaigns

Library

Storytelling

Billing

Inventory

Encapsulated business capabilities, rules, operations and persistence boundaries

#### **Technical capabilities**

Authentication

AI / LLMs

Commerce

Database

Cache

Object storage

Logging

Telemetry

Messaging

Conceptual dependency direction. Applications assemble capabilities; packages do not depend on their consuming applications.

A corresponding monorepo could look like this:

```
repository/
├── apps/
│   ├── api/
│   ├── web/
│   ├── worker/
│   └── admin/
│
├── packages/
│   ├── domain/
│   │   ├── accounts/
│   │   ├── campaigns/
│   │   ├── library/
│   │   └── storytelling/
│   ├── ai/
│   ├── commerce/
│   ├── platform/
│   └── foundation/
│
├── infra/
│   ├── helm/
│   └── kubernetes/
│
├── tools/
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

This does not require microservices. You can have genuinely encapsulated domains while deploying them inside a single API process.

Nx itself recommends organizing libraries around business domains rather than merely grouping everything by technical type, and supports enforceable dependency boundaries between projects.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://nx.dev\&sz=32)

Nx+1



# **2. What actually lives inside&#x20;**`apps/api/`**?**

Here is a structure I would be comfortable encountering in a serious production codebase with a reasonably mature monorepo.

```
apps/api/
│
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   │
│   ├── bootstrap/
│   │   ├── bootstrap.ts
│   │   ├── configure-http.ts
│   │   └── configure-swagger.ts
│   │
│   ├── config/
│   │   ├── env.schema.ts
│   │   ├── app.config.ts
│   │   └── http.config.ts
│   │
│   ├── modules/
│   │   ├── accounts/
│   │   │   ├── accounts.module.ts
│   │   │   ├── accounts.controller.ts
│   │   │   └── dto/
│   │   │
│   │   ├── campaigns/
│   │   │   ├── campaigns.module.ts
│   │   │   ├── campaigns.controller.ts
│   │   │   ├── scenes.controller.ts
│   │   │   ├── dto/
│   │   │   └── mappers/
│   │   │
│   │   ├── library/
│   │   ├── storytelling/
│   │   └── billing/
│   │
│   ├── http/
│   │   ├── guards/
│   │   ├── filters/
│   │   ├── interceptors/
│   │   ├── middleware/
│   │   ├── pipes/
│   │   └── decorators/
│   │
│   └── health/
│       ├── health.module.ts
│       └── health.controller.ts
│
├── test/
│   ├── integration/
│   ├── e2e/
│   └── fixtures/
│
├── Dockerfile
├── package.json
├── tsconfig.json
├── tsconfig.build.json
└── nest-cli.json
```

Not every folder needs to exist from day one. This is an example of a grown application, not an instruction to manufacture empty directories.

## **Responsibility breakdown**

**main.ts** · Process entry point

Starts the application.

**app.module.ts** · Composition root

Assembles modules and their dependencies.

**bootstrap/** · Runtime initialization

Configures Nest, HTTP and startup behavior.

**config/** · Application configuration

Environment variables, ports, CORS and runtime settings.

**modules/** · API feature modules

Exposes domain operations over HTTP.

**http/** · HTTP infrastructure

Authentication integration, validation, errors and request processing.

**health/** · Operational endpoints

Liveness, readiness and optionally startup checks.

**test/** · Application verification

Tests the assembled HTTP application.

**Dockerfile** · Packaging

Builds the executable container image.

# **3. Application startup and composition**

## `main.ts`

The entry point should be almost disappointingly simple.

```
import { bootstrap } from './bootstrap/bootstrap';

void bootstrap().catch((error) => {
    console.error('Application startup failed', error);
    process.exit(1);
});
```

It should not contain business logic, database queries, elaborate initialization protocols or a homemade orchestration framework.

## `bootstrap/bootstrap.ts`

This is where you create and configure the running NestJS application.

```
import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module';
import { configureHttp } from './configure-http';
import { configureSwagger } from './configure-swagger';

export async function bootstrap() {
    const app = await NestFactory.create(AppModule);

    configureHttp(app);
    configureSwagger(app);

    app.enableShutdownHooks();

    const port = Number(process.env.PORT ?? 3000);

    await app.listen(port, '0.0.0.0');
}
```

In a real implementation, the port would come from validated configuration, and Swagger exposure would be controlled by environment policy.

## `app.module.ts`

This is the **composition root**. It describes what capabilities this particular application assembles and exposes.

```
@Module({
    imports: [
        ConfigModule,
        LoggingModule,
        DatabaseModule,
        AuthenticationModule,

        HealthModule,

        AccountsModule,
        CampaignsModule,
        LibraryModule,
        StorytellingModule,
        BillingModule,
    ],
})
export class AppModule {}
```

The application is effectively declaring:

> I am the public API. I use these technical capabilities and expose these business capabilities.

A worker would have a different composition root, potentially importing many of the same underlying packages but registering job processors instead of HTTP controllers.

NestJS modules support precisely this kind of encapsulation, with explicit imports, providers, controllers and exports.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.nestjs.com\&sz=32)

NestJS - A progressive Node.js framework+1



# **4. How endpoints should be organized**

I would organize endpoints **by business capability first, technical type second**.

For example, consider the campaigns API:

```
modules/campaigns/
├── campaigns.module.ts
├── campaigns.controller.ts
├── scenes.controller.ts
│
├── dto/
│   ├── create-campaign.dto.ts
│   ├── campaign-response.dto.ts
│   ├── scene-response.dto.ts
│   └── select-option.dto.ts
│
└── mappers/
    ├── campaign.mapper.ts
    └── scene.mapper.ts
```

Its controllers might expose the following HTTP interface:

#### **CampaignsController**

GET

/v1/campaigns

List campaigns

POST

/v1/campaigns

Create campaign

GET

/v1/campaigns/:id

Retrieve campaign

DELETE

/v1/campaigns/:id

Delete campaign

#### **ScenesController**

GET

/v1/campaigns/:id/scenes

List scenes

GET

/v1/campaigns/:id/scenes/current

Retrieve current scene

POST

/v1/campaigns/:id/scenes/:sceneId/choices

Select a narrative option

These are illustrative endpoints, not proposed final contracts.

## **What does a controller actually contain?**

Ideally, something resembling this:

```
@Controller('campaigns')
@UseGuards(AuthenticationGuard)
export class CampaignsController {
    constructor(
        private readonly campaigns: CampaignService,
    ) {}

    @Post()
    async create(
        @CurrentUser() user: AuthenticatedUser,
        @Body() dto: CreateCampaignDto,
    ) {
        const campaign = await this.campaigns.create({
            userId: user.id,
            name: dto.name,
            worldId: dto.worldId,
        });

        return toCampaignResponse(campaign);
    }
}
```

Notice what is **not** happening here.

The controller is not opening a database transaction, evaluating business eligibility, generating a scene, calculating costs or directly calling an LLM.

It translates an authenticated HTTP request into a domain operation and translates the result back into HTTP.

## **Where does&#x20;**`CampaignService`**&#x20;live?**

In this architecture, it comes from the campaigns package, not the API app.

**apps/api/modules/campaigns**

HTTP routes

Request DTOs

Response DTOs

Authentication integration

HTTP response mapping

How clients access campaigns

**packages/domain/campaigns**

Business operations

Campaign state

Business authorization

Persistence and transactions

Domain invariants

How campaigns actually work

Resource-level authorization is particularly important here. The API establishes **who is making the request**, but the business operation must enforce whether that identity is authorized to perform the requested action.

Otherwise, someone invoking the same business operation through a worker or another transport could accidentally bypass an authorization rule.

# **5. What happens when an HTTP request arrives?**

**Client**

POST /v1/campaigns

NETWORK INFRASTRUCTURE

Gateway / Ingress / Service

NESTJS API APPLICATION

Middleware

Request ID, logging context

Guards

Authentication, access checks

Interceptors

Request timing and tracing

Pipes

DTO validation and transformation

Controller

Translate HTTP into business operation

**Campaign domain package**

Authorization · business rules · transactions

**Persistence adapter**

PostgreSQL / other infrastructure

Result → Controller → Interceptors → HTTP response

Exception filters handle uncaught exceptions along the applicable request path.

This follows NestJS's built-in request lifecycle. You do not need to implement your own request execution engine.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.nestjs.com\&sz=32)

NestJS - A progressive Node.js framework



# **6. Kubernetes and application lifecycle**

Your intuition here is correct. There are several distinct lifecycles, and they should not be conflated.

| Lifecycle                                | Owner                                   |
| ---------------------------------------- | --------------------------------------- |
| Pod creation and scheduling              | Kubernetes                              |
| Container restart                        | Kubernetes / kubelet                    |
| Replica scaling                          | Kubernetes                              |
| Node.js process initialization           | Application                             |
| NestJS module initialization             | NestJS                                  |
| Database pool initialization and cleanup | Database integration                    |
| HTTP server startup and shutdown         | NestJS API                              |
| Background job draining                  | Worker application                      |
| Health reporting                         | Application, potentially shared helpers |

**The API shouldn't manage its own Kubernetes Pod.** Kubernetes manages the Pod. The API cooperates with Kubernetes by exposing health information and terminating gracefully.

## **Startup sequence**

1. **Kubernetes starts the container**

   Runs the configured Node.js command.
2. **Node.js executes main.ts**

   Begins application initialization.
3. **NestJS assembles dependencies**

   Constructs modules, providers and controllers.
4. **Required resources initialize**

   Configuration, database, telemetry and other dependencies.
5. **HTTP server begins listening**

   Application can respond to requests and probes.
6. **Readiness probe succeeds**

   Kubernetes permits normal Service traffic to this replica.

## **Health endpoints**

Typically, I would expose two or three operational endpoints.

**GET /health/live**

Is the process alive and responsive?

Repeated failure may cause a container restart.

**GET /health/ready**

Can the application currently accept traffic?

Failure removes the replica from normal Service traffic.

**GET /health/startup** · Optional

Has application initialization completed?

Useful for slow-starting applications.

These are Kubernetes's native probe concepts. NestJS also provides the official `@nestjs/terminus` integration for health checking.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+1



One important production detail: a temporary PostgreSQL outage should not ordinarily fail your liveness probe. Otherwise, all your API replicas might start restarting simultaneously because their shared database is unavailable.

That is a readiness problem, not necessarily a liveness problem.

## **Graceful shutdown**

**Kubernetes initiates termination**

Deployment rollout, scale-down or Pod deletion

**Kubernetes**

Updates terminating endpoint state

**SIGTERM**

Delivered to application process

**Application shutdown behavior**

Stop accepting work · drain requests · clean up resources

**Graceful exit**

Within termination deadline

**Forced termination**

If grace period expires

Kubernetes traffic removal and application shutdown can proceed concurrently. You should not assume that all incoming traffic has ceased the instant SIGTERM arrives.

NestJS already provides lifecycle hooks:

| Hook                          | Purpose                                            |
| ----------------------------- | -------------------------------------------------- |
| `onModuleInit()`              | Initialize a module or provider                    |
| `onApplicationBootstrap()`    | Application-wide initialization                    |
| `onModuleDestroy()`           | Early shutdown work                                |
| `beforeApplicationShutdown()` | Shutdown work before application connections close |
| `onApplicationShutdown()`     | Final shutdown work                                |

They are enabled for process signals through `app.enableShutdownHooks()`. Resource-specific cleanup should use the appropriate hook and account for in-flight work.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://kubernetes.io\&sz=32)

Kubernetes+1



The database package should know how to close its database pool. The logging integration should know how to flush logs. The API should know how to stop serving HTTP.

No single godlike `LifecycleAuthorityOrchestratorService` needs to know everything.

# **7. Should lifecycle management be a shared package?**

**Partially, yes. But I wouldn't rush to create one.**

There is a distinction between generic process behavior, framework-specific behavior and application-specific behavior.

**Shared Node.js runtime**

Potential reusable package

Signal handling for non-Nest processes, shutdown deadlines, common telemetry initialization and genuinely reusable resource utilities.

**NestJS integration**

Potential shared Nest-specific package

Standard logging integration, health indicators, exception filters and framework adapters.

**API**

Application-specific

HTTP listening, request draining, API readiness criteria.

**Worker**

Application-specific

Polling, task admission, job draining, worker readiness criteria.

A possible shared package structure, **once justified by actual reuse**, might be:

```
packages/platform/
├── runtime/
├── observability/
├── authentication/
└── nest/
    ├── health/
    ├── filters/
    └── interceptors/
```

But if NestJS and mainstream libraries already perform 90% of these responsibilities, you may only need a handful of integration functions.

Avoid building a framework on top of a framework just to make the repository look architecturally sophisticated.

# **8. Where does Kubernetes configuration live?**

Outside the TypeScript application.

```
infra/
└── helm/
    └── application/
        ├── Chart.yaml
        ├── values.yaml
        └── templates/
            ├── deployment.yaml
            ├── service.yaml
            ├── ingress.yaml
            ├── hpa.yaml
            └── serviceaccount.yaml
```

The deployment would contain configuration along these lines:

```
spec:
  replicas: 3

  template:
    spec:
      terminationGracePeriodSeconds: 30

      containers:
        - name: api
          image: my-company/api:1.0.0

          ports:
            - containerPort: 3000

          livenessProbe:
            httpGet:
              path: /health/live
              port: 3000

          readinessProbe:
            httpGet:
              path: /health/ready
              port: 3000
```

This is an illustrative fragment, not a complete production manifest.

You can share Helm templates across deployable applications while giving each application its own values, resource limits, health checks and scaling policies.

There are therefore two different kinds of reuse:

| Reuse                                    | Mechanism           |
| ---------------------------------------- | ------------------- |
| Deployment and operational configuration | Helm templates      |
| Executable runtime functionality         | TypeScript packages |

They shouldn't become intertwined.

# **9. What should and should not live inside the API?**

**Belongs in API**

Controllers and routes

HTTP DTOs

Response serialization

Application bootstrap

Dependency assembly

HTTP guards and filters

API versioning

Swagger / OpenAPI

CORS and body limits

Health endpoints

HTTP integration tests

Transport-specific orchestration

**Belongs elsewhere**

Business rules

Domain entities

Database repositories

Business transactions

LLM provider integrations

Agent execution

Pricing calculations

Payment operations

Cache implementations

Object storage implementations

Kubernetes orchestration

Domain workflows

There is one nuance: the API can legitimately have its own application services when it needs transport-specific coordination, response aggregation or HTTP-specific workflows.

Not every service class needs to be banished into a separate package. The distinction is ownership, not the filename.

# **10. How large should the API application be?**

There is no meaningful industry-standard line count. But for a hypothetical application exposing 30–50 endpoints with business logic delegated to packages, I would consider the following a reasonable illustrative distribution.

#### **Example API application source composition**

Estimated allocation, not measured industry statistics

Controllers and feature modules

30%

DTOs and response mapping

35%

HTTP cross-cutting infrastructure

20%

Bootstrap and configuration

10%

Health and operational integration

5%

A production API may have thousands of lines of legitimate transport code, validation and contracts. Thin does not necessarily mean tiny. It means that the application does not own responsibilities that belong to other components.

# **11. Where I would start with your project**

Given your current effort to reclaim the repository and rebuild the domains responsibly, I would actually start with something considerably smaller than the mature structure above.

```
apps/api/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   │
│   ├── bootstrap/
│   │   └── bootstrap.ts
│   │
│   ├── config/
│   │   └── env.schema.ts
│   │
│   └── health/
│       ├── health.module.ts
│       └── health.controller.ts
│
├── test/
│   └── health.e2e-spec.ts
│
├── Dockerfile
├── package.json
├── tsconfig.json
└── tsconfig.build.json
```

Then grow it deliberately.

1. **Executable skeleton**

   NestJS starts, serves HTTP and shuts down.
2. **Production runtime**

   Validated configuration, logging and Kubernetes health probes.
3. **HTTP infrastructure**

   Authentication, request validation, error handling and API documentation.
4. **First genuine feature**

   One domain package, one controller, one working business operation.
5. **Incremental expansion**

   Add capabilities as they are properly engineered.
6. **Extract demonstrated reuse**

   Move common infrastructure into packages when actual duplication justifies it.

I have deliberately presented a reference architecture rather than an audit of your current repository. I haven't inspected its current HEAD or existing API source for this explanation.

## **The fundamental mental model**

**Kubernetes**\
Keeps the application running.

**NestJS application**\
Exposes and assembles business capabilities.

**Domain packages**\
Implement what the product actually does.

**Technical packages**\
Provide the machinery needed to do it.

The beautiful thing about a properly engineered API application is that much of its architecture can be boring. NestJS, Kubernetes and established libraries have already solved most of the generic problems.

Save the intellectual complexity for the product itself. That's where you actually need to invent things.