# API-D01 | API app production foundation

**Standing:** E1 consolidated design candidate, 2026-12-03. Author proposes freezing the R1 design for independent review, not ratified, Ready or commissioned. No source change, data deletion, live operation or dependency installation is authorized by this dossier.
**App:** `apps/api` · **Initial entry:** main `a202807a1` · **Inspected baseline:** `811a757af9a96dd31d7e787436a4ad3643c728b4` (initial inventory); **Convergence baseline:** `e64a5ca88ce57ebeacf7e7443ba2d1562ca55abb`.

## 1. Owner intent and acceptance target

Reconstruct a recognizable, conventional NestJS HTTP application. Keep good code, rewrite necessary but poor code, relocate only independently justified good implementation, and delete obsolete or badly conceived implementation instead of laundering it through packages. Existing code is evidence and a source of ideas, not a blueprint. The binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md) govern placement. The application assembles and exposes capabilities; packages implement them. No second application framework.

E1 ends with one production-shaped, featureless API executable and a real dev/release qualification. It can start, validate configuration, expose bounded HTTP traffic, publish safe errors and telemetry, report health honestly, terminate within the pod budget, and mount future features conventionally. It does not expose a game route, run a business workflow, call an LLM, perform commerce, or own product data. Existing authentication is transitional only: the final foundation must not own session, OAuth, identity persistence or authorization decisions. AuthN and AuthZ retain separate design ownership. A runtime-only intermediate milestone may retain the existing auth adapter until the coordinated removal is safe. The completed foundation is not a production-ready game or a certified Internet-scale service.

**Out of scope:** game/domain implementation; redesign of identity schemas or migrations; deletion of existing account data; development of a shared Nest framework; new messaging/cache/Temporal integrations without real consumers; implementing billing, streaming, WebSockets, or generic rate limiting infrastructure speculatively. No placeholder modules, empty directories, or fake production feature routes. Test-only controllers may exercise real transport machinery.

## 1a. Dependency ownership and consumer offers

The API owns Nest/Express composition, HTTP policy and route integration, transport mapping and its process lifecycle. It imports reusable capabilities rather than implementing them. No dependency is activated merely because a future feature may need it.

| Owner | API expects / owns locally | Activation |
| --- | --- | --- |
| `@offscreen/db` | Validated DB config, one instance, bounded connectivity check, close, package-owned managed operations; API binds DI and selects readiness/drain policy. | Existing; inspect exact lifecycle and budgets in runtime milestone. No raw SQL or pool in API. |
| [AUTHN-D01](../authn/FROM-API-D01-CHATGPT.md) | Verified actor/session result and native auth protocol adapter; API mounts handler, guard and maps transport outcome. | Coordinated cutover/real feature only. |
| [AUTHZ-D01](../authz/FROM-API-D01-CHATGPT.md) | Reusable default-deny mechanism and outcomes; API coarse admission only, resource operations enforce decisions. | Protected features only. |
| [OBS-D01](../observability/FROM-API-D01-CHATGPT.md) | Common SDK setup, logs/metrics/traces, redaction, propagation, exporter custody and bounded shutdown; API attaches Nest integration and labels service/routes. | Existing safe logging transitional; full telemetry dependency-gated. |
| [WEB-D01](../web-app-foundation/FROM-API-D01-CHATGPT.md) | Coordinated identity cutover and HTTP contracts, separate Next integration. | Cross-app coordination, not an import. |
| [WRK-D01](../worker-pod/FROM-API-D01-CHATGPT.md) | Shared observability conventions, native separate lifecycle, future domain-owned admission. | Cross-app coordination, not an import. |
| [CAM-D01](../campaign/FROM-API-D01-CHATGPT.md), [LIB-D01](../library-and-workbench/FROM-API-D01-CHATGPT.md) | Framework-free authorized operations, typed outcomes, shared browser-safe schemas. | First actual feature only. |

No new API-specific logger/exporter/context framework, fake identity/permission provider or shared generic host engine. No AI, commerce, cache, object storage, Temporal or message transport dependency until a real API capability needs it. The DB owner already exists; no speculative new DB design or duplicate package. API-D01 may progress runtime, transport and health independently; it cannot claim full observability or authentication cutover before counterpart acceptance and integration proof. The linked `FROM-API-D01-CHATGPT.md` notes are proposed consumer inputs, not counterpart ratification. Receiving designers own internal design and record acceptance/modification/refusal.

## 2. Source disposition at baseline

All paths below are under `apps/api` unless stated. Keep refers to responsibility, not unconditional byte preservation.

