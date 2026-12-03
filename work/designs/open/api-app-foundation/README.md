# API-D01 | API app production foundation

**Standing:** E1 design candidate, proposed 2026-12-03. Not ratified, ready or commissioned. No source change, data deletion, live operation or dependency installation is authorized by this dossier.
**App:** `apps/api` · **Initial entry:** main `a202807a1` · **Inspected baseline:** `811a757af9a96dd31d7e787436a4ad3643c728b4`.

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
| `src/app.ts` | Merge/delete or keep only a genuine testable factory | One place to construct and configure Nest. Delete empty `CreateAppOptions` and redundant error handling. No API public export for tests unless real consumer requires it. |
| `src/bootstrap/bootstrap.ts` | Rewrite | Remove generic `StartApiOptions`, `startApi` callback framework and overlapping cleanup. Preserve cleanup guarantees with explicit resource ownership. |
| `src/bootstrap/database-lifecycle.ts` | Retain responsibility, simplify | Database package owns pool internals. App owns binding and closes once after HTTP drain; do not make a new pool or lifecycle package. |
| `src/database-token.ts` | Keep if needed | One ordinary DI token, no duplicate database registration. |
| `src/bootstrap/configure-http.ts` | Rewrite | Conventional Express/Nest configuration; remove retired game/auth-specific ad hoc middleware only at coordinated cutover. Preserve body limit, no-store sensitive response policy, and origin protections for every surviving consumer. |
| `src/config/env.schema.ts` | Rewrite | Zod remains the validation owner. Remove retired-document refusal after active manifest/shim/env census and cleanup, not before. |
| `src/health/{health.module,health.controller}.ts` | Rewrite/retain small | Native Terminus integration if compatible; independent liveness, DB readiness, shutdown state. No duplicate pool. |
| `src/runtime-logging.ts` | Rewrite | Keep structured logging/redaction behavior, not a large API event catalogue or unnecessary classifiers. Use the existing logging owner if suitable; compare with native Nest logger and maintained logging/OTel libraries before adding a replacement. |
| `src/modules/auth/auth.ts`, `config.ts`, `identity.ts` | Retire from app | No blind move. AUTHN-D01 must independently decide library, storage, policy and resolver implementation. Extract only specific proven code by its own accepted plan. |
| `src/modules/auth/auth.guard.ts`, `auth.module.ts` | Retire legacy coupling; reintroduce when real AuthN provider exists | Thin Nest guard and module are correct patterns. Do not invent fake principal/provider or retain a dead folder. |
| `src/modules/auth/identity.controller.ts` | Retire with identity cutover | `/api/me` is feature content; replace with AUTHN-D01's supported identity contract. |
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
    app.module.ts
    bootstrap/
      bootstrap.ts
      configure-http.ts
      configure-swagger.ts
    config/
      env.schema.ts
    health/
      health.module.ts
      health.controller.ts
    http/
      filters/          # only a real exception filter
      middleware/       # only real request context/security middleware
      pipes/            # only real schema-validation integration
    database-token.ts   # if required by native DI
    # one real DB binding/lifecycle owner, exact file after implementation mapping
    # one logging/telemetry initialization point
  test/                # real unit/HTTP/process tests and test-only fixture controller
  package.json
  tsconfig.json
