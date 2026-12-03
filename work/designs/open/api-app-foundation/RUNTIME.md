# API-D01 | E1 runtime foundation

**Author:** ChatGPT, API-D01 design lead. **Standing:** proposed design refinement, not ratified, ready or commissioned. **Inspected main:** `7c187e132ac4c709a99e9bfee6f9848391c2c7b4` (2026-12-03). [Parent](README.md). Local dirty paths unobserved; runtime tests NOT RUN. This document refines the parent runtime/configuration and lifecycle/health proposals where they differ. No application, data, deployment or dependency mutation authorized.

## 1. Selected boundary and ownership

A real Nest/Express host, with one explicit composition root and no process-runtime package. Native Nest dependency injection, initialization and `app.close()` lifecycle; Node signal handling only where required for bounded pre-listen and drain control. Keep health semantics common, not lifecycle code. `@offscreen/db` owns PostgreSQL configuration, pool, probes, admission, transactions and actual resource release. OBS-D01 owns shared logging, telemetry setup/flush and context; use existing safe logging transitionally, no new API telemetry engine. AUTHN-D01 owns authentication implementation; existing auth integration remains unchanged through this runtime-only milestone. No new business routes, no migrations at startup, no fake identity, no Temporal/cache/LLM dependencies. Do not copy questionable code into another package.

## 2. Concrete composition and source disposition

```
apps/api/src/
  main.ts                         # invoke bootstrap, terminal failure boundary
  bootstrap/bootstrap.ts          # validate, acquire, create/listen, own shutdown
  bootstrap/configure-http.ts     # native HTTP setup, earliest drain gate
  app.module.ts                   # explicit Nest module imports and composition
  app.ts                          # retain real testable Nest factory, no resource ownership
  config/env.schema.ts            # API-only config; use package-owned DB/auth readers
  database-token.ts               # ordinary injection token if needed
  health/health.module.ts         # one DB and readiness state binding for health
  health/health.controller.ts     # three simple native Nest operational endpoints
  runtime-logging.ts              # existing bounded logging adapter until OBS-D01
  modules/auth/                   # transitional; unchanged auth semantics
```

Keep the current legitimate `HealthModule.register` native dynamic-module pattern: it binds the externally constructed database and a small read-only readiness predicate as `useValue` providers, and owns its controllers. `buildAppModule` imports it and the existing `AuthModule.register`; remove duplicate root `DATABASE` registration when `DatabaseLifecycle` is removed. No globally accessible registry. Introduce a database module exporting a token only when actual additional Nest consumers need DI; not now. The future product module binds its own package service. The dynamic module is a legitimate native DI mechanism for real objects, not dynamic discovery.

Bootstrap exclusively owns external resources for the whole process lifetime, not a transfer protocol. In `app.ts`, retain `createApp` for actual HTTP tests/consumers, remove empty `CreateAppOptions` after caller census, and ensure the factory either returns the app or closes its own acquired HTTP application on configuration failure, without ever closing the database. Delete `bootstrap/database-lifecycle.ts` and its provider; no resource-owning hooks for externally owned DB/telemetry. App factory callers outside bootstrap own their supplied resources and close the returned app. If a later feature creates a Nest-owned provider resource, explicitly design its custody; never close shared resources in `onModuleDestroy` while requests may still be running. Preserve exact existing auth factory, configuration, middleware ordering and public exports used by real consumers until AUTHN cutover.

`main.ts` does not export mutable startup stage. Replace generic `startApi` callback framework with explicit acquisition and cleanup in `bootstrap.ts`; no universal `Closable`/registry. Keep one local startup/stop flag, one idempotent cleanup promise, and narrowly scoped process timers; names and types remain local. The existing managed DB `close()` coalesces repeated calls, but that is not permission for duplicate owners.

## 3. Configuration and startup

| Owner | Settings / initial proposal |
| --- | --- |
| API | `API_HOST` loopback by default, pod explicitly `0.0.0.0`; `API_PORT` 3001, integer 1–65535; `API_STARTUP_TIMEOUT_MS` default 30000 (positive, <= 30000 in E1); `API_SHUTDOWN_TIMEOUT_MS` default 25000 (positive, > 5000 and <= 25000). Propagation budget fixed 5000 ms, no new tuning knobs without need. |
| DB | Existing `readDatabaseConfig` validates URL, pool and deadlines. API uses its returned value, not duplicate parsing. E1 effective connection/probe deadline `min(connectionTimeoutMillis, managed.acquireTimeoutMs)` <= 5000 ms. Initial existing defaults 5000/5000, pool 5, queue 20, statement timeout 10000. Reject incompatible probe budget before acquisition. |
| Auth | Existing reader and required secrets until coordinated removal; then no mandatory OAuth settings for featureless pod. |
| Observability | OBS-D01 config reader, validated before resource construction when integrated. Disabled/absent collector must not gate readiness. |
| Deployment | Kubernetes termination budget and probe settings, DB pool allocation per replica, credentials and resource limits. |