| Path | Disposition | Reason / expected result |
| --- | --- | --- |
| `src/main.ts` | Rewrite small | One bootstrap invocation and sanitized fatal reporting, no mutable exported startup-stage state. |
| `src/app.module.ts` | Rewrite | Explicit Nest composition and providers. Avoid an empty static module plus dynamic wrapper when native providers suffice. |
| `src/app.ts` | Retain small factory | Real HTTP tests and integration callers use it. Remove empty options after caller census. Factory owns acquired Nest app on construction failure, never supplied DB. |
| `src/bootstrap/bootstrap.ts` | Rewrite | Remove generic `StartApiOptions`, `startApi` callback framework and overlapping cleanup. Preserve cleanup guarantees with explicit resource ownership. |
| `src/bootstrap/database-lifecycle.ts` | Delete | Bootstrap exclusively owns external DB custody and closes after native HTTP closure. Remove hook and duplicate root DB provider; no new pool or lifecycle package. |
| `src/database-token.ts` | Keep if needed | One ordinary DI token, no duplicate database registration. |
| `src/bootstrap/configure-http.ts` | Rewrite | Conventional Express/Nest configuration; remove retired game/auth-specific ad hoc middleware only at coordinated cutover. Preserve body limit, no-store sensitive response policy, and origin protections for every surviving consumer. |
| `src/config/env.schema.ts` | Rewrite | Zod remains the validation owner. Remove retired-document refusal after active manifest/shim/env census and cleanup, not before. |
| `src/health/{health.module,health.controller}.ts` | Rewrite small | Ordinary Nest controller and legitimate dynamic module binding; independent liveness/startup, bounded DB readiness, drain state. No Terminus dependency for one indicator, no duplicate pool. |
| `src/runtime-logging.ts` | Rewrite | Keep structured logging/redaction behavior, not a large API event catalogue or unnecessary classifiers. Use the existing logging owner if suitable; compare with native Nest logger and maintained logging/OTel libraries before adding a replacement. |
| `src/modules/auth/auth.ts`, `config.ts`, `identity.ts` | Retire from app | No blind move. AUTHN-D01 must independently decide library, storage, policy and resolver implementation. Extract only specific proven code by its own accepted plan. |
| `src/modules/auth/auth.guard.ts`, `auth.module.ts` | Rebuild thin Nest integration at AuthN cutover | Guard and module are real transport adapters, not auth authority. Inject the accepted package resolver; never fabricate a principal or duplicate verification. |
| `src/modules/auth/identity.controller.ts` | Retain route; rebuild thin adapter at cutover | AUTHN-D01 now proposes keeping version-neutral `GET /api/me` with the existing projection/status contract. Remove app-owned identity resolution, not the supported wire route. |
| `auth.generate.ts` and `schema:generate` script | Remove app ownership at cutover | Offline generation must belong to identity persistence tooling if still needed. Do not change generated schemas or data here. |
| `package.json`, `tsconfig.json` | Edit | Remove unused direct SDK/DB dependencies and public exports after consumer census; add only verified compatible libraries. Keep NodeNext, metadata and standard workspace build unless concrete issue. |
| `test/startup-custody.test.mjs` | Replace | Prove actual application lifecycle and exact resource closure, not just callback ordering. |
| `test/auth-me-http.test.mjs` | Split/retire at cutover | Keep real auth safety coverage until route retirement; retain negative route tests, move ideas not mocks to AUTHN successor. |
| `test/identity-poc-open-access.test.mjs` | Replace/retire at cutover | Test presently verifies missing session, valid identity and sanitized failure, despite obsolete name. Never remove these guarantees from active auth. |
| `test/legacy-document-modes.test.mjs` | Delete when env cleanup complete | Historical mode rejection is not a permanent application contract. |
| `README.md` | Rewrite at delivery | Current responsibilities, real entrypoints, build/test and explicit exclusions. |

**Observed details:** `startApi` and `createApp` both perform failure cleanup; `DatabaseLifecycle` closes the same database. `@offscreen/db` currently coalesces close through its managed runtime's `closePromise`, so repeated close invocation is an ownership smell, not a proven double-pool-close incident. `configureHttp` injects the socket peer as `x-offscreen-client-ip`; behind a proxy this is not necessarily the actual client. Existing origin check and Better Auth mount must not be deleted while active auth remains. `apps/web/src/server/session.ts` calls `/api/me`; `apps/web/src/lib/auth-client.ts` uses Better Auth. These are concrete cutover dependencies. Tests under `tools/api-integration` and release/edge fixtures are additional consumers to enumerate before removal. No tests run for this design inspection.

## 3. Target application shape

