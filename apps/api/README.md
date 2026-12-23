# Offscreen API

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).**

NestJS HTTP host on Express. This application owns routing, authentication guards, request validation, response mapping, runtime composition for story capabilities, and process lifecycle. Business rules, SQL, workflows and provider calls live in domain and platform packages; controllers delegate to those operations.

Binding laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md). Nest conventions for this app: [stack-server.md NestJS section](../../.agents/rules/stack-server.md#nestjs-appsapi).

## Source tree

```text
src/
  main.ts                 # Release entry: startReleaseApi on the process's environment
  start-release-api.ts    # No inspection or staff routes; refuses inspection settings
  dev-main.ts             # Ordinary local entry: start-api plus the inspection routes
  admin-dev-main.ts       # Local entry with .env.admin: inspection plus the staff routes
  start-api.ts            # The one startup: OpenTelemetry first, then ApiHostService
  app.ts                  # createApp() for integration tests and alternate hosts
  app.module.ts           # buildAppModule(): conditional feature registration
  config/                 # env.schema.ts (Zod), env.rules.ts, host TLS
  host/                   # api-host.service.ts (open, listen, drain), process end, connection drain,
                          # database and Redis shutdown hooks, provider tokens, local-inspection.module.ts
    story-runtime/        # the story routes' connections, hints and trace propagation
    local-admin/          # the checks and staff pool of the local staff routes
  health/                 # live/ready probes (global prefix excluded)
  http/                   # request pipeline, middleware, validation pipes; problems/ and limits/
  observation/            # request log, metrics, spans and telemetry options
  modules/
    auth/                 # Better Auth mount, AuthGuard, owner-tag guards, GET /api/me
    stories/              # static stories/home and catalogue before parameterized story routes
    story-play/           # quotes, commands, reads, SSE events (four controllers)
    billing/              # membership routes and the Stripe webhook
    collections/          # document collection previews
    dev-stories/          # development-poc inspection workbench (local entries only)
    admin/                # local staff routes (admin-dev-main.ts only)
```

Public package exports: `@offscreen/api/app` and `@offscreen/api/config`.

## Request flow (example)

`GET /api/stories/home` with a session cookie:

1. Express middleware: a request id (`X-Request-Id`), telemetry, then under `/api` the origin check on mutations and cache headers — see `app.ts` and `http/request-pipeline.module.ts`.
2. The global guards, in order: `AuthGuard` (every route not marked `@Public()`), then `RateLimitGuard` (`http/limits/rate-limit.guard.ts`); then the controller's `OwnerTagGuard`.
3. `Query` / `Param` parsing via `VALIDATE` and package Zod schemas where applicable.
4. Controller calls `STORY_OPERATIONS.readHome` from `@offscreen/story-play/reads` with `{ userId }`.
5. Return value maps directly to JSON; errors become RFC 9457 Problem Details through `ProblemDetailsFilter`. The raw Better Auth mount, which Nest filters do not reach, keeps the SDK's typed responses and renders any other failure with the same `sendProblem`.

Same pattern elsewhere: authorize → parse → delegate to owning package → map refusals or success to HTTP.

## Feature modules

| Module                  | Routes (prefix `/api` unless noted)                                                                                                                                                                                | Registration                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Authentication**      | Exact Better Auth sign-in/callback/sign-out; `GET /me`                                                                                                                                                             | Always                                                                                                                                                                                                                                                                                                                                                                                               |
| **Health**              | `GET /healthz/live`, `GET /healthz/ready`                                                                                                                                                                          | Always                                                                                                                                                                                                                                                                                                                                                                                               |
| **Stories**             | `GET /stories/home`, `GET /stories`, starter catalogue                                                                                                                                                             | When story runtime settings are present (`createApp({ story })`)                                                                                                                                                                                                                                                                                                                                     |
| **Story Play**          | launch quotes, commands, reads, `/:storyId/events` SSE                                                                                                                                                             | Same as Stories                                                                                                                                                                                                                                                                                                                                                                                      |
| **Billing**             | `GET /billing`, `POST /billing/checkout`, `/billing/portal`, `/billing/refresh`; public `POST /billing/webhook` (raw body, Stripe signature)                                                                       | Only when the three Stripe settings are set ([API-75 to API-77](REQUIREMENTS.md)); `@offscreen/billing` owns the operations                                                                                                                                                                                                                                                                          |
| **Collections**         | `GET /collections/...` previews                                                                                                                                                                                    | Always (operations may refuse when data unavailable)                                                                                                                                                                                                                                                                                                                                                 |
| **Developer Workbench** | `GET /dev/capabilities`, `GET /dev/stories/...`                                                                                                                                                                    | Only through `dev-main.ts` or `admin-dev-main.ts` with `OFFSCREEN_DEPLOYMENT=development-poc`. Each user must be listed in `DEV_INSPECTORS` ([local opt-in](../../docs/guides/story-play.md#inspection-panels-optional)). Not in the release image.                                                                                                                                                  |
| **Local Admin**         | `GET /admin/me`, `GET /admin/accounts`, `GET /admin/accounts/:userId`, `GET /admin/accounts/:userId/usage`, `GET /admin/accounts/:userId/usage/spending`, `PUT /admin/accounts/:userId/usage/allowance/:commandId` | Only through `admin-dev-main.ts`, which `scripts/dev.sh api-start` picks when the checkout has `.env.admin`. Startup requires `NODE_ENV=development` and checks that the ordinary pool is an unprivileged `game_runtime`. A second pool (2 connections, `game_admin_allowance`) must match `infra/development/admin-allowance-grants.sql`. Decisions live in `@offscreen/admin`. Not for production. |

Held or synthetic capabilities (synthetic funding, unfunded writer routes, missing Temporal/Redis) are refused at runtime with `503` / domain refusals — not production-qualified merely because routes exist.

## Request telemetry

`host/api-host.service.ts` reports the runtime database pool as `runtime`, and `host/local-admin/local-admin.service.ts` the Admin pool as `admin` once its login is accepted ([pool metrics](../../packages/foundation/observability/README.md)). Both stop with the pool's `close`. In `development` the process also records its query durations.

`observation/request-metrics.middleware.ts` records one duration and one server span for every request, and `observation/request-log.middleware.ts` one terminal log record; `observation/request-outcome.rules.ts` describes the request for all three. `observation/operation-trace.client.ts` adds child spans where a controller or guard wraps a call in `OperationTraceClient.traceOperation`. `observation/span-admission.rules.ts` lets only those two kinds of span leave the process. Spans are made only when `DEPLOYMENT_ENVIRONMENT` is `development`, joined to the request's `traceparent` when Web's server sent one; logs written inside a request then carry its trace ID. [API-47 to API-53](REQUIREMENTS.md#required-behavior) own what is exported.

Two things a trace does not tell you. A child span marked `returned` only came back: a refusal is returned too, and `story.request_attempt_start` returns when a failed start has been left to the reconciler, so it is not proof that a Workflow started. And a known, nonblocking gap: an operation that begins after the request's span has ended gets no span, for example the start request when the client leaves during admission. The command itself runs as it would otherwise.

## Adding an endpoint

1. Find the owning capability module (or add a route to an existing controller in that family).
2. Reuse the canonical Zod schema and package operation from the owning package's `./schemas` and operation exports.
3. Add the HTTP method on the appropriate controller; keep `stories/home` registered before `stories/:storyId`.
4. Bind dependencies through the feature module: operation tables in `<capability>.providers.ts`, runtime bags from `host/` or `createApp({ story })`.
5. Every route needs a session through the global `AuthGuard`; mark a route `@Public()` only if the requirements make it public. Add `OwnerTagGuard` (or the query-tag variant for SSE) for story state, `@StoryWork()` for a route that creates a story or starts Storyteller work, and `VALIDATE` / `VALIDATE_SEMANTIC` as siblings do — see `story-play.controller.ts` and `collections.controller.ts`.
6. Add its method and route template to `ROUTES` in `observation/request-outcome.rules.ts`, to the three lists in the development Collector (`infra/platform/observability/dev/collector.yaml`: metrics, logs, traces) and to `test/integration/request-route.integration.mjs`. A route left out still works; its metrics, request logs and spans just carry no route.
7. To see an operation of the route in its trace, inject `OperationTraceClient` and wrap the call in its `traceOperation`. A new span name also goes into `OPERATION_NAMES` (`observation/operation-trace.types.ts`) and the Collector's list; without that it does not compile or is dropped.
8. Write its cases first. The controller's `*.spec.ts` beside it proves which operation is called, with which actor and input, and what a refusal throws; stub the operation with `test/fixtures/stub.ts`. A request through the assembled application, with its pipes, guards and filters, goes in `test/integration/` and is served with `test/fixtures/in-memory.mjs`. What needs a real listener, process or file goes in `test/host/`. Both folders load `dist/`: build first.

## Running and testing

```bash
pnpm --filter @offscreen/api build
pnpm --filter @offscreen/api typecheck
pnpm test:unit --filter=@offscreen/api                # each file's own spec, nothing real behind it
pnpm test:integration --filter=@offscreen/api         # requests through the application in memory; the real process, listener, TLS pair and local Admin files; the story routes over DB_TEST_ADMIN_URL
```

Development host: `pnpm --filter @offscreen/api dev` (checkout launcher via `scripts/dev.sh api-dev`, which runs `dist/src/dev-main.js`). Database role, TLS and ports are described in the [local development guide](../../docs/guides/fresh-clone-bootstrap.md). Deployment and production configuration are owned by application-deployment and infrastructure docs — not duplicated here.

Integration harness: [`tools/api-integration`](../../tools/api-integration).