Use native Zod schema plus package readers once, with sanitized field-name-only failure. No dotenv load inside app; preserve current start command/environment injection. Existing retired-env refusal stays until release/dev/shim census and cleanup. No migrations or persistent writes during bootstrap. No fake configuration defaults for secrets.

Sequence: install single signal owner in process bootstrap before asynchronous acquisition; validate all active configuration; start bounded initialization deadline; initialize shared telemetry when its owner supplies a supported early-import route (ESM instrumentation may require entrypoint preload, not late dynamic registration); construct one DB instance; create existing auth instance while applicable; `NestFactory.create` with `abortOnError:false` and preserved parser ordering; configure HTTP; listen. Register earliest drain admission middleware before native auth handler and parser. Publish initialized only after successful listen. No synchronous DB success requirement: `createDatabase` constructs the pool and `checkConnection` belongs to readiness. DB outage leaves listener alive but unready. If init fails, mark unready, close returned app if acquired, close DB if acquired, flush telemetry if acquired, preserve primary error and report sanitized cleanup failures. Pre-return Nest construction failures cannot hand back an app; app-owned resources must already be externally reachable for cleanup. Factory failure after app acquisition closes the app only; bootstrap still owns DB. A startup watchdog cannot cancel arbitrary promises; on timeout report failed initialization and exit nonzero, never claim cleanup completed. Check stop intent before each next acquisition/listen and immediately after an awaited construction/listen. Never start a new resource after cancellation; wait for any already-started initialization before normal cleanup, subject to shutdown deadline.

## 4. Operational health contract

Keep existing direct API paths `/api/health/live`, `/api/health/ready`; add `/api/health/startup` to make probe semantics explicit. They are version-neutral; future product endpoints `/api/v1/*`. This deliberately revises the earlier conversational preference for identical `*z` paths: Worker has binding `*z` names, API has deployed `/api/health/*` consumers. Use common semantics now, avoid churn; a unified path migration can be coordinated later if genuinely useful. Direct Service probes need no public gateway route. No new public health route exposure. No authentication or database dependency for liveness/startup. Return only `{status:'ok'}` with 200 or `{status:'unavailable'}` with 503, no raw driver/identity information; no-store. Startup is 200 once HTTP startup complete even if DB down; during drain startup stays completed, readiness false, liveness stays healthy while process can respond. Readiness: if not initialized or draining, 503 without DB work; otherwise await `database.checkConnection()`, convert any failure to 503 and recheck state after await so a probe begun before shutdown cannot return ready afterward. Use package-owned bounded check, no extra pool or SQL. Existing check deadline 5000 ms; chart timeout 2 s is currently too short. No detached `Promise.race` health wrapper. No infinite retries or per-request health cache.

For this small scope use ordinary Nest controllers and native `ServiceUnavailableException` or explicit HTTP response mapping to safe shape. Do not install Terminus merely for one dependency and two state predicates. Terminus remains an eligible standard when actual multi-indicator integration warrants it; v12 custom indicators have explicit down results, not thrown health errors. Do not implement a generic health framework instead. Keep controller logic short; no shared health package. Health semantics and deadlines shared as documented contracts.

## 5. Graceful shutdown (one owner)

Native `app.close()` invokes Nest lifecycle hooks and closes the HTTP server. Do **not** simultaneously register `app.enableShutdownHooks()` and separate process signal handlers. Select a single small API process boundary for SIGTERM/SIGINT because it must revoke readiness immediately, handle signals during initialization, enforce an end-to-end hard deadline and control exit status. It calls native `app.close()` exactly once; it is not a replacement for Nest's lifecycle. No separate `server.close()` on normal path. Do not set `forceCloseConnections:true` for normal shutdown. Nest destroy/before-shutdown hooks precede underlying server disposal, so shared DB/telemetry remain alive until app closure completes. Verify actual installed Nest/Node behavior before construction readiness.

- First signal synchronously sets stopping flag, rejects new non-operational requests with 503 and `Connection: close` (before auth, parsers or feature handlers), and makes readiness 503. Requests already admitted can finish. Liveness remains local. Repeated signals join same stop path, no second close or deadline extension. Health is the only allowed route class in drain; use exact registered paths/methods, not prefix bypass.
- If serving, allow up to 5s endpoint propagation while rejecting new work; then invoke `app.close()` to stop listening and drain existing HTTP connections. Do not sleep during failed startup or when never listening. Signals during initialization prevent new acquisition and wait for in-flight initialization to settle before normal close, subject to the deadline. Gate also covers the listen race. Node 24 native close reaps idle keep-alive connections. HTTP receive/header timeouts do not bound handler execution; request-level business cancellation belongs to its owning feature. Do not equate socket closure with completed business work. No streaming/upgraded connection support in this milestone.
- When app closure settles, close the externally owned DB exactly once, then flush/close telemetry once when integrated. If app close rejects, mark failed and attempt remaining cleanup only where safe; never report successful drain. Keep one absolute shutdown deadline from first signal, spanning all phases; do not reset per resource. Keep watchdog referenced. On expiry emit bounded sanitized failure and exit nonzero; process termination is forced, not graceful, and cannot prove external effect cancellation. No subsequent close claims. Normal completed cleanup exits 0; startup/cleanup failure exits nonzero. Verify process exit even if lingering handles remain; explicit terminal exit only at CLI boundary after completed cleanup or timeout, not inside reusable factory.

