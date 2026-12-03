# `@offscreen/api`

NestJS HTTP host for the ordinary (legacy-root) API. It composes authentication, health probes, identity routes and optional lab extensions. Business rules live in domain packages and Story Engine operations; controllers map HTTP to those capabilities.

This README describes **`src/main.ts` and its composition tree** — the supported production entry at `dist/src/main.js`.

## Layout

```
src/
  main.ts                 # process entry (calls bootstrap)
  app.ts                  # createApp() for integration tests and lab factories
  app.module.ts           # root Nest module and dynamic module assembly
  bootstrap/
    bootstrap.ts          # env, DB, cache, custody, listen
    configure-http.ts     # Express middleware, Better Auth, web v1 protocol, prefix
    startup-custody.ts    # ordered acquire and failure cleanup
    api-providers.ts      # database/cache lifecycle providers
  config/
    env.schema.ts         # readConfig() — API_HOST / API_PORT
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
      web-v1-*.ts         # guarded web protocol v1 (alias map, context, lifecycle)
    admin/                # staff HTTP surface (when mounted via lab extension)
```

## Startup flow

1. `main.ts` invokes `bootstrap()` and records startup failures with stage and exit code 1.
2. `bootstrap()` reads configuration, opens the database and cache under `startApiWithCustody`, verifies the database connection, builds the Nest app via `createApp()`, then listens on the configured host/port.
3. On any startup failure, custody closes app, cache and database in order; cleanup errors are logged without masking the original error.

## Request flow

1. `createApp()` builds the dynamic root module (`buildAppModule`) with `HealthModule`, `AuthModule`, lifecycle providers and optional lab controllers.
2. `configureHttp()` registers middleware in a fixed order: web v1 protocol gate, `/api` origin and cache policy, Better Auth on `/api/auth/*`, JSON body limit, global prefix `api`.
3. Nest routes handle the remainder (identity, session lifecycle, admin when mounted, health).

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