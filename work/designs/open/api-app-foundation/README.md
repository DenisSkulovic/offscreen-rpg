# API-D01 | Conventional NestJS application

**Standing:** revised author candidate, 2026-12-03, following coordinator cross-design review. Not independently defended, ratified, Ready or commissioned. Inspected published `main` `ec72419fd9c71329ec94043064d39ad33447ece4` in `DenisSkulovic/offscreen-rpg`; local checkout/install unobserved, tests NOT RUN. This replaces the earlier author design; no production source, infrastructure, data or dependency mutation authorized. [Construction proposals](../../../changes/open/api-app-foundation/README.md).

## 1. Outcome and ownership

A small conventional Nest/Express host with native DI/modules/controllers, validated config, native HTTP, health, bounded startup/shutdown, safe errors and generated OpenAPI. Its E1 integrated route surface is health and the real thin AUTHN binding, not gameplay. The host can be constructed and proved with the existing private compatibility bridge while the replacement capability is designed. Full E1 includes accepted AuthN and OBS bindings; independent R1/H1 host proof is not public authentication certification. No business workflow, SQL, schema/migration ownership, product state, permissions, provider calls, generic application engine, cache/Temporal connection or imaginary feature module in this app. Keep good code, rewrite poor necessary code, delete obsolete implementation instead of relocating it. Binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md), [GUIDANCE](GUIDANCE.md).