```text
apps/api/
  src/
    main.ts
    app.ts                         # real Nest factory, no external resource custody
    app.module.ts                  # explicit module composition
    bootstrap/
      bootstrap.ts                 # single process/resource owner
      configure-http.ts
      configure-swagger.ts         # when HTTP milestone delivered
    config/env.schema.ts
    database-token.ts
    health/{health.module,health.controller}.ts
    http/
      filters/http-exception.filter.ts
      pipes/zod-validation.pipe.ts
      middleware/                 # only actual HTTP binding/admission code
    runtime-logging.ts            # transitional; OBS-D01 decides final binding
  test/                           # real HTTP and subprocess proofs; fixture not production route
  package.json
  tsconfig.json
```

This is the host-only target, not a requirement to create every file at once. Transitional `modules/auth/` and its actual consumers remain until coordinated cutover; future AuthN module/controller/guard are thin Nest adapters to the package, not part of the generic host. Keep existing workspace scripts and TypeScript unless a concrete compatibility issue requires change. No empty modules, guards, interceptors, services, repositories, entities, utilities or speculative packages. Only add a file when a real responsibility needs it. No arbitrary LOC quota.

## 4. Selected runtime and transport contracts

The detailed [RUNTIME](RUNTIME.md) and [HTTP](HTTP.md) refinements are the selected author proposals for their respective boundaries. They replace earlier superseded options; do not revive the initial custody-transfer or Terminus proposal. This overview owns sequence and scope, and the deployment clarification below refines those documents. Binding repository laws and owner ratification still govern.

| Concern | Selected behavior |
| --- | --- |
| Startup | Zod + existing DB/auth readers, one bootstrap, explicit native Nest composition, one DB pool, no startup migration or successful DB connection prerequisite. No shared lifecycle framework. |
| Custody | Bootstrap owns external DB/telemetry for entire lifetime. Close native HTTP and establish safe settlement of borrowers, then DB, then telemetry. Transport closure alone is not operation completion. Single signal owner and absolute deadlines. No competing Nest signal registration. |
| Health | Direct `/api/health/{startup,live,ready}` neutral routes; simple Nest controllers; startup and live local, ready bounded DB check plus admission state. During drain only operational paths allowed, no new work. No new common health package. |
| HTTP | Native Express and Nest, Helmet, 64 KiB JSON (no compressed body), 16 KiB headers, initial receive timeouts 10s headers / 15s request, 5s keep-alive. Measure native timeout checking; receive deadline is not execution deadline. |
| Validation/errors | Explicit Zod pipe uses owner schemas; one safe HTTP filter and native parser handling where necessary; status/code/message/requestId, no universal success envelope. Health/auth/edge protocol exceptions explicit. |
| Security | Same-origin, no permissive credentialed CORS or trust-all proxies, no-store, server UUID; preserve active auth Origin/session/rate-limit contract. No generic rate limiter or auth bypass. |
| Version/spec | Native URI `/api/v1` for future product routes; health, `GET /api/me` and native auth protocol remain neutral. OpenAPI artifact and opt-in local docs, no public production docs. No new public game routes in foundation. |
| Telemetry | Shared OBS-D01 capability and existing runtime-logging transition. App owns only native Nest/HTTP integration, no exporter/context/logger framework. |

## 4a. Deployment and integration contract

### Deployment shape and resources

- Retain `infra/images/release/Dockerfile.services` API target, pinned Node/pnpm and pruned production workspace closure. Run compiled `apps/api/dist/src/main.js` as nonroot direct Node PID 1; dev uses current supervised compiler/runtime, not release server or another image builder. Do not copy source/toolchain into release. Explicit pod bind `0.0.0.0:3001`; keep local loopback default. API remains `game-api` Deployment and ClusterIP Service in its existing namespace/profile. No new sidecar or custom controller. Preserve existing nonroot, token/service-link restrictions and namespace/credential custody; verify rendered security and actual image. No new HPA or scaling subsystem. Do not expose a public NodePort or monitoring endpoint.
- Keep dev single replica. Release default unchanged (one); prove two API replicas using existing role-specific override, not a new deployment mode. Retain requests 50m CPU / 384Mi memory, release limit 1024Mi, dev existing memory policy. Measure RSS/heap and cold start under chosen proof workload; not a capacity claim. DB default pool max 5 means 10 maximum configured API connections across two pods, excluding all other roles. Verify aggregate DB connection budget, per-slot pool override, and migration connections before replica proof. No app-local cross-replica authority.
- Migration Job remains external. Existing release migration template uses API image plus `packages/foundation/db/dist/src/migrations/cli.js`, `DATABASE_URL` from DB Secret and command override; preserve the DB package in the actual image while this is an active consumer. No migrations in API startup. Historical migration failure blocks affected native setup, not a reason to bypass migration controls. DB reset/migration demolition belongs to its separate owner and authorization, never this dossier.

