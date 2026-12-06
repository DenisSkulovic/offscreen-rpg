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
    auth-http.ts          # three exact native Better Auth routes
    auth-operations.ts    # admitted-work accounting for shutdown
    auth.guard.ts         # AuthGuard for protected routes
    identity.controller.ts
    auth.module.ts
  health/
```

## Authentication

The Better Auth instance, config and session resolution live in [`@offscreen/authn`](../../packages/platform/authn). Identity resolves exclusively through `resolveSession`, one verified database-backed read without refresh or cookie cache. Only `POST /api/auth/sign-in/social`, `GET /api/auth/callback/github` and `POST /api/auth/sign-out` reach the SDK; everything else under `/api/auth`, and HEAD, is 404. `GET /api/me` is protected by `AuthGuard` and returns `{ id, name, email }`.

Missing session → HTTP 401. Known storage failure → sanitized HTTP 503. Unexpected failure → sanitized 500.

## Host development

`pnpm --filter @offscreen/api dev` runs through the checkout launcher (`scripts/dev.sh api`, watcher restarts via `api-start`). Both admit the checkout database and role first, then start the API over native HTTPS on `127.0.0.1:<API_PORT>` with the certificate and key paths the launcher derives from `.offscreen-dev-runtime/host-tls/` (`DEV_API_TLS_CERT_FILE`, `DEV_API_TLS_KEY_FILE`; both or neither, never in production). With neither set, the API serves plain HTTP exactly as in a deployment. See the [development runbook](../../docs/runbooks/development.md).

## Commands

```bash
pnpm --filter @offscreen/api build
pnpm --filter @offscreen/api typecheck
pnpm exec turbo run test --filter=@offscreen/api
```

Public exports: `./app`, `./config`.

Integration tests: [`tools/api-integration`](../../tools/api-integration).