| Phase | Initial release budget |
| --- | --- |
| Mark unready / deny new admission | Immediate |
| Endpoint propagation | 0–5 s |
| Nest close + DB + telemetry | Remaining up to absolute 25 s |
| Kubernetes reserve | 5 s of 30 s grace |

Native framework references: [Nest lifecycle](https://docs.nestjs.com/fundamentals/lifecycle-events), [Node 24 HTTP](https://nodejs.org/docs/latest-v24.x/api/http.html), [Kubernetes pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/), [Terminus](https://docs.nestjs.com/recipes/terminus). These are mechanism references, not verified installed behavior.

## 6. Deployment seam (source facts and proposed reconciliation)

`infra/workloads/chart/templates/_helpers.tpl` currently defines dev HTTP readiness `/api/health/ready`, release TCP readiness and neither ordinary API deployment explicitly specifies grace/liveness/startup. `infra/workloads/profiles/{development,release}.yaml` use 2s readiness timeout/5s period/24 failures. Switch both API profiles to HTTP readiness (6s timeout, 10s period, failure threshold 1, success 1), liveness (2s timeout, 10s period, failure threshold 3), startup (2s timeout, 5s period, failure threshold 24; compiler delay counts in dev). Other roles retain their own values. Startup probe intentionally checks initialization not DB. Set release grace 30s and dev grace 45s. No preStop sleep; app owns propagation budget. Chart schema and helper changes must remain role-specific; actual profile rendering and direct probe reachability required. Existing release image uses direct Node PID1 and existing env shim; no new Dockerfile. Review release stale env/auth/migration separately; no new data mutation.

Concrete dev blocker: `tools/dev-environments/runtime/compile-watch.mjs` `resolveRuntimeChildStopTimeoutMs('api')` currently returns 10s, while worker returns 40s. Parent would kill API before its 25s drain budget. Align API runtime child TERM allowance to 30s and force-exit wait to 5s, dev pod grace 45s; compiler deadline unchanged. Cover both supervised pod stop and reload. Do not redesign supervisor or touch worker role behavior. Coordinate with active dev-environment/infra owner; no unreviewed parallel edits. Existing migration failures may block native dev/release qualification; do not bypass migration safety or claim readiness from TCP.

Initial memory/CPU values retained (dev 384 MiB request, release 384 MiB request / 1024 MiB limit, 50m CPU request); no sizing claim. Pool max 5 per pod implies 10 configured connections for two API replicas before other consumers, not a cluster-wide budget; confirm aggregate DB capacity and role configuration before replica proof.

## 7. First construction milestone and proof

**R1 target:** explicit runtime resource ownership, bounded startup/shutdown, correct three operational health paths and aligned dev/release probes/supervision. Preserve live authentication behavior and existing consumer exports. No OBS/AUTHN redesign, no HTTP error/versioning changes except exact operational health/drain contract, no package activation. R1 is independently useful and does not claim entire API-D01 completion. Implementation packets after review map exact active callers and tests; no generic agent investigation.

| Proof | Discriminator |
| --- | --- |
| Config | malformed/secret-bearing input exits nonzero with field names only, no listener/resource created; valid config works. |
| Startup fault | occupied port, factory/config failure, signal before/while listen, startup timeout; no new acquisition after stop, acquired resources closed on ordinary failure, primary failure preserved, bounded exit. |
| Health HTTP | actual Nest app; local live/startup succeeds while DB absent, ready 503 then 200 after DB recovery without restart; slow DB bounded by package deadline; probe begun before drain cannot return 200 afterward; no raw secrets. |
| Drain | child process with real HTTP fixture holding admitted request; SIGTERM makes ready 503 and new requests (including auth handler path) 503 during propagation; old request completes, DB close after HTTP, repeat signal no duplicate close; keep-alive tested; hung request/cleanup forces nonzero by 25s. |
| Existing security | `auth-me-http` and relevant integration regressions retain 401/503, safe DTO, origin refusal and retired-route 404. No production fixture feature route. |
| Infra | exact Helm dev/release render and probe budgets; API compile-watch graceful/reload timeout regression; nonroot release image and native two-replica/dependency recovery proof in owned disposable environment. |

Run `pnpm --filter @offscreen/api build`, `typecheck`, `test`, relevant `tools/api-integration` checks, `pnpm repo:module-graph`, focused chart/compile-watch tests; determine exact scripts and fixtures during packet mapping, not by guessing. Source inspection only now. No native test/live permission implied. First construction still requires installed-version API behavior verification, full active caller census for app factory/health, review of actual infra ownership/drift, and accepted R1 design. Full E1 observability remains OBS-D01-gated; auth retirement separately coordinated. Future HTTP design is next, not a reason to block R1 on unrelated domains.