### Exact environment cleanup and entrypoint

Source `infra/images/release/release-process-env-shim.mjs` mutates `process.env` by deleting all keys outside its historical allowlist. It was added for old cache strict parsing, omits `NODE_ENV`, `API_STARTUP_TIMEOUT_MS`, `API_SHUTDOWN_TIMEOUT_MS`, managed DB options, cookie prefix and ordinary OTEL configuration. `Dockerfile.services` API target invokes it via `--import`; API no longer constructs cache, and current API, DB and auth Zod readers validate their own fields. Select removal of this preload **from the API CMD**, not extension of the allowlist. Before construction verify actual retained API transitive readers accept unrelated environment, including process runtime config, and run image regression with nondefault supported values. Keep other image consumers unchanged; delete the shim file only by its owner after a complete census. No wholesale deletion of process env in the replacement. OBS-D01 may later require its own native early SDK preload, not this shim.

In `_helpers.tpl` ordinary `offscreen-app.doc.deployment.game-api.release`, remove API-only `GAME_AUTHORITY_MODE`, `GAME_AUTHORITY_ORIGIN`, `GAME_AUTHORITY_SERVICE_TOKEN`, `offscreen-app.env.s3` inclusion and `OFFSCREEN_DEFAULT_RULE_ROOT_HASH`. They belong to removed capabilities; rule-root currently contradicts API's retired-env refusal. Remove obsolete refusal/test only after active API configuration producers are cleaned and checked. Keep `API_HOST`, `API_PORT`, `DATABASE_URL`, relevant package DB settings; add validated startup/shutdown defaults/settings selected in RUNTIME. Preserve `APP_ORIGIN`, Better Auth/GitHub credentials and dev slot cookie prefix until actual AUTHN/WEB cutover. Keep dev supervisor/slot/receipt env separate from app semantics. No broad `envFrom`, no new secrets in image/build args. Never print values. Migration and other roles retain their separately required env. `values.schema.json`, profiles, render fixtures, image guards and exact consumer tests must agree with the resulting contract; do not merely regenerate baselines to hide unrelated differences.

### Probe and termination contract (R1)

| Setting | Development | Release |
| --- | --- | --- |
| Startup HTTP `/api/health/startup` | 5s interval / 2s timeout / 24 failures | Same |
| Liveness HTTP `/api/health/live` | 10s / 2s / 3 failures | Same |
| Readiness HTTP `/api/health/ready` | 10s / 6s / 1 failure | Same |
| DB check budget | <= 5s | <= 5s |
| App startup deadline | 30s | 30s |
| App shutdown deadline | 25s | 25s |
| Pod termination grace | 45s | 30s |
| Dev supervisor child TERM / post-KILL wait | 30s / 5s | N/A |

Success threshold 1. No preStop sleep; app owns <=5s propagation within the absolute 25s. Dev startup probe includes compilation delay; process startup timeout begins at process entry, not compiler start. Preserve other roles' probe values. Ordinary API release currently has TCP readiness; dev HTTP readiness timeout 2s is shorter than existing DB check's 5s. `compile-watch.mjs` currently gives API 10s TERM, worker 40s; select API-specific 30s plus 5s post-KILL, do not change compiler or worker policy. Demonstrate actual parent/child exit and reload. All time figures are proposed conservative starting budgets, subject to measured evidence, not proof of enforcement.

### Routing and counterpart seam

