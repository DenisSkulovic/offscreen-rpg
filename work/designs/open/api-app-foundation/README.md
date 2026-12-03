# API-D01 | Native NestJS application

**Standing:** owner-approved coordinator correction directions, applied as author proposal on 2026-12-03. Inspected published `main` `3de72c87d5312699ae25bd9a6799cc6fd96bd8b0` in `DenisSkulovic/offscreen-rpg`. No claim of independent acceptance of this corrected revision, Ready, commission, source implementation, installed execution or live authorization. Earlier author proposals and counterpart offers are snapshot evidence; this selected contract supersedes conflicting earlier API proposals.

**Revalidation at `866df7d6526fa55b9c1d4be8a1ce40a665b3fb42`:** Worker metrics-only architecture-law amendment is compatible; latest OBS standard-port, destination and held trust/transport decisions incorporated. AUTHN/WEB counterpart prefix and `/healthz` offers agree with this direction. Exact native evidence and remaining provider/DB/security holds unchanged.

## Selected E1

A small conventional Nest/Express composition root: validated config, native module/DI/controller/guard/pipe/filter/versioning, HTTP security and limits, direct health, native shutdown hooks, generated OpenAPI, thin real AuthN and OBS bindings. No gameplay, SQL/schema ownership, provider logic, business permissions, execution engine, shared app framework or dummy feature. [Runtime](RUNTIME.md) · [HTTP](HTTP.md) · [SDK evidence](SDK-EVIDENCE.md) · [Construction register](../../../changes/open/api-app-foundation/README.md).

| Owner | Contract |
| --- | --- |
| API | Native Nest host, actual endpoint/method admission, verified transport, process resource ordering, two actual AuthN borrower boundaries |
| DB-D01 | One native pg pool and Drizzle, bounded readiness, native transaction integrity and close |
| AUTHN-D01 | Better Auth, OAuth/session/CSRF/revocation, verified projection, schema, native provider deadline and settlement |
| OBS-D01 | Shared Pino/OTel, safe export and shutdown; API binds one native LoggerService/pino-http |
| WEB-D01 | Native Next forwarding in local/dev, release Web never proxies API, fixed internal SSR me |
| INFRA-D01 | Gateway `/api` PathPrefix, chart/image/Service/probes, release and migration custody, collector admission |
| DEV-D01 | compile-watch, dev status, slot/start/stop tooling and hard supervisor bounds |

## Source disposition and intended tree

Current inspected API: 17 production TS files; existing `startApi` in `bootstrap/bootstrap.ts`, duplicate DatabaseLifecycle/root DB token, old AuthN and logging. Keep a real testable Nest factory; delete generic startup callback, mutable exported stage, empty options, duplicated resource closer/token, old auth/config/identity implementation/generator only with actual A1 caller cutover, old runtime-logging with O1. No move of old vibecode into another package.

```text
apps/api/src/
  main.ts                       # ordinary native bootstrap
  app.ts                        # native ExpressAdapter / Nest factory
  app.module.ts                 # composition and explicit native providers
  app.lifecycle.ts              # one ordered native shutdown hook provider
  config/env.schema.ts
  bootstrap/
    configure-http.ts
    configure-swagger.ts        # local JSON generation, no live docs route
    nest-logger.ts              # O1 thin LoggerService binding
  health/
    health.module.ts
    health.controller.ts
  http/
    http-exception.filter.ts
    zod-validation.pipe.ts
  modules/auth/
    auth.module.ts
    auth.guard.ts
    identity.controller.ts
    auth-http.ts                # exact positive SDK mounts
    auth-operations.ts          # actual pending promises and one intake limit
```

Illustrative file ownership, not a file quota. H1-era request UUID middleware is only transitional until O1 replaces it with native pino-http `genReqId`; small setup inline in configure-http. No generic middleware/guard registry, empty technical folders, extra pool, custom runtime/queue/timeout engine or per-function abstractions. Preserve tests under test, never a production fixture route. One conventional Nest lifecycle provider replaces previous app-level signal state machine. See [architecture law](../../../../.agents/rules/architecture-boundaries.md).

## Final decisions

- Gateway and local Next forward the segment-bounded `/api` prefix; API alone owns endpoint and method admission. Future ordinary endpoints require no edge path-list changes. Three positively mounted native AuthN routes plus GET me; no SDK wildcard in A1.
- Direct API probes `GET /healthz/live` and `/healthz/ready` on port 3001, excluded from `/api`; startup reuses live. No API public health route or alias. Coordinate existing dev/status/Helm callers before switching, no intermediate release with the legacy wildcard.
- Use native Nest `enableShutdownHooks([SIGTERM,SIGINT], {useProcessExit:true})` after successful listen, native `return503OnClosing`, native hooks and native HTTP close. No custom signal owner, process startup/shutdown watchdog, propagation sleep or startup state machine. Only actual auth-operation accounting survives, with independent capacity justification. Kube/DEV own hard stop bounds. Native startup interruption is not successful graceful shutdown.
- DB latest selected nominal 2s acquire + 1s read probe, supported bound <=5s, 6s kube readiness timeout. Native pool, no managed queue requirement or wrap of OAuth in a transaction. DB/AuthN native transaction defect remedy and real failure proof remain A1 holds.
- OBS current native `pino-http` and explicit safe operation spans, runtime metrics, one shared startup and approved transport binding. No auto HTTP tracing, duplicate completion logger or RED metrics. Native logger registered before Nest closing middleware by supplying ordinary Express instance to standard ExpressAdapter. Actual privacy and early-refusal proof required.

## Construction and authority

Three active proposed source Changes: [R1-01 native host](../../../changes/open/api-app-foundation/api-d01-r1-01-runtime-host/CHANGE.md) absorbs H1-01/H1-02; [A1-01 auth binding](../../../changes/open/api-app-foundation/api-d01-a1-01-authn-cutover/CHANGE.md); [O1-01 OBS binding](../../../changes/open/api-app-foundation/api-d01-o1-01-observability-binding/CHANGE.md). DEV owns old R1-02 implementation; INFRA owns old R1-03 including API-only obsolete env shim retirement, no dual writer. Old four leaf paths are inert supersession/transfer records, not construction stages. No change to QUEUE or branches. [Precise DEV/INFRA offer](../application-deployment/FROM-API-D01-CHATGPT.md), [DB offer](../database-foundation/FROM-API-D01-CHATGPT.md), [AuthN](../authn/FROM-API-D01-HTTP-CHATGPT.md), [Web](../web-app-foundation/FROM-API-D01-HTTP-CHATGPT.md), [OBS](../observability/FROM-API-D01-CHATGPT.md).

Host-only R1 may qualify privately using the current compatibility seam on its integration branch; not a new exposed legacy deployment. A1 final release requires actual accepted DB/AuthN/Web/INFRA and current caller/manifest/schema closure. O1 shared exports and actual loader/record proof; central export disabled until qualified. Fresh owned private release only, no occupied reset, live OAuth, provider spend or deployment authority. Owner approved correction directions as conveyed by coordinator, not this exact candidate's independent verdict, packet readiness or commission. Remaining evidence in each Change and SDK-EVIDENCE. No new architecture investigation or speculative feature.