| Owner | API consumes / owns |
| --- | --- |
| DB foundation | One native pg Pool + Drizzle handle, native deadlines/transactions, bounded health check and safe close; API composes the instance, not pool internals. [Minimum contract](RUNTIME.md#3-minimum-database-contract). The managed controller is under separate scrutiny, not an accepted architectural prerequisite for Better Auth. |
| AUTHN-D01 | Native Better Auth config/instance/session/cookie/OAuth, schema and verified projection; API owns exact route mount, guard/controller, input and transport policy, one actual auth-operation gate. [HTTP contract](HTTP.md#4-authentication-transport-a1). [AuthN offer](FROM-AUTHN-D01-CHATGPT.md). |
| OBS-D01 | One shared Pino root and native OTel SDK/config/lifecycle; API only native Nest logger binding, route semantics and a single completion log. [OBS offer](FROM-OBS-D01-CHATGPT.md). |
| WEB-D01 | Same-origin exact wire and SSR identity; native Next lifecycle is independent, no imports between apps. [Edge offer](FROM-WEB-D01-EDGE-CHATGPT.md), [runtime offer](FROM-WEB-D01-RUNTIME-CHATGPT.md). |
| WRK-D01 / TMP-D01 | Common operational semantics and OBS, independent native SDK lifecycle; no API worker dependency until actual feature. |
| AUTHZ / Campaign / Library | Domain-owned operations and authorization, browser-safe owner schemas, typed outcomes. API maps transport; no speculative adapters now. |

## 2. Source reality and disposition

The API tree is unchanged from the earlier inspected skeleton: 17 production TS files, four local test files. At this revision `startApi` in `bootstrap/bootstrap.ts` eagerly checks the DB and implements generic callback cleanup; `main.ts` reports mutable `startupStage`; `app.module.ts` binds DB twice and registers `DatabaseLifecycle` which closes the same external DB as bootstrap. The DB coalesces its close, so duplicate invocation is an ownership defect, not evidence of two physical pool closes. `app.ts` has real factory consumers, an empty options type and partial construction cleanup. `configure-http.ts` mounts native auth before ordinary JSON, uses socket peer/fabricated fallback and checks Origin on other mutations. Health readiness calls existing DB probe. `identity.ts` and the guard call native session resolution; current Web `/api/me` caller and Better Auth browser client are real. No new game routes.

| Disposition | Paths under `apps/api/src` |
| --- | --- |
| Simplify / retain | `main.ts`, `app.ts`, `app.module.ts`, `bootstrap/configure-http.ts`, `config/env.schema.ts`, `health/{health.module,health.controller}.ts` |
| Delete in atomic R1 | `bootstrap/bootstrap.ts` (concrete bootstrap belongs in main), `bootstrap/database-lifecycle.ts`, `database-token.ts` (health-local native DI binding replaces duplicate/root token), generic `startApi`, mutable exported stage, empty options. |
| Transitional auth only | `modules/auth/{auth,config,identity,auth.guard,auth.module,identity.controller}.ts`. Preserve old auth behavior through host-only R1/H1; one auth-operation gate introduced in R1 for safe settlement. A1 removes legacy SDK creation/config/identity resolution, rebuilds thin native module/guard/controller against approved package. |
| Transitional logging only | `runtime-logging.ts` uses current safe logging; O1 removes app-local event catalog, binds shared Pino, no independent SDK or second logger. |
| Add real host pieces | Native HTTP filter, explicit small Zod pipe, request UUID middleware (O1 native pino-http binding replaces it as ID owner), native Swagger setup; auth HTTP mount and auth-operation gate. No generic layer per function. |

`auth.generate.ts`, old schema CLI and API auth/config exports retire only at coordinated schema and caller cutover. `package.json`/lockfile: only exact compatible approved dependencies; keep tsc/NodeNext, shared TypeScript/config and node:test. Actual test anchors include `test/{startup-custody,auth-me-http,identity-poc-open-access,legacy-document-modes}.test.mjs` and `tools/api-integration/test/{bootstrap,auth-config,auth-email-disabled,auth-options}.test.ts`. Factory consumers must close supplied DB after settlement; preserve auth/negative tests. No automatic migration or reset.

## 3. Intended E1 source tree

```text
apps/api/src/
  main.ts                          # one process bootstrap + shutdown owner
  app.ts                           # real native Nest application factory
  app.module.ts                    # explicit composition
  config/env.schema.ts
  bootstrap/
    configure-http.ts              # native Express/Nest setup
    configure-swagger.ts           # generate JSON, no live docs endpoint
    nest-logger.ts                 # O1 thin LoggerService binding
  health/
    health.module.ts
    health.controller.ts
  http/
    # H1 request-context.middleware.ts removed by O1 native pino-http binding
    http-exception.filter.ts
    zod-validation.pipe.ts
  modules/auth/
    auth.module.ts
    auth.guard.ts
    identity.controller.ts
    auth-http.ts                   # exact native handler transport
    auth-operations.ts             # actual auth-only admission/settlement
```

Illustrative target, not a file quota. Small adjacent helpers remain inline; no empty dirs, generic repositories, second DI, runtime registry or generalized framework. Fixtures under test only, never production src/image. R1 retains old auth files and runtime-logging until actual cutovers; O1/A1 implement final tree. App-specific Nest/Express adapters belong in the app, shared library APIs in their owner packages. The worker has SDK-specific lifecycle; Next uses native framework shutdown, not our code.

## 4. Selected simplifications

| Concern | Revised decision | Why custom code remains or disappears |
| --- | --- | --- |
| Startup | `main.ts`, one async acquisition task and one referenced watchdog; fixed 30s startup / 25s shutdown. | No generic callbacks, extra runtime package, new env knobs, or initialized state machine. Listener means Nest init completed. |
| Shutdown | One stop intent, one coalesced cleanup, native Nest `return503OnClosing` and `app.close()`, await actual auth borrowers, DB close, OBS shutdown. | Native transport closure is not async operation settlement; no propagation sleep, force-close, duplicate drain middleware or Nest signal registration. |
| Health | Existing `/api/health/live` and `/api/health/ready`; startup probe reuses live. | No duplicate startup controller, health framework or dedicated DB pool. Liveness stays dependency-free; readiness bounded DB probe and stopping recheck. |
| DB | Native pg/Drizzle, one pool, DB-owned bounds and transaction settlement. | No mandate to retain managed queues; no wrapper transaction around SDK or app-side connection acquisition. |
| Admission | One auth-only fail-fast set of real outstanding operations, initially 10/pod as a test envelope. | Concrete raw Drizzle gap and disconnect settlement, not a global HTTP cap, queue or semaphore framework. No other real body/DB product routes in E1. |
| HTTP | Native Helmet, Node receive limits and actual route-scoped parsing; one safe error filter, explicit owner Zod pipe. | No global parser of unknown routes, generic timeout/retry/validation framework or success envelope. |
| OpenAPI | Native URI versioning (explicit versions), JSON generated via Swagger, no runtime docs UI/JSON endpoint. | No extra configuration toggle, CSP weakening or generator. |
| Telemetry | Shared OBS startup, native LoggerService bridge and one native pino-http completion binding on the same Pino root; explicit safe operation spans only; HTTP RED deferred. | No second logger/SDK, auto HTTP/Express/undici tracing, custom span processor, custom timing middleware, metrics registry or ALS framework. |

Exact lifecycle and DB assumptions in [RUNTIME](RUNTIME.md); exact routes, native request/response transport and signals in [HTTP](HTTP.md). Native source evidence supports the choices, but installed behavior and the proposed counterpart agreements are still gates. Do not equate omission of general infrastructure with a waiver of security or overload proof.

## 5. E1 routing and shared-infrastructure boundary

The [HTTP routing matrix](HTTP.md#2-routing-contract) owns compatibility versus intended E1. Bridge private/local/owned lab: current auth prefix and me, temporary live/ready browser forwarding; no extra exposed path. Proposed A1 end state: exact POST social sign-in, GET GitHub callback, POST sign-out, GET me; direct-only health; no public get-session or v1. Do not switch any edge, Web or SDK client unilaterally. Final direct service/peer restrictions and raw request adversarial proof are a public-activation gate; release lab is not Internet-facing qualification. Web owns Next rewrites/Proxy and independent artifact witness; infra owns exact Gateway routes, route attachment exclusivity, network trust, TLS, and post-demolition installer/legacy transition retirement. No replacement release orchestration engine in API.

Retain ordinary `game-api` Deployment/ClusterIP and existing pinned nonroot Node image target, not retired synthetic api-foundation. API-only env shim removal is R1-03: old cache whitelist erases NODE_ENV, legitimate DB and OTEL env. No extension of obsolete shim, no deletion from other consumers without census. R1-03 or its assigned infra owner also removes obsolete API authority/S3/rule-root env, preserves actual auth/DB credentials until cutover and retains migration CLI closure while the external Job uses it. No startup migrations, live resource deletion or data reset. Dev child TERM allowance 30s/post-kill 5s, pod grace dev45/release30s; other roles untouched. Native probe settings in [RUNTIME §5](RUNTIME.md#5-probes-and-deployment). Release resource requests unchanged (50m/384Mi, release memory limit1024Mi); default replicas unchanged, qualify two with aggregate DB connection budget including rollout and other pools. Infra owns actual image/chart/dev/status/install changes and native release proof. R1-02/R1-03 retain scoped proposals or transfer them to the designated infra owner, not two writers. No shared configuration/lockfile/manifest change by this document.

## 6. Proposed construction sequence

[Existing seven Change scope records](../../../changes/open/api-app-foundation/README.md), no new Change count or dispatch. R1-01 atomic runtime plus actual auth settlement; R1-02 dev supervisor; R1-03 API deploy/probe/env. H1-01 native HTTP/policy, H1-02 version/spec. O1 after OBS and API-only shim retirement; A1 after AuthN/DB/Web seams and exact native proof. Independent host work can proceed after its own gates; no false source dependency on every other design. O1/A1 overlapping main/app/http/manifest/lockfile edits serialize. Shared chart/image/edge work assigned once by coordinator. No change to QUEUE, no branch creation or commission.

## 7. Remaining decisions and proof

- Before R1 packet readiness: exact installed Nest/Node and legacy better-call behavior, auth call graph/no detached borrowers and actual disconnect fixture, active caller census including factory and retired env owners. Fixed watchdog and native shutdown design selected; do not delegate redesign. Local installed source and proof are unavailable to this read-only session; tagged source alone is not PASS.
- Before H1: compatible Helmet/Swagger and JSON Schema dialect/fixture, actual public server setter/receive cadence, native parser/filter and exact route negatives. No production dummy route.
- Before A1: AUTHN/DB agreement on minimal DB guarantees, native operation fanout/capacity and provider deadlines, exact native response safety and native method/path/body/cookie/sign-out proof, schema/export/cutover/caller closure, actual edge trust and public abuse controls. Initial cap is a qualification starting point, not measured production capacity. No public activation if any of these are unproved.
- Before O1: accepted OBS `./startup` and logger/shutdown surface, one compatible SDK, actual ESM loader startup and sanitized decoded signal proof, shared destination/collector lane. Optional backend outage does not gate health. API-only shim removal is required before enablement.
- Source and local real HTTP/subprocess tests first, then separately authorized owned PostgreSQL/image/Helm/Service/Gateway/rollout proof; no native/live operation or paid provider call here. Check invalid config, occupied port, stop before/during init, DB outage/recovery, actual native drain, disconnected handler continuing, overload refusal with zero SDK invocation, safe DB close, bounded failure exit, no leaked values, exact route and auth/SSR negative cases. A failed drain or unknown transaction outcome is not success. Heavy proof remains with acceptance/infra owners. Existing migration or installer constraints are real holds, not bypass authorization.

**Author disposition:** targeted coordinator review addressed by this revised proposal; counterpart responses and independent defense/owner ratification remain required. No construction packets finalized. Retain the prior published candidate at `0dbbac8aa3ff5a66cf7699c62d3799e985ca8816` as Git provenance, and incoming offers as evidence, not alternate normative contracts. Source/test runtime evidence NOT RUN.

## References

[RUNTIME](RUNTIME.md) and [HTTP](HTTP.md) cite actual source and native API anchors. Counterpart snapshots at inspected main: [AuthN E1](../authn/E1-DRAFT.md), [Web E1](../web-app-foundation/E1-DRAFT.md), [OBS SDK](../observability/SDK-INTEGRATION.md), [Worker first real composition](../worker-pod/FIRST-WORKER.md), [Temporal lifecycle](../temporal-runtime/SDK-LIFECYCLE.md). [Planning register](../../../changes/open/api-app-foundation/README.md). Independently evolving counterpart files are evidence, not publication locks.