- Direct Service health is the authoritative probe. Current release `game-edge-route.yaml` exposes old game/marker routes and health; local Next rewrites and proxy admit `me`, `auth`, `health`. WEB-D01's [E1 draft](../web-app-foundation/E1-DRAFT.md) proposes the same transitional three families, keeps real sign-in and protected account bridge, refuses retired families. Agree with that transitional contract. Counterpart draft rechecked at `e64a5ca88ce57ebeacf7e7443ba2d1562ca55abb` (blob `3415f0090c697f68a277af40575cf8462d4d381c`): H1 refines Web configuration/admission, retaining the same transitional route families and auth compatibility. This is snapshot evidence, not a dependency lock on the evolving Web draft. Reconcile actual contracts again before coordinated construction or cutover. Do not remove active identity routes on API-only deployment or activate wildcard `/api` routing. WEB/infra owner coordinates obsolete edge marker/fixture retirement, verifies actual competing HTTPRoutes and direct release-Web refusal. Keep existing health forwarding only as transitional compatible surface; narrow/remove public health when counterpart explicitly agrees and internal probes remain reachable. No public Swagger; first real v1 feature activates precise routing with Web and Gateway. No hardcoded proxy hop count.
- `infra/workloads/tests/api-foundation.test.mjs` is about obsolete separate synthetic `api-foundation` binding, **not** ordinary `game-api` health. It asserts a command to removed `dist/src/foundation/main.js`. Do not revive that process or use this test as proof of the new API. Infra/dev owner must classify and retire the obsolete binding and affected baselines under its scope; API proof uses actual ordinary game-api deployment. Shared worker/authority image and other roles' render fixtures remain outside API deletion authority. `pod-bind-smoke.test.mjs` also couples API to retired GA; split/retire its obsolete half under image/infra ownership, retain actual API sibling-network test and explicit closure proof. No unrelated live workload deletion.

### Actual source and proof anchors for the infra owner

| Owner scope | Anchors |
| --- | --- |
| Chart | `infra/workloads/chart/templates/_helpers.tpl` ordinary dev/release API definitions and dev API env; `values.schema.json`, `values.yaml`, `profiles/{development,release}.yaml`; `render.mjs`, `tests/{render,workload-chart,api-foundation,d08-fixture}.test.mjs` and exact fixture changes. |
| Dev | `tools/dev-environments/runtime/compile-watch.mjs` (`resolveRuntimeChildStopTimeoutMs`, stop/reload paths), `test/dev-compile-watch.test.mjs`; actual status/admission and slot owner for readiness. |
| Image | `infra/images/release/Dockerfile.services`, `release-process-env-shim.mjs`, `prepare-runtime-tree.sh`, `production-workspace-closure.mjs`, `test/{dockerfile-guard,image-closure,pod-bind-smoke}.test.mjs`; preserve migration CLI availability and unrelated targets. |
| Gateway/Web | `infra/environments/release/game-edge-route.yaml`, `apps/web/{next.config.ts,proxy.ts}`, WEB-D01 E1 draft; no new route activation during R1. |
| DB and telemetry | `@offscreen/db` config/probe/close already inspected in RUNTIME; OBS-D01 and actual collector admission, no new app exporter. |

## 5. Auth cutover and dependency boundary

The published [AUTHN-D01 offer](FROM-AUTHN-D01-CHATGPT.md) and [AuthN E1 draft](../authn/E1-DRAFT.md) now choose a compatible wire contract. API-D01 accepts the direction as an author proposal: one framework-free Better Auth instance per API process using the bootstrap-owned `@offscreen/db`; native Express 5 auth handler mounted before ordinary body parsing; thin Nest module, guard and current-user controller; no second auth server, DB pool, token authority or Web-side server SDK. Preserve `GET /api/me` as version-neutral, 200 exact `{id,name,email}` from the verified session and shared browser-safe schema, 401 missing/invalid session, 503 known operational unavailability, private/no-store. Unexpected failures are sanitized and fail closed. Pass only the verified minimal actor to owning operations, never infer authority from email, request headers, cookies copied into jobs, or caller-supplied actor. AuthN owns credential/session semantics including proposed fixed seven-day expiry, native refresh behavior and permitted native routes. AUTHZ and the domain own permission decisions. The native auth protocol keeps its own response/redirect/cookie semantics.

The host-only foundation is tested with operational routes; the normal integrated deployable may retain real AuthN adapters after cutover. Remove the old app-owned identity implementation, schema generation and old persistence/interface dependencies only with the package/tooling and Web cutover. Keep real sign-in/account available through the existing bridge until replacement; no unilateral removal/renaming, anonymous private route, fake actor or data deletion. Versioned product routes are activated only with a real consuming feature and exact Web/Gateway admission changes. Explicit coordinated disabling remains an owner decision, not the preferred path. AUTHN/WEB proposals are not formally ratified yet.

**A1 joint gate:** AuthN owns native handler behavior and session/route policy; API owns its ingress/mount, body/receive admission, trusted client-IP integration and process custody; DB owns pool/admission primitives; infra/Web own trusted forwarding paths and peer isolation. Native handler bypasses ordinary JSON parser; native Drizzle access bypasses managed DB admission. Before successor/public activation, prove bounded native auth body/connection use (including chunked input and saturation), no untrusted forwarded-IP attribution, actual shared rate-limit behavior, safe drain including disconnect and distinct 401/503. Keep current bridge safeguards through R1/H1, but do not claim these risks are solved or the raw handler has H1 parser guarantees. Do not add a custom auth framework, separate pool, blanket JSON parser, trust-all proxy or duplicate limiter to close these gaps. Resolve exact supported mechanism with counterpart owners before affected construction. Host-only R1/H1 may progress if the existing path remains safe and unchanged; this does not authorize public AuthN activation.