```

No empty `modules/auth`, `interceptors`, `guards`, `services`, `repositories`, `entities`, `utils`, or other placeholder tree. Add each real capability module when it has a provider/controller. A request controller authorizes at the HTTP boundary, parses, delegates to a package, maps the result. Shared request/response schema belongs to the capability's browser-safe exports. Domain rules, SQL, transactions, business authorization and provider calls stay outside apps. `infra/images/release/Dockerfile.services` remains the image owner; no duplicate app Dockerfile or new CLI build stack for aesthetics.

## 4. Runtime and HTTP decisions proposed for E1

**Runtime refinement:** [RUNTIME.md](RUNTIME.md) selects the concrete R1 design (composition, startup, health, signal ownership, shutdown, dev/release budgets and proof). Where its runtime decisions differ from the earlier proposals below, the refinement takes precedence. Not ratified or commissioned.

### Runtime/configuration

- Retain Nest + Express, TypeScript NodeNext and pnpm workspace. Use `NestFactory.create`, normal constructor DI, native lifecycle hooks and explicit imports. No dynamic module discovery. A native dynamic module or `useValue` binding is acceptable when needed to inject a real externally constructed resource; no second DI container.
- Validate configuration before acquiring resources or binding a port. Use existing Zod and `@offscreen/db` config; do not read process env in controllers. Pod explicitly binds `0.0.0.0:3001`; keep existing loopback default for standalone local process. Secrets not logged, defaults explicit, invalid values cause nonzero exit. Runtime auth secrets are not required by the final featureless pod. Keep present env compatibility until the coordinated cutover; remove release env shim only if all actual consumers are reconciled in its owner scope.
- Exactly one DB instance per API pod from `@offscreen/db`; no raw `pg` or Drizzle in the app after auth exit. No migrations at startup. Compose only the resources the foundation actually uses. Readiness is the DB dependency witness; the process may listen while DB is unavailable, remaining unready, and recover without a restart. Validate the DB configuration eagerly but do not require a successful connection to bind. Reconcile this explicitly with dev tooling and migration gating. Migrations remain independently owned.
- Choose one custody model before coding: explicit bootstrap owns the DB acquisition until successful app construction; thereafter a single Nest shutdown binding owns it. On failure before handover close only acquired resources; on failure after handover close the app and its binding, not the database twice. If framework construction fails before returning an app, bootstrap must still release its acquired DB. Use plain try/finally or catch; preserve primary error and record secondary cleanup failure. Prove real failures, not just mocks. No generic resource registry or startup stage state machine.

### Lifecycle/health

- Keep `/api/health/live` and `/api/health/ready` as **version-neutral** paths to avoid gratuitous probe churn. Add `/api/health/startup` only if a distinct startup condition is needed; for E1 liveness after successful HTTP initialization is sufficient for the startup probe. Liveness does not query DB, DNS or other remote services. Readiness returns 503 during dependency failure or draining; 200 only when initialized, not draining and dependency probe succeeds. No secrets or raw driver messages in health payloads. Bound DB check below probe timeout using the existing DB owner; no unbounded health check fanout.
- Prefer native Terminus if its compatible release supports the required custom DB indicator and shutdown behavior. Use `enableShutdownHooks()` once and framework hooks. SIGTERM: mark unready immediately; allow bounded endpoint propagation, stop accepting new requests/close listener, allow admitted requests to finish within budget, close DB and telemetry, exit. Readiness alone is not a drain. Confirm native Nest/Node disposal order and keep-alive handling before choosing the minimal extra code; prove connection reuse/new admission behavior. No shutdown coordinator package. Never pretend a forced timeout completed business work.
- Proposed starting operational budget: 30s pod termination grace, 5s endpoint propagation, up to 20s drain/cleanup, 5s reserve. Measure and refine rather than claim this is a throughput result. HTTP body/header and DB-operation deadlines must fit the applicable phase; longer feature work belongs in separately designed async execution. An orderly completed shutdown exits 0; failed/expired cleanup is observable and does not claim successful drain.

### HTTP pipeline and security

**HTTP refinement:** [HTTP.md](HTTP.md) specifies the concrete transport design, source ownership, ingress/security boundaries, validation/error model, versioning/OpenAPI and proof. It supersedes conflicting HTTP proposals below; not ratified or commissioned.

- Native Express adapter and Nest middleware/guards/interceptors/pipes/filters. Use normal parser with explicit 64 KiB JSON limit and finite header/request timeouts; no blanket raw-body capture. Future signature webhooks select raw body deliberately. Preserve supported auth raw-handler ordering until cutover. Reject malformed JSON, excess body (413), unsupported media types for body-requiring feature routes, and invalid input (400). Test header/body timeout behavior; choose concrete Node server values after checking actual gateway limits and installed Node/Nest API before commissioning.
- Use maintained Helmet security headers, disable Express identification header; same-origin application by default, no permissive credentialed CORS. CORS is not CSRF protection. No trust-all forwarded headers: leave Express `trust proxy` false until actual ingress hops/overwrite/network reachability are verified and explicitly configured. AuthN successor owns browser credential/CSRF policy and sign-in rate limiting. No pretend authentication guard or fake identity. During transition preserve existing active security, including origin checks and session verification.
- Request identity: generate a bounded server request ID or validated tracing correlation, return it in a response header. Never treat arbitrary caller-supplied identity as authority. Log method, route template where resolved, status, duration, request/trace ID, safe error kind; do not log URL query, tokens, cookies, body, raw DB errors or user identity by default. Early middleware/parser rejection and 404 must be observable, not just successful controller requests. Avoid redundant interceptor and middleware collecting the same request metrics.
- Use one maintained Zod/Nest integration or a narrow native `PipeTransform` over a passed Zod schema. Capability schema is the single source, no duplicate `class-validator`/Zod DTO. Explicit validation at request-bound DTOs; test fixture exercises body, params and query. Fail safe rather than silently accepting unknown fields on mutation DTOs. Response schema/mapping belongs to the capability. No global fake pipe that claims to validate arbitrary unannotated data. No generic DTO framework.
- One Nest exception filter where necessary. Proposed stable JSON error contract `{ statusCode, code, message, requestId }`; public 400/401/403/404/413/429/503 and generic 500 codes, safe fixed messages and optional sanitized field-level validation details only. Unknown errors are 500 with no stack or internal details. Preserve transport status and protocol headers; do not wrap successful responses in universal envelopes. Apply the same safe format to parser errors using actual middleware order and tests; do not assume Nest filters see every native error. Auth handler protocol remains library-owned during transition.
- Native URI versioning: future product controllers `/api/v1/...`; explicit `VERSION_NEUTRAL` for operational health. No mass rename of transitional identity routes. Use `@nestjs/swagger`, generate documented routes after versioning, provide OpenAPI JSON artifact in build/test and local development docs opt-in; production Swagger UI and raw document endpoints disabled by default (not merely hidden from UI). Never expose auth secrets or operational credentials. Keep a single source of schema truth and verify generated spec matches the fixture and actual routing. Library version/peer compatibility and Zod-to-OpenAPI integration must be checked before dependency installation.

### Observability and deployment

- [OBS-D01](../observability/README.md) owns shared logging/metrics/tracing SDK setup, initialization order, propagation, redaction, exporter configuration and bounded shutdown. API supplies service identity, binds the Nest logger and HTTP instrumentation, and owns transport-level signals and lifecycle ordering. See [API expectations](../observability/FROM-API-D01-CHATGPT.md). Existing safe logging may remain transitional; do not implement a second SDK/bootstrap or enable application export until the shared owner and infrastructure admission are selected. Current base collector accepts synthetic signals, not general app enrollment. No provider calls.
- Shared release Dockerfile already binds port 3001 and runs `node ... apps/api/dist/src/main.js` as non-root. Keep one production image/entrypoint, no source mounts or dev toolchain in release. Current release `_helpers.tpl` API readiness is TCP and injects `OFFSCREEN_DEFAULT_RULE_ROOT_HASH`, `GAME_AUTHORITY_*` and object-storage configuration; current dev API uses HTTP `/api/health/ready`. These are real mismatches with the new foundation and require infra-owner coordination. Check release env shim, migration Job and actual current profile render before editing. Do not rewrite common infrastructure or remove foreign resources as part of this design.
- Both profiles: HTTP startup/liveness/readiness probes with explicit timeout, interval, threshold, graceful period and readiness semantics. Preserve dev/release namespace and ownership isolation. Start from existing API memory request 384Mi and release limit 1024Mi; measure actual RSS/heap and resource requests under the bounded qualification before reducing. Replica count 1 dev, demonstrate two release-shaped replicas with no shared process-local authority. DB aggregate pool budget must fit database capacity; no automatic HPA/KEDA or rate-limit store without measured need. No live operations until separately authorized.

## 5. Auth cutover and dependency boundary

The new auth package is not a dumping ground. [AUTHN-D01](../authn/README.md) decides Better Auth reuse, session semantics, actor identity, storage/schema tooling and safe HTTP integration. [AUTHZ-D01](../authz/README.md) decides access policy, not this app. [WEB-D01](../web-app-foundation/README.md) coordinates the remaining browser sign-in/sign-out and server session consumer. API-D01 may build/test the runtime foundation while these are unresolved. Final removal must be an atomic compatible cutover or explicitly disabled private web/auth flows; never leave a private page accessible unauthenticated, broken credentials assumed valid, or legacy route alias that leaks access. Retire current `/api/me` and `/api/auth/*` only after all active consumers and deployment secret/env dependencies are mapped. No database/account data deletion or migration changes here. Future AuthN adapter uses Nest DI/guard, not domain logic in app. Test authenticated routing with real successor only when commissioned; E1 no-feature final target does not manufacture an actor implementation.

## 6. Evolution order and proof

| Stage | Bounded outcome | Discriminating evidence |
| --- | --- | --- |
| A | Runtime: one composition, validated config, single DB custody, native lifecycle | Build/typecheck; invalid config no listen; startup construction/listen failure releases resources once; real child process signal and exit; no DB migration on startup. |
| B | HTTP security and contract pipeline | Test-only Nest controller and real HTTP requests for valid/invalid DTO, oversized/malformed body, unknown route, sanitized 500, header policy, request ID, origin policy; no product routes introduced. |
| C | Health and observability | Healthy DB gives readiness 200; DB loss readiness 503 while liveness 200; recovery without restart; trace/log correlation and redaction, telemetry backend absent/down not fatal. |
| D | Versioning/OpenAPI | Fixture versioned route resolves only as specified, neutral health unchanged, spec matches routes/schema, release docs inaccessible. |
| E | Coordinated auth/residual cutover | Active consumer census; explicit WEB/AUTHN agreement or safe disable; retired endpoints return 404, no auth SDK/schema generation/identity resolution in API app; no data deletion. Retain active auth negative proof until cutover. |
| F | Dev/release deployment and qualification | Render actual Helm profiles; image build/start non-root; HTTP probes; SIGTERM in owned pod with in-flight controlled request; DB outage/recovery; two replicas; no secret leakage; measured resource envelope. |

Stages are engineering milestones, not a fixed number of Changes. A–D may proceed independently of authentication cutover when the existing live contract is preserved. E and F may be grouped with counterpart owners where needed. Source plan must map current consumers, exact package versions, lockfile, specific test runner and affected infra paths; no open-ended executor investigations. Use provider-free tests. `pnpm --filter @offscreen/api build`, `typecheck`, `test`, `pnpm repo:module-graph` and scoped Helm rendering are initial gates; exact native commands/fixtures, resource ownership, cleanup and evidence belong to commissioned Change/qualification. Runtime and native tests NOT RUN at design checkpoint.

## 7. Freeze criteria and remaining material decisions

Before construction packets are ready: verify current app/source drift; resolve native lifecycle order and timeout behavior (including pre-return construction failures); verify compatible versions for Terminus, Swagger, Zod integration, Helmet and telemetry; inspect DB probe/close and pool budget; map complete active auth imports, tool fixtures, Web and deployment config; obtain infra-owner alignment for probes and stale release env, including migration role. Design the first bounded runtime milestone without waiting for unrelated domain packages. Resolve actual shared seam before deleting it. No sweeping dependency replacements, database data deletion or implementation authority implied.

Before E1 acceptance: all selected stages complete, no active old auth implementation in app, operational-only routes proven, no new auth bypass or tenant/data exposure, app closure limited to technical dependencies, positive and negative process/HTTP/native proofs tied to exact revision, known limits recorded. An independently reviewed design and owner ratification are required where material architecture changes apply; this candidate is not the independent defense.

## References and provenance

- [Binding architecture laws](../../../../.agents/rules/architecture-boundaries.md), [GUIDANCE](GUIDANCE.md), [cross-cutting app guidance](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md), [owner raw NestJS note](../../../../docs/Denis_stuff_dont_delete/what_does_nestjs_app_look_like_inside_1.md).
- Inspected source at baseline: `apps/api/src/{main.ts,app.ts,app.module.ts,bootstrap/,config/,health/,modules/auth/,runtime-logging.ts,database-token.ts}`, `apps/api/test/`, `apps/api/package.json`, `packages/foundation/db/src/{database.ts,connection/managed-client.ts}`, `apps/web/src/server/session.ts`, `apps/web/src/lib/auth-client.ts`, `infra/workloads/chart/templates/_helpers.tpl`, dev/release profiles and release Dockerfile. Source inspection only; no local dirty worktree visibility.
- Official references: [Nest lifecycle](https://docs.nestjs.com/fundamentals/lifecycle-events), [request lifecycle](https://docs.nestjs.com/faq/request-lifecycle), [Terminus](https://docs.nestjs.com/reliability/terminus), [versioning](https://docs.nestjs.com/techniques/versioning), [exception filters](https://docs.nestjs.com/exception-filters), [Swagger](https://docs.nestjs.com/openapi/introduction), [raw body](https://docs.nestjs.com/faq/raw-body), [Express proxy trust](https://expressjs.com/guide/behind-proxies/), [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), [pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/). These establish mechanisms, not installed-version compatibility or proof.

## Status log

- 2026-12-03 — stub created; inventory and design next.
- 2026-12-03 — owner directed clean reconstruction, deletion instead of blind relocation. E1 candidate drafted at inspected baseline; runtime-first design investigation next. Not ratified, no source changes or tests run.
- 2026-12-03 — runtime design refinement at `7c187e132ac4c709a99e9bfee6f9848391c2c7b4`: explicit bootstrap custody, native Nest close, bounded readiness/drain, no shared lifecycle package, role-specific deployment coordination. R1 proposed, no source edits or runtime tests. See [RUNTIME](RUNTIME.md).
- 2026-12-03 — HTTP transport refinement at `7a82601c97f3bc381980ddfc29fe5078456c08a5`: native request pipeline, bounded JSON, safe errors, schema ownership, proxy/route convergence and OpenAPI; proposed, no source edits or tests. See [HTTP](HTTP.md).
