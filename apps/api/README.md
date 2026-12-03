# Offscreen API

NestJS HTTP host for authentication, identity and health probes. Business rules live in domain packages; this app maps HTTP to those capabilities.

## Boundary laws (binding)

A conventional NestJS foundation: `main.ts` bootstrap, `app.module.ts` composition root, validated config, health, HTTP cross-cutting (guards, filters, interceptors, pipes) and per-capability modules with controllers, DTOs and mappers. A controller reads **authorize → parse → delegate → map result**. Never here: domain services, repositories, tables or queries, workflows/activities, provider calls, billing/usage/entitlement logic, a second DI container, dynamic module discovery, or an API-local database pool. All logic lives in packages that a worker or CLI could reuse without importing this app. Binding laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Structure

```
src/
  main.ts                 # process entry
  bootstrap/bootstrap.ts  # configuration, database, createApp, listen
  app.ts                  # createApp() for integration tests
  app.module.ts           # dynamic root module
  bootstrap/configure-http.ts
  modules/auth/
    auth.ts               # Better Auth instance
    config.ts             # auth configuration
    identity.ts           # IdentityService.requireUser()
    auth.guard.ts         # AuthGuard for protected routes
    identity.controller.ts
    auth.module.ts
  health/
```

## Authentication

Identity resolves exclusively through Better Auth `auth.api.getSession()` with `disableRefresh: true`. `GET /api/me` is protected by `AuthGuard` and returns `{ id, name, email }`.

Missing session → HTTP 401. Backend failure → sanitized HTTP 503.

## Commands

```bash
pnpm --filter @offscreen/api build
pnpm --filter @offscreen/api typecheck
pnpm --filter @offscreen/api test
```

Public exports: `./app`, `./config`, `./auth`, `./auth-config`.

Integration tests: [`tools/api-integration`](../../tools/api-integration).