### Cross-design convergence (2026-12-03)

Reviewed published `main` at `35509d7a91c03c3b8b622f469e18ab8dcdc9ea87`: WEB-D01 E1 draft (`3415f009`), its standalone H1 packet (`d302e980`), AUTHN E1 (`50989d64`) and inbound offer (`126f1bb0`), WRK first Worker (`8f5e0057`) and review (`b0f7f7c0`), TMP design (`e6d9ed83`) and pinned SDK lifecycle (`107d5aec`), OBS stub (`46f19e7b`) and Worker input (`ca3fa568`), AUTHZ stub (`35dfd8ec`), Campaign/Library/Storyteller working visions. Counterpart revisions are evidence, not publication locks or accepted contracts.

| Seam | Selected API position / counterpart convergence |
| --- | --- |
| Shared engineering conventions | Actual app manifests agree TypeScript 5.9.3, Zod 4.6.5, @types/node 22.20.3, shared @offscreen/config. Retain these versions/conventions until a deliberate coordinated change. Web has a legitimate typed profile parser and Vitest/React testing; do not rewrite for symmetry. API/Worker keep tsc and node:test. App-local config validates owned fields and composes package readers; no process.env trimming, common config mega-schema or separate dotenv loader. |
| Health | Shared semantics: local liveness, initialized startup, readiness for selected admitted work, minimal no-store 200/503 payload, no secret details, no remote telemetry dependency. API retains `/api/health/*` for existing consumers; Web `/healthz/{live,ready}` and Worker binding `*z` routes remain framework/role specific. Web can serve public root during API failure; Worker RUNNING alone is not proof of remote polling. Each owner qualifies its own readiness. No shared health package, forced path migration or transitive health fanout. |
| Lifecycle | One signal owner and native close/drain, one resource owner and absolute deadline; no generic runtime layer. Next native server owns signals; Temporal app owns Runtime.install and process signals, temporal-runtime owns native Worker/connection. API uses Nest app.close; never infer borrower settlement or durable success from socket closure. Different measured/selected deadlines are legitimate (API 25s/30s release/45s dev; Worker historical 35s/45s, future real workload sizing open). |
| Observability | API and Worker expect shared standard Pino/OTel facilities, Web server native integration. OBS owns final library choice, service/resource identity, privacy/redaction, process metrics, trace context and flush/export. Native Temporal SDK metrics need one agreed path (internal Prometheus or OTLP, not duplicate exports); no API-local exporter or metrics port by default. Existing collector synthetic-only admission and disabled direct discovery are not ordinary app enrollment. Preserve transitional diagnostics until equivalent safeguards exist. No monitoring dependency in readiness. |
| Feature/workflow ownership | Campaign/Library/Storyteller visions describe application/worker orchestration. Interpret this only as technical composition and transport; cross-owner business orchestration, workflow definitions, admission, transactional publication and provider-spend decisions live in packages. A controller delegates an explicit operation, never starts arbitrary activities or imports worker app. Future Temporal client uses TMP `./client` without loading Worker SDK and only when a real capability needs it; queue/workflow admission defined by the owning package and agreed with worker composition. Worker does not consume API sessions or cookies. |
| Infrastructure custody | API, WEB, WRK/TMP touch the same chart/profile/Dockerfile/dev-tool surfaces. Assign exact role-specific fragments to their owning Changes; shared files and generated fixtures join serially under repository custody, revalidate real render, no broad replacement, no mandatory cross-app publication lock. Existing obsolete authority/synthetic probes retire through infra owners, no reinstatement or unrelated live deletion. Shared toolchain and security defaults; probe timings and native process mechanics remain role-specific. |

No new runtime dependency or app source change from this convergence. AUTHN/WEB/OBS and the campaign owner receive updated API expectations in the existing authored notes. R1 remains the first review scope; not blocked on unrelated counterpart candidates or on real Worker workload registration. A1 activation remains blocked on the concrete auth seam above; O1 on the shared OBS implementation and actual collection path. All source/native behavior remains unqualified. Recheck accepted counterpart seams before affected integration, not every intermediate document edit.

## 6. Evolution order: bounded implementation, not a giant batch

