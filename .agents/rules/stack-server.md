# Server stack conventions | Nest, HTTP, authorization, async, SDKs, Temporal, configuration, observability

**Standing:** repository convention. **Load when** writing, planning or reviewing server-side TypeScript: `apps/api`, `apps/worker`, a Node package, an HTTP contract, a Temporal workflow/activity, an external SDK integration or process configuration. Placement is owned by [architecture boundaries](architecture-boundaries.md); general TypeScript and test craft by [code quality](code-quality.md); persistence and Redis by [stack data](stack-data.md). The maintained [technical specifications](../../docs/technical/README.md) (HTTP API and client contracts, identities and access, observability, Temporal, agent worker) own their specific contracts and win over the defaults here.

**Tiers** ([definitions](code-quality.md#convention-tiers)): **B** binding invariant (violation is a finding at the severity its consequence earns), **D** selected project default (deviate only with a stated reason in the design proposal, issue record or PR), **A** advisory pattern.

## NestJS (`apps/api`)

**Shape (D):**

```text
apps/api/src/
  main.ts                    # telemetry then server bootstrap
  server.ts                  # process wiring: database, auth, story runtime, listen
  app.ts / app.module.ts     # createApp() and dynamic root module for tests/hosts
  config/                    # env schema, host TLS, telemetry
  bootstrap/                 # HTTP wiring, logging, database lifecycle, story-runtime composition
  health/
  http/                      # Problem Details filter, validation helpers, refusal codes
  modules/<capability>/      # one folder per product capability, not per technical layer
    <capability>.module.ts
    <capability>.controller.ts       # one per route family; several when families differ
    <capability>.providers.ts        # when operation tokens/dependency types are shared or substantial
    <capability>.guard.ts              # only when the capability needs its own guard
```

- **(B)** Capability-oriented organization. Group by product capability (`story-play`, `collections`, `auth`), not by arbitrary technical layers (`services/`, `repositories/`, `entities/`) under each capability. A controller method reads **authorize → parse → delegate → map**. No SQL, transactions, retries, provider calls or business decisions in `apps/api` ([law](architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation)).
- **(B)** Classes only where Nest or lifecycle requires them (`@Injectable()` guards, filters, shutdown hooks, admission dependency providers). Ordinary product work stays as typed package functions bound through providers; do not manufacture injectable services that only forward arguments to a package function.
- **(D)** One Nest module per capability. Bind package operations with native providers: `@Injectable()` classes when they carry real HTTP-adjacent responsibility; `Symbol` or string tokens with `useValue` / `useFactory` for operation tables and runtime dependency bags. Straightforward one-off registrations stay in the feature module. Use `<capability>.providers.ts` when operation bindings, tokens and dependency types are shared across controllers or are substantial enough to distract from routing. Controllers are not the home of unrelated feature-wide provider configuration. Process-wide connection composition belongs in `bootstrap/` (for example `createStoryRuntime`), not in feature modules. No dependency registries, command buses, or provider factories that exist only to hide a readable `useValue`.
- **(D)** Use native Nest mechanisms by name: guards for authentication/coarse access, pipes for parsing, exception filters for error mapping, interceptors only for real cross-cutting response concerns, validated config parsed once outside packages, lifecycle hooks (`onModuleInit`, `beforeApplicationShutdown`, `enableShutdownHooks`) and `@nestjs/terminus` for health. Vocabulary: controller, guard, filter, provider, runtime, configuration, dependencies — not vague architecture nouns.
- **(D)** Validation: Nest's built-in `StandardSchemaValidationPipe` (via `http/validation.ts` `VALIDATE` / `VALIDATE_SEMANTIC`) with the owning package's Zod schema. Zod implements Standard Schema; schemas live once in the package's browser-safe `./schemas` export. No parallel class-validator DTO for the same payload. The global Problem Details filter maps validation and domain refusals.
- **(D)** Tests: existing `createApp` option seams stay until a maintenance issue revises them. Future Nest tests should prefer native provider overrides when that avoids adding a production option whose only purpose is test substitution. This convention does not require installing `@nestjs/testing` or migrating the current suite.
- **(A)** File names follow Nest suffixes (`*.module.ts`, `*.controller.ts`, `*.guard.ts`, `*.filter.ts`) plus honest job names (`*.providers.ts`, `story-runtime.ts`, `command-dependencies.ts`). These are vocabulary, not dumping grounds.
- **(A)** Review expectations: the controller delegates rather than implementing domain behavior; a new provider names a real responsibility; another service layer would add meaningful value; a human can find the route, dependency token and owning package operation from the module and controller; file names match contents.

**Reference controllers (current source):**

- List/read without side effects: `apps/api/src/modules/stories/stories.controller.ts` (`GET stories/home`, `GET stories`).
- Quotes: `apps/api/src/modules/story-play/quotes.controller.ts`.
- Observational reads and status: `apps/api/src/modules/story-play/reads.controller.ts`.
- Catalogue previews: `apps/api/src/modules/collections/collections.controller.ts`.

A handler should be understandable from its decorators and function body alone.

## HTTP contracts and errors

- **(D)** Resource-oriented paths, plural nouns, kebab-case segments, camelCase JSON fields, ISO-8601 UTC timestamps, string IDs. Status codes carry meaning: 201 + `Location` for creation, 204 for empty success, 400 malformed, 401 unauthenticated, 403 authenticated but forbidden, 404 for both absent and not-visible-to-caller resources when existence is private, 409 state conflict, 412/428 for revision preconditions when used, 422 only if the contract distinguishes semantic validation, 429 limits, 503 dependency unavailable.
- **(D)** Error bodies use **RFC 9457 Problem Details** (`application/problem+json`, `type`, `title`, `status`, `detail`, plus a stable machine `code` extension) produced by one global exception filter. Never return stack traces, SQL, provider messages or internal identifiers in `detail`.
- **(B)** Every request body, query and param is parsed at the boundary; size limits are explicit; unknown keys in mutation bodies are rejected (`.strict()`) unless the contract says otherwise.
- **(D)** Lists are bounded: `limit` with a server maximum and an opaque cursor (see [stack data](stack-data.md#queries)). Mutations that a client may retry carry an idempotency key or a natural idempotent identity (`PUT` to a client-chosen UUID).
- **(D)** OpenAPI is generated from the code, not hand-maintained. Deeper API decisions: [api-contract-design](../skills/api-contract-design/SKILL.md) skill.

## Security and authorization

- **(B)** Deny by default. Authentication (who) is a guard; **authorization (may this principal do this to this object) is enforced in the owning package operation**, scoped in the query itself (`where owner_id = $principal`), not by a pre-check followed by an unscoped read. A route without an explicit public marker requires a session.
- **(B)** Object-level checks on every object reference from the client (IDs in path, body and query). Return 404 rather than 403 when revealing existence would leak information.
- **(B)** [Resource authorization](../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1): protect nested/aggregate/cache and independently mounted resource reads, domain effects and publication in the owning operation. Durable tasks carry scoped admitted identity, not user impersonation; recheck current rights at each sensitive effect. AuthN, object authorization, ENT, domain invariants and financial admission are distinct; no generic AuthZ workspace, browser or model authority.
- **(B)** Secrets come from the environment/secret store, are parsed once in config and never logged, put in URLs, cache keys, error bodies or client bundles.
- **(B)** Better Auth owns sessions, OAuth, CSRF and cookies ([identities and access](../../docs/technical/platform/identities-and-access.md)). No homemade session, token or password handling.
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
- **(D)** Use the SDK directly (`Client`, `NativeConnection`, `Worker.create`, `worker.run()`), as the [Temporal infrastructure](../../docs/technical/platform/temporal-infrastructure.md) specification selects. Workflow IDs are meaningful business keys (`story-<id>-generate-<operationId>`) so duplicate starts are rejected natively. Version workflow changes with `patched`/worker versioning, never by editing in-flight logic.
- **(D)** No message broker until a real consumer exists. When one does, use the broker's native client and semantics (consumer groups, ack after commit, dead-letter) from the owning package; publish from the database transaction through an outbox only when the publish must be atomic with a state change. No universal job/envelope/bus layer.
- Depth: [durable operations](../knowledge/durable-operations.md), [transactional-correctness-review](../skills/transactional-correctness-review/SKILL.md).

## Object storage

- **(D)** S3-compatible storage through `@aws-sdk/client-s3` (and `@aws-sdk/s3-request-presigner` for browser transfer) from the owning package. Keys are opaque, server-generated and prefixed by capability (`library/<documentId>/<revisionHash>`); they are never authorization. Large browser uploads/downloads use short-lived presigned URLs issued after an authorization check. Conditional writes (`IfNoneMatch: '*'`) for write-once objects. The database row, not the object's existence, is the business record.

## Configuration

- **(B)** Configuration comes from environment variables, validated once at startup with a Zod schema in the composition root (`config/env.schema.ts`), failing fast with a message that names the variable but never echoes a secret. Packages receive typed values as function/constructor parameters; packages never read `process.env`.
- **(D)** Names are `SCREAMING_SNAKE`, grouped by owner prefix (`DATABASE_URL`, `REDIS_URL`, `TEMPORAL_ADDRESS`, `AUTH_SECRET`). Defaults only for local development values that are safe; production-required values have no default. `.env.example` documents each variable; `.env*` files with real values are never committed.
- **(D)** No configuration framework, layered config files or runtime feature-flag service until a real need; a boolean env var is a feature flag.

## Observability

- **(D)** One shared Pino logger and OpenTelemetry setup per process ([native observability](../../docs/technical/platform/observability-native-infrastructure.md)). Log structured objects with a stable message (`logger.info({ storyId, durationMs }, 'story created')`); never interpolate data into the message string.
- **(B)** Never log secrets, tokens, cookies, full prompts, provider payloads, player-authored text or personal data; redact at the logger configuration. Metric labels are low-cardinality (no user/story IDs).
- **(D)** Log at boundaries and decisions, not every function: request completion (pino-http), job start/finish, refused authorization, retries, and unexpected errors with `err`. Expected domain refusals are `info`/`warn`, not `error`.
- Depth: [observability-design-review](../skills/observability-design-review/SKILL.md).

## Infrastructure and delivery

- **(D)** Native tooling first: official `Dockerfile` patterns (multi-stage, non-root, `turbo prune` for workspace closure), Helm for Kubernetes manifests, health probes that never depend on remote services for liveness, migrations as a separate release step. The [deployment and compatibility](../../docs/technical/platform/deployment-and-compatibility.md) and [developer environments](../../docs/technical/platform/developer-environments.md) specifications own the actual platform; this file adds no platform requirement.
- **(D)** Each installed infrastructure component has a named owner and an intended consumer in the roadmap; a component with neither is a candidate for removal, decided by the owner, never by an agent.

## Recognizable anti-patterns (review triggers)

`BaseService`/`BaseRepository`/`AbstractHandler` hierarchies · a `utils` module wrapping `fetch` with retries for every caller · catch-log-rethrow at every layer · `try { … } catch { return null }` hiding failures · `process.env.X` read inside a package · string-built SQL with interpolated input · authorization performed in the controller and skipped by a second caller · a "manager"/"orchestrator" class whose methods each call one SDK method · custom retry/timeout loops around an SDK that already offers both · sleeping/polling where the SDK provides an awaitable or signal.

## References

[NestJS docs](https://docs.nestjs.com/) (controllers, providers, modules, pipes, exception filters, lifecycle events, Terminus) · [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) · [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · [Temporal TypeScript SDK](https://docs.temporal.io/develop/typescript) · [AWS SDK for JavaScript v3 S3](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/) · [typescript-eslint no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/).
