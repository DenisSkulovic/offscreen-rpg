# Server stack conventions | Nest, HTTP, authorization, async, SDKs, Temporal, configuration, observability

**Standing:** repository convention, 2026-12-03 ([conventions renewal](../../work/sessions/entries/2026-12-03/repo--engineering-conventions--6b0d3e2a9c4f4e1b8a7d5c3f2e1a9b04.md)). **Load when** writing, planning or reviewing server-side TypeScript: `apps/api`, `apps/worker`, a Node package, an HTTP contract, a Temporal workflow/activity, an external SDK integration or process configuration. Placement is owned by [architecture boundaries](architecture-boundaries.md); general TypeScript and test craft by [code quality](code-quality.md); persistence and Redis by [stack data](stack-data.md). Selected designs (API-D01, AUTHN-D01, OBS-D01, TMP-D01, WRK-D01) own their specific contracts and win over the defaults here.

**Tiers** ([definitions](code-quality.md#convention-tiers)): **B** binding invariant (violation is a finding at the severity its consequence earns), **D** selected project default (deviate only with a stated reason in the Design/Change), **A** advisory pattern.

## NestJS (`apps/api`)

**Shape (D)**, consistent with [API-D01](../../work/designs/archive/api-app-foundation/README.md):

```text
apps/api/src/
  main.ts                    # NestFactory + listen; nothing else
  app.module.ts              # imports feature modules; registers global providers
  config/env.schema.ts       # Zod schema for process env, parsed once
  bootstrap/                 # configure-http.ts, configure-swagger.ts
  health/                    # @nestjs/terminus-style live/ready
  http/                      # global exception filter, Zod validation pipe
  modules/<capability>/
    <capability>.module.ts
    <capability>.controller.ts     # one per route family; several only when families differ
    <capability>.guard.ts          # when the capability needs its own guard
```

- **(B)** A controller method reads **authorize → parse → delegate → map**. No SQL, transactions, retries, provider calls or business decisions in `apps/api` ([law](architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation)).
- **(D)** One Nest module per capability. A package capability is bound with an ordinary provider (`{ provide: StoryService, useFactory: (db) => createStoryService(db), inject: [DATABASE] }`, or `useValue`); domain packages never import `@nestjs/*`. Prefer class tokens or exported `Symbol`/string constants named `SCREAMING_SNAKE` for non-class providers.
- **(D)** Use native Nest mechanisms by name: guards for authentication/coarse access, pipes for parsing, exception filters for error mapping, interceptors only for real cross-cutting response concerns, `ConfigModule`-style validated config, lifecycle hooks (`onModuleInit`, `beforeApplicationShutdown`, `enableShutdownHooks`) and `@nestjs/terminus` for health. No custom decorator that re-implements one of these.
- **(D)** Validation: Nest's built-in `StandardSchemaValidationPipe` with the owner's Zod schema (Zod implements Standard Schema; the Nest pipes page recommends this over a hand-written Zod pipe). No parallel class-validator DTO for the same payload. Request/response schemas live once, in the owning package's browser-safe `./schemas` export. _API-D01 plans a local `http/zod-validation.pipe.ts`; prefer the native pipe unless its error mapping demonstrably cannot be met by the global exception filter (recorded for the API-D01 owner, not silently overridden)._
- **(A)** File names follow Nest's suffix convention (`*.module.ts`, `*.controller.ts`, `*.guard.ts`, `*.filter.ts`, `*.pipe.ts`). These are framework vocabulary, not dumping grounds.

```ts
@Controller('stories')
@UseGuards(SessionGuard)
export class StoriesController {
  constructor(@Inject(STORY_SERVICE) private readonly stories: StoryService) {}

  @Post()
  async create(
    @CurrentUser() user: User,
    @Body(new StandardSchemaValidationPipe(createStorySchema))
    body: CreateStory,
  ) {
    const result = await this.stories.create({ ownerId: user.id, ...body }); // package enforces ownership
    if (result.kind === 'limit-reached')
      throw new ConflictException('story-limit-reached');
    return toStoryResponse(result.story);
  }
}
```

## HTTP contracts and errors

- **(D)** Resource-oriented paths, plural nouns, kebab-case segments, camelCase JSON fields, ISO-8601 UTC timestamps, string IDs. Status codes carry meaning: 201 + `Location` for creation, 204 for empty success, 400 malformed, 401 unauthenticated, 403 authenticated but forbidden, 404 for both absent and not-visible-to-caller resources when existence is private, 409 state conflict, 412/428 for revision preconditions when used, 422 only if the contract distinguishes semantic validation, 429 limits, 503 dependency unavailable.
- **(D)** Error bodies use **RFC 9457 Problem Details** (`application/problem+json`, `type`, `title`, `status`, `detail`, plus a stable machine `code` extension) produced by one global exception filter. Owner decision 2026-12-03; this fills API-D01's open error model. Never return stack traces, SQL, provider messages or internal identifiers in `detail`.
- **(B)** Every request body, query and param is parsed at the boundary; size limits are explicit; unknown keys in mutation bodies are rejected (`.strict()`) unless the contract says otherwise.
- **(D)** Lists are bounded: `limit` with a server maximum and an opaque cursor (see [stack data](stack-data.md#queries)). Mutations that a client may retry carry an idempotency key or a natural idempotent identity (`PUT` to a client-chosen UUID).
- **(D)** OpenAPI is generated from the code (API-D01 `configure-swagger.ts`), not hand-maintained. Deeper API decisions: [api-contract-design](../skills/api-contract-design/SKILL.md) skill.

## Security and authorization

- **(B)** Deny by default. Authentication (who) is a guard; **authorization (may this principal do this to this object) is enforced in the owning package operation**, scoped in the query itself (`where owner_id = $principal`), not by a pre-check followed by an unscoped read. A route without an explicit public marker requires a session.
- **(B)** Object-level checks on every object reference from the client (IDs in path, body and query). Return 404 rather than 403 when revealing existence would leak information.
- **(B)** [AUTHZ-D01 E1](../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1): protect nested/aggregate/cache and independently mounted resource reads, domain effects and publication in the owning operation. Durable tasks carry scoped admitted identity, not user impersonation; recheck current rights at each sensitive effect. AuthN, object authorization, ENT, domain invariants and financial admission are distinct; no generic AuthZ workspace, browser or model authority.
- **(B)** Secrets come from the environment/secret store, are parsed once in config and never logged, put in URLs, cache keys, error bodies or client bundles.
- **(B)** Better Auth (AUTHN-D01) owns sessions, OAuth, CSRF and cookies. No homemade session, token or password handling.
- **(D)** Cookies `HttpOnly`, `Secure`, `SameSite=Lax` unless the auth library sets stricter values; CORS is an explicit origin allowlist; `helmet` defaults; trust client IP only through configured trusted proxies.
- Depth: [security-architecture-review](../skills/security-architecture-review/SKILL.md), [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

## Async TypeScript and external SDKs

- **(B)** No floating promises: every promise is awaited, returned, or explicitly handled (`void task.catch(log)` only for true fire-and-forget with a logged failure). No `async` callbacks where the caller ignores the promise (`array.forEach(async …)`, event emitters).
- **(B)** Every outbound network call has a deadline: `AbortSignal.timeout(ms)` or the SDK's native timeout option, and propagates the caller's `AbortSignal` when one exists. No unbounded retries; retry only idempotent operations, with capped exponential backoff and jitter, preferably the SDK's native retry setting rather than a local loop.
- **(D)** Independent awaits run together (`Promise.all`); unbounded fan-out over user-sized input is chunked. Use `Promise.allSettled` only when partial success is the contract.
- **(D)** Use the vendor SDK directly from the owning package (`@temporalio/*`, `@aws-sdk/client-s3`, `redis`, `pg`, provider SDKs). Wrap it only to enforce a real application invariant (authorization, spend fence, idempotency, redaction) in a named function of the capability; no generic `XClient`/`XAdapter` facade over the whole SDK, no wrapper solely for mocking. Tests fake at the network boundary or use the SDK's own test utilities.
- **(B)** A paid or side-effecting provider call is preceded by its spend/idempotency fence and its outcome is recorded even when the result is ambiguous ([spending](spending.md)).

## Temporal, messaging and background work

- **(B)** Workflows are deterministic: no I/O, `node:*`, DOM or package SQL/provider imports; activities are imported as types only (`proxyActivities<typeof activities>`); use `@temporalio/workflow` APIs (`sleep`, `condition`, `uuid4`, `patched`). Workflows live in `src/workflows/` behind a `./workflows` export; the worker uses `workflowsPath` in development and a prebuilt `bundleWorkflowCode` bundle in production.
- **(B)** Activities are idempotent or guarded by the operation's own idempotency key (Temporal's guidance: workflow run ID + activity ID, enforced by the service the activity calls); they call ordinary package functions and carry explicit `startToCloseTimeout` and retry policy. Business logic never lives only inside an activity.
- **(D)** Use the SDK directly (`Client`, `NativeConnection`, `Worker.create`, `worker.run()`), as TMP-D01 selects. Workflow IDs are meaningful business keys (`story-<id>-generate-<operationId>`) so duplicate starts are rejected natively. Version workflow changes with `patched`/worker versioning, never by editing in-flight logic.
- **(D)** No message broker until a real consumer exists. When one does, use the broker's native client and semantics (consumer groups, ack after commit, dead-letter) from the owning package; publish from the database transaction through an outbox only when the publish must be atomic with a state change. No universal job/envelope/bus layer.
- Depth: [durable operations](../knowledge/durable-operations.md), [transactional-correctness-review](../skills/transactional-correctness-review/SKILL.md).

## Object storage

- **(D)** S3-compatible storage through `@aws-sdk/client-s3` (and `@aws-sdk/s3-request-presigner` for browser transfer) from the owning package. Keys are opaque, server-generated and prefixed by capability (`library/<documentId>/<revisionHash>`); they are never authorization. Large browser uploads/downloads use short-lived presigned URLs issued after an authorization check. Conditional writes (`IfNoneMatch: '*'`) for write-once objects. The database row, not the object's existence, is the business record.

## Configuration

- **(B)** Configuration comes from environment variables, validated once at startup with a Zod schema in the composition root (`config/env.schema.ts`), failing fast with a message that names the variable but never echoes a secret. Packages receive typed values as function/constructor parameters; packages never read `process.env`.
- **(D)** Names are `SCREAMING_SNAKE`, grouped by owner prefix (`DATABASE_URL`, `REDIS_URL`, `TEMPORAL_ADDRESS`, `AUTH_SECRET`). Defaults only for local development values that are safe; production-required values have no default. `.env.example` documents each variable; `.env*` files with real values are never committed.
- **(D)** No configuration framework, layered config files or runtime feature-flag service until a real need; a boolean env var is a feature flag.

## Observability

- **(D)** One shared Pino logger and OpenTelemetry setup per process (OBS-D01). Log structured objects with a stable message (`logger.info({ storyId, durationMs }, 'story created')`); never interpolate data into the message string.
- **(B)** Never log secrets, tokens, cookies, full prompts, provider payloads, player-authored text or personal data; redact at the logger configuration. Metric labels are low-cardinality (no user/story IDs).
- **(D)** Log at boundaries and decisions, not every function: request completion (pino-http), job start/finish, refused authorization, retries, and unexpected errors with `err`. Expected domain refusals are `info`/`warn`, not `error`.
- Depth: [observability-design-review](../skills/observability-design-review/SKILL.md).

## Infrastructure and delivery

- **(D)** Native tooling first: official `Dockerfile` patterns (multi-stage, non-root, `turbo prune` for workspace closure), Helm for Kubernetes manifests, health probes that never depend on remote services for liveness, migrations as a separate release step. Selected and under-review designs (INFRA-D01, DEV-D01, [committee pass 04](../../work/designs/committee/foundation-renewal/pass-04.md)) own the actual platform; this file adds no platform requirement.
- **(D)** Each installed infrastructure component has a named owner and an intended consumer in the roadmap; a component with neither is a candidate for removal, decided by the owner, never by an agent.

## Recognizable anti-patterns (review triggers)

`BaseService`/`BaseRepository`/`AbstractHandler` hierarchies · a `utils` module wrapping `fetch` with retries for every caller · catch-log-rethrow at every layer · `try { … } catch { return null }` hiding failures · `process.env.X` read inside a package · string-built SQL with interpolated input · authorization performed in the controller and skipped by a second caller · a "manager"/"orchestrator" class whose methods each call one SDK method · custom retry/timeout loops around an SDK that already offers both · sleeping/polling where the SDK provides an awaitable or signal.

## References

[NestJS docs](https://docs.nestjs.com/) (controllers, providers, modules, pipes, exception filters, lifecycle events, Terminus) · [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) · [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · [Temporal TypeScript SDK](https://docs.temporal.io/develop/typescript) · [AWS SDK for JavaScript v3 S3](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/) · [typescript-eslint no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/).