| Milestone | Outcome | Gate |
| --- | --- | --- |
| R1 | Real runtime, native Nest composition, single DB custody, bounded startup/shutdown, three health endpoints, aligned ordinary dev/release deployment and supervisor, remove API-specific obsolete release env/shim. Active auth and existing contracts preserved. | Proposed first independent design review. No OBS/AUTHN redesign, no new libraries required for R1. Source construction and owned native proof separately commissioned. |
| H1 | Native HTTP security, parsing, request ID, error/validation behavior, URI versioning and OpenAPI. Test-only routes. | Follow R1; verify installed library compatibility and native parser/exception/timeout behavior before readiness. Preserve old auth protocol. |
| O1 | Shared observability integration in API, real logs/metrics/traces, redaction and bounded export. | OBS-D01 selected capability and collector enrollment, native evidence. No second telemetry owner. |
| A1 | Retire old auth implementation and obsolete API dependencies/tests; host-only proof and accepted compatible identity integration or owner-authorized disabling. | AUTHN/WEB agreement, active consumer census, safe route/env cutover. AUTHZ first actual protected domain operation; no speculative implementation. |
| E1 joint acceptance | Actual image/ordinary dev and release-shaped API, host-only operational route surface, dependency recovery, drain, two replicas, security/privacy and measured resource envelope. | All selected scoped proofs and counterparty obligations; no full game or scale certification. |

R1 is the smallest coherent improvement and should not wait for full E1. R1 source and infra work may be split into independently safe Changes with explicit integration dependency; no claim that source alone proves native behavior. Coordinate overlapping chart/image/dev work before dispatch. At owner request, the [proposed Change group](../../../changes/open/api-app-foundation/README.md) records bounded source scopes, dependencies, shared ownership and proof responsibility for final portfolio reconciliation. These are pre-ratification proposals only, not dispatchable implementation packets. Do not create a new implementation branch, finalize construction packets or activate dependencies before the applicable design defense and owner ratification. H1/O1/A1 are milestones, not precommissioned successors. No provider calls, live destructive testing or data deletion authorized.

### Proof boundary and actual commands

Run focused existing scripts from the checkout at exact candidate revision (after authorized construction):

```bash
pnpm --filter @offscreen/api... build
pnpm --filter @offscreen/api typecheck
pnpm --filter @offscreen/api test
pnpm --filter @offscreen/api-integration build
pnpm --filter @offscreen/api-integration typecheck
pnpm --filter @offscreen/api-integration test:integration
pnpm repo:module-graph
node --test tools/dev-environments/test/dev-compile-watch.test.mjs
pnpm workload:check
node --test infra/images/release/test/dockerfile-guard.test.mjs
```

These are existing source/offline commands, not observed PASS. Scope `workload:check` results carefully: some existing tests target retired synthetic roles or captured baselines; classify actual inherited failures without weakening active guards. `tools/api-integration/test/bootstrap.test.ts` calls `createApp` with a caller-created DB, only `app.close()` in finally, and asserts exact old config shape. Update that caller to own `database.close()` once, including factory failure, and update expected validated config; map all other actual callers/exports before implementation. Auth tests remain active. Exact native fixture setup/cleanup, namespace ownership and commands are a later commissioned qualification, not permission to run Docker or Kubernetes now. `pod-bind-smoke.test.mjs` launches native Docker containers and is NOT an offline command.

| Proof | Acceptance discriminator |
| --- | --- |
| Startup/config | Invalid config fails before resources/listener; no secret values; custom deadline and NODE_ENV survive release CMD; occupied port/construction fault closes acquired DB once, exits nonzero. No startup migration. |
| Health | Actual listener live/startup 200 while PostgreSQL unavailable, ready 503 within DB deadline; recovery ready 200 same process. No readiness 200 after drain starts even from already-running probe. |
| Signal and drain | Actual child process / keep-alive test: admitted request completes, new work incl raw auth refused 503, DB stays available until HTTP closed, repeated SIGTERM does not extend deadline or close twice; hung shutdown ends nonzero <= selected deadline plus measured scheduler tolerance. Dev supervisor allows normal exit before force-kill. |
| HTTP H1 | Real test-only body/query/param route; parser 400/413/415, strict schema, no invocation after refusal, sanitized 500, native 404/version/health, ingress limits measured, auth regressions and docs off in release. |
| Image/manifest | Render ordinary `game-api` for both profiles; exact probe settings, grace, role-specific environment, no retired API variables or old shim preload; nonroot and actual sibling request; no build secrets/source mounts. Verify migration CLI closure while current Job uses image. |
| Native release-shaped proof | Two API pods share DB with allocated connection budget; independently ready, route via real Service, one drains without new admission, DB loss/recovery without restart storm; inspect restart counts and actual measured memory/CPU/latency. Do not manufacture outage on foreign/shared resources. |
| Observability/auth | O1 actual approved collection path and safe correlation, outage not readiness dependency, no raw secret/payload or cardinality blowup. A1 retired implementation absent, coordinated private access remains verified or unavailable; preserve protocol safety. |

