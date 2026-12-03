# `@offscreen/api`

NestJS HTTP host for the ordinary API. It composes authentication, health probes and identity routes. Optional lab extensions mount through the published `lab-host-contract` export. Business rules live in domain packages and Story Engine operations; controllers map HTTP to those capabilities.

This README describes **`src/main.ts` and its composition tree** — the supported production entry at `dist/src/main.js`.

## Layout

```
src/
  main.ts                 # process entry (calls bootstrap)
  app.ts                  # createApp() for integration tests and lab factories
  app.module.ts           # root Nest module and dynamic module assembly
  bootstrap/
    bootstrap.ts          # configuration, database, startup and listen
    configure-http.ts     # Express middleware, Better Auth, web v1 protocol, prefix
    database-lifecycle.ts # Nest shutdown hook for the shared database instance
  config/
    env.schema.ts         # readConfig() — host/port and retired-env refusal
  health/
    health.module.ts
    health.controller.ts  # GET /api/health/live and /api/health/ready
  modules/
    auth/
      auth.module.ts      # Better Auth instance, identity and web v1 session controllers
      auth.ts             # Better Auth factory
      config.ts           # readAuthConfig()
      identity.ts         # IdentityService and session resolution
      identity.controller.ts  # GET /api/me
      web-v1-*.ts         # guarded web protocol v1 (transitional compatibility)
  lab-host-contract.ts    # optional Nest controllers/providers for api-lab hosts
```

## Startup flow

1. `main.ts` invokes `bootstrap()` and records startup failures with stage and exit code 1.
2. `bootstrap()` validates API, authentication and database configuration, opens the database, verifies the connection, builds the Nest app via `createApp()`, enables shutdown hooks and listens on the configured host/port.
3. On any startup failure after the database is acquired, `startApi()` closes any constructed app, then the database. Cleanup errors are logged without masking the original error.
4. Redis is not initialized by the ordinary API entrypoint.

## Request flow

1. `createApp()` builds the dynamic root module (`buildAppModule`) with `HealthModule`, `AuthModule`, the shared `DATABASE` provider and optional lab controllers.
2. `configureHttp()` registers middleware in a fixed order: web v1 protocol gate, `/api` origin and cache policy, Better Auth on `/api/auth/*`, JSON body limit, global prefix `api`.
3. Nest routes handle identity, session lifecycle, health and any optional lab controllers.

## Web V1 protocol

The `web-v1-*` module is **transitional compatibility** for the existing browser client. It remains until the frontend renewal replaces those routes and guards.

## Health

| Route | Behavior |
| --- | --- |
| `GET /api/health/live` | Always `{ status: 'ok' }` when the process serves HTTP |
| `GET /api/health/ready` | `{ status: 'ok' }` when the database connection check succeeds; HTTP 503 otherwise |

## Package scripts and exports

| Script | Purpose |
| --- | --- |
| `build` | `tsc` → `dist/src/main.js` entry unchanged |
| `typecheck` | `tsc --noEmit` |
| `test` | build plus `node --test test/*.test.mjs` |
| `start` | run compiled `dist/src/main.js` |

Public exports: `./app` (`createApp`), `./config` (`readConfig` from `config/env.schema.ts`), `./auth`, `./auth-config`, `./lab-host-contract`.

Broader route inventories and historical design notes remain in Git history and linked work packets; they are not duplicated here.

## Related apps

- [Web](../web/README.md) — browser client
- [Worker](../worker/README.md) — background jobs
- [API integration tests](../../tools/api-integration) — cross-package HTTP checks (not the package `test` script)