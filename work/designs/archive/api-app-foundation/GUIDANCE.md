# API-D01 | NestJS guidance carried over

**Binding laws now live in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) (owner 2026-12-03); where this file differs, the rule wins. This dossier keeps rationale, sketches and references.** **Standing:** advisory input distilled from [what_does_nestjs_app_look_like_inside_1.md](../../../../docs/Denis_stuff_dont_delete/what_does_nestjs_app_look_like_inside_1.md), plus the API section of the Next.js note. Not ratified. Illustrative, not an audit of `apps/api`. Cross-cutting rules, lifecycle ownership, probes and sizing: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

## What the API app is

An executable entry point, an HTTP transport layer and a composition root, **not** the place where the backend lives. It answers five questions: how the process starts, runs and shuts down; which business capabilities it exposes over HTTP; how requests are authenticated, validated and translated; which domain modules and infrastructure are assembled; how it is configured, monitored and deployed. A worker, CLI or second API must be able to use the same capabilities without importing it.

## Grown-application layout (not a template; create nothing empty)

```text
apps/api/
  src/
    main.ts               almost disappointingly simple: bootstrap().catch(log + exit 1)
    app.module.ts         composition root (config, logging, database, authentication, health, feature modules)
    bootstrap/            bootstrap.ts, configure-http.ts, configure-swagger.ts
    config/               env.schema.ts, app/http config (validated; port from config, not process.env)
    modules/<capability>/ <x>.module.ts, controllers, dto/, mappers/   (capability first, technical type second)
    http/                 guards/ filters/ interceptors/ middleware/ pipes/ decorators/
    health/               health.module.ts, health.controller.ts
  test/                   integration/ e2e/ fixtures/
  Dockerfile, package.json, tsconfig.json, tsconfig.build.json, nest-cli.json
```

`main.ts` holds no business logic, queries, initialization protocols or orchestration framework. `bootstrap.ts` calls `NestFactory.create(AppModule)`, `configureHttp`, `configureSwagger` (exposure per environment policy), `app.enableShutdownHooks()` and listens on `0.0.0.0` with the validated port. `app.module.ts` states "I use these technical capabilities and expose these business capabilities"; a worker has a different composition root over many of the same packages. Nest modules give explicit imports, providers, controllers and exports.

## Controllers

A controller translates an authenticated HTTP request into a domain operation and the result back into HTTP. It does **not** open transactions, evaluate eligibility, generate scenes, calculate costs or call an LLM. Example shape: `@Controller('campaigns') @UseGuards(AuthenticationGuard)`, inject the domain `CampaignService`, take `@CurrentUser()` and a validated DTO, call the domain with `userId` plus input, map the result with a response mapper. The service itself comes from the domain package (`packages/domain/campaigns`), not the API. Illustrative resource shape: `/v1/campaigns`, `/v1/campaigns/:id`, `/v1/campaigns/:id/scenes`, `/scenes/current`, `/scenes/:sceneId/choices`; not final contracts.

**Authorization split:** the API establishes *who* is calling; the business operation enforces *whether* that identity may do it. Otherwise a worker or other transport calling the same operation could bypass the rule. See [AUTHN-D01](../authn/README.md) and [AUTHZ-D01](../../open/authz/README.md).

## Request path (use the built-in lifecycle; do not write a request engine)

Gateway/Ingress/Service → middleware (request id, logging context) → guards (authentication, access) → interceptors (timing, tracing) → pipes (DTO validation and transformation) → controller → domain package (authorization, rules, transactions) → persistence adapter → result back through interceptors. Exception filters handle uncaught errors along the path.

## Startup, health, shutdown

Startup: Kubernetes starts the container → `main.ts` → Nest assembles providers → required resources initialize (configuration, database, telemetry) → HTTP listens → readiness succeeds → traffic arrives. Endpoints: `/health/live`, `/health/ready`, optional `/health/startup`; `@nestjs/terminus` is the official integration. **A temporary PostgreSQL outage is a readiness problem, not a liveness failure** (otherwise all replicas restart together).

Shutdown: Kubernetes updates endpoint state and sends SIGTERM concurrently, so traffic can still arrive; stop accepting work, drain, clean up within the grace period, else SIGKILL. Use `app.enableShutdownHooks()` and Nest hooks `onModuleInit`, `onApplicationBootstrap`, `onModuleDestroy`, `beforeApplicationShutdown`, `onApplicationShutdown`. Resource owners clean up their own resources (database package closes its pool, logging flushes, API stops serving).

Possible shared packages **only once real reuse appears**: a generic Node runtime package (signals for non-Nest processes, shutdown deadlines, telemetry init), and a Nest integration package (health indicators, exception filters, logging). If Nest and mainstream libraries cover ~90%, a handful of integration functions suffices. Do not build a framework on a framework.

## Belongs in the API versus elsewhere

**API:** controllers and routes, HTTP DTOs, response serialization, bootstrap, dependency assembly, HTTP guards and filters, API versioning, Swagger/OpenAPI, CORS and body limits, health endpoints, HTTP integration tests, genuinely transport-specific orchestration or response aggregation. **Elsewhere:** business rules, entities, repositories, business transactions, LLM provider integrations, agent execution, pricing, payments, cache and object-storage implementations, Kubernetes orchestration, domain workflows. Not every service class must leave the API; the distinction is ownership, not filename.

## Recommended growth path (this repo is told to start small)

Minimum: `main.ts`, `app.module.ts`, `bootstrap/bootstrap.ts`, `config/env.schema.ts`, `health/*`, `test/health.e2e-spec.ts`, Dockerfile, tsconfigs. Then: (1) executable skeleton; (2) production runtime: validated config, logging, probes; (3) HTTP infrastructure: authentication, validation, error handling, API documentation; (4) first genuine feature: one domain package, one controller, one operation; (5) incremental expansion; (6) extract proven reuse into packages.

## Open for the design

Keep or replace the existing Better Auth wiring and `modules/auth/*`; versioning and OpenAPI policy; error model; which of the above `http/` building blocks exist at foundation time.

## Appendix: alternatives and sketches retained from the source

- **Non-Nest lean shape (Next.js note §7), for contrast:** `src/{main.ts, app.ts, config/, bootstrap/dependencies.ts, routes/{library,campaigns,billing}.ts, middleware/{authentication,request-id,error-handler}.ts, health/}`; handler: `input = createDocumentSchema.parse(body); document = await library.createDocument({ actor: request.user, input }); respond 201`. "The application knows HTTP. The library domain knows documents." The domain operation owns business authorization, invariants, transaction boundaries and persistence and must not assume the route enforced everything.
- **Routers may live in the domain's server-facing package** and simply be registered by the API app; another legitimate approach to keeping the app thin.
- **Technical capabilities the API composes** (Nest note): authentication, AI/LLMs, commerce, database, cache, object storage, logging, telemetry, messaging. Business domains named: accounts, campaigns, library, storytelling, billing, inventory.
- **Deployment fragment and Helm layout:** see cross-cutting appendix (replicas 3, `terminationGracePeriodSeconds: 30`, probes on `/health/live` and `/health/ready`).
- **Source composition illustration (30–50 endpoints):** controllers/modules 30%, DTOs/mapping 35%, HTTP cross-cutting 20%, bootstrap/config 10%, health 5%; not measured statistics.