## 7. Freeze recommendation and unresolved items

**Author recommends R1 design freeze for independent review now**, rather than more broad design writing. It is not owner-ratified or construction-ready. The independent reviewer must examine RUNTIME + this consolidated deployment/sequence against exact source, including native Nest/Node shutdown and early-signal behavior, external caller resource ownership, auth preservation, probe budgets and real infra/dev-owner drift. Verify any material contradictions before acceptance. No formal independent defense performed in this conversation.

Before R1 construction packets: inspect actual installed Nest/Node APIs and shutdown ordering, exact app-factory consumer census, actual chart/renderer and dev lifecycle integrations including competing concurrent edits, safe API-only shim removal and migration closure, exact proof fixture design. Resolve these as planner decisions; do not give paid executors open-ended investigation. R1 does not need Swagger, Helmet, Terminus or OBS dependency activation. H1 compatibility/actual parser/native limit verification, OBS-D01 collector admission and AUTHN/WEB cutover remain genuinely separate gates. Existing migration failures and retired infrastructure assumptions may prevent native qualification; record NOT RUN rather than claiming release readiness. No local dirty checkout visibility. No new source or runtime tests performed for design convergence.

## References and provenance

- [Binding architecture laws](../../../../.agents/rules/architecture-boundaries.md), [GUIDANCE](GUIDANCE.md), [cross-cutting app guidance](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md), [owner raw NestJS note](../../../../docs/Denis_stuff_dont_delete/what_does_nestjs_app_look_like_inside_1.md).
- Inspected source at baseline: `apps/api/src/{main.ts,app.ts,app.module.ts,bootstrap/,config/,health/,modules/auth/,runtime-logging.ts,database-token.ts}`, `apps/api/test/`, `apps/api/package.json`, `packages/foundation/db/src/{database.ts,connection/managed-client.ts}`, `apps/web/src/server/session.ts`, `apps/web/src/lib/auth-client.ts`, `infra/workloads/chart/templates/_helpers.tpl`, dev/release profiles and release Dockerfile. Source inspection only; no local dirty worktree visibility.
- Official references: [Nest lifecycle](https://docs.nestjs.com/fundamentals/lifecycle-events), [request lifecycle](https://docs.nestjs.com/faq/request-lifecycle), [Terminus](https://docs.nestjs.com/reliability/terminus), [versioning](https://docs.nestjs.com/techniques/versioning), [exception filters](https://docs.nestjs.com/exception-filters), [Swagger](https://docs.nestjs.com/openapi/introduction), [raw body](https://docs.nestjs.com/faq/raw-body), [Express proxy trust](https://expressjs.com/guide/behind-proxies/), [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), [pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/). These establish mechanisms, not installed-version compatibility or proof.

## Status log

- 2026-12-03 — stub created; inventory and design next.
- 2026-12-03 — owner directed clean reconstruction, deletion instead of blind relocation. E1 candidate drafted at inspected baseline; runtime-first design investigation next. Not ratified, no source changes or tests run.
- 2026-12-03 — runtime design refinement at `7c187e132ac4c709a99e9bfee6f9848391c2c7b4`: explicit bootstrap custody, native Nest close, bounded readiness/drain, no shared lifecycle package, role-specific deployment coordination. R1 proposed, no source edits or runtime tests. See [RUNTIME](RUNTIME.md).
- 2026-12-03 — HTTP transport refinement at `7a82601c97f3bc381980ddfc29fe5078456c08a5`: native request pipeline, bounded JSON, safe errors, schema ownership, proxy/route convergence and OpenAPI; proposed, no source edits or tests. See [HTTP](HTTP.md).

- 2026-12-03 — consolidated author candidate at `e64a5ca88ce57ebeacf7e7443ba2d1562ca55abb`: RUNTIME and HTTP are detailed owners, obsolete contradictory parent proposals removed; ordinary API deployment/entrypoint, probes, migration and Web seams specified. R1 recommended for independent design review; no ratification, construction or native tests.
- 2026-12-03 — parallel design convergence at `35509d7a91c03c3b8b622f469e18ab8dcdc9ea87`: adopt compatible AuthN route direction, qualify borrower settlement and raw-handler bounds, align common conventions, keep native host differences. No new runtime package, no implementation authority.
