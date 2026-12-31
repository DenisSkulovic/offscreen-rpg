# NestJS application | the app and its tests

**Owns:** what a NestJS app holds and must not hold, and which test each of its kinds of file has. **Does not own:** how server code of a capability is written ([server](stack-server.md)).

## `apps/api` | a conventional NestJS foundation

The principle is [P1](../../../docs/architecture/solution-strategy.md#p1-applications-are-composition-roots); this section is its code-level shape.

**The app owns:** `main.ts` (bootstrap and nothing else), `app.module.ts` (composition root), `host/` (the process's life and connections), `observation/` (request logs, metrics and traces), validated `config/`, `health/` (Terminus-style liveness/readiness/startup), HTTP cross-cutting in `http/` (guards, filters, pipes, middleware), per-capability **Nest modules** with controllers and request/response DTOs and mappers, graceful shutdown hooks.

**A controller reads as authorize → parse → delegate → map result.** It never contains business rules, SQL, transaction control, retries or provider calls. It calls an injected package service and maps the outcome to HTTP.

**Forbidden in `apps/api`:** domain services, repositories, Drizzle table definitions or queries, workflow or activity implementations, provider SDK calls, billing/usage/entitlement logic, a second DI container or service locator, reflection-based or dynamic module discovery, custom decorators that re-implement Nest features, hand-rolled validation where `zod`/Nest pipes already apply, API-local database pools, and any capability another process (worker, CLI) could not reuse without importing the app.

**Use Nest properly:** modules per capability (capability first, technical type second), constructor DI, `ConfigModule`-style validated configuration, standard lifecycle hooks, standard exception filters, standard health checks. Package capabilities are bound into Nest through thin providers; Nest decorators do not leak into domain packages.

## Checklist

Any "no" is a finding.

- Does a controller only authorize → parse → delegate → map?

## Tests by kind of file

**`apps/api`** adds Nest's kinds:

- **`*.controller.ts`, `*.guard.ts`, `*.filter.ts`, `*.middleware.ts`:** its own `*.spec.ts` beside it, always. Created with a stubbed package service, it proves what is called, and which status and body each answer becomes.
- **Routing, validation pipes, guards and filters working together:** `test/integration/`, requests to the assembled application.
- **Every other file with logic** (`host/`, `config/`, `http/`, `observation/`): its own `*.spec.ts` beside it.
- **`*.module.ts`, `*.providers.ts`, `*.types.ts`, `index.ts`, and what starts the process** (`main.ts`, `*-main.ts`, `app.ts`, `start-*.ts`): none of their own; an integration test that starts the application covers them.
