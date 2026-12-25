# Server stack conventions | Nest, HTTP, authorization, async, SDKs, Temporal, configuration, observability

**Owns:** the repository's conventions for server-side TypeScript: `apps/api`, `apps/worker`, Node packages, HTTP contracts, Temporal workflows and activities, external SDK integrations and process configuration; load it when writing, planning or reviewing any of those. **Does not own:** placement ([architecture boundaries](architecture-boundaries.md)), how a file is written ([TypeScript](typescript.md)), tests ([testing](testing.md)), persistence and Redis ([stack data](stack-data.md)), or the specific contracts in the [system requirements](../../docs/system/README.md), which win over the defaults here.

**Tiers** ([definitions](code-quality.md#convention-tiers)): **B** binding invariant (violation is a finding at the severity its consequence earns), **D** selected project default (deviate only with a stated reason in the design proposal, issue record or PR), **A** advisory pattern.

## NestJS (`apps/api`)

**Shape (D):**

```text
apps/api/src/
  main.ts                    # telemetry then server bootstrap
  start-api.ts, start-release-api.ts, dev-main.ts, admin-dev-main.ts   # the other ways to start it
  app.ts / app.module.ts     # createApp() and dynamic root module for tests/hosts
  config/                    # env schema, host TLS, telemetry
  host/                      # the process: start, connections, drain and exit
  observation/               # request logs, metrics and traces
  openapi/                   # the generated description of the API
  health/
  http/                      # middleware and its order, pipes; problems/ and limits/
  modules/<capability>/      # one folder per product capability, not per technical layer
    <capability>.module.ts
    <capability>.controller.ts       # one per route family; several when families differ
    <capability>.providers.ts        # when operation tokens/dependency types are shared or substantial
    <capability>.guard.ts              # only when the capability needs its own guard
```

- **(B)** Capability-oriented organization. Group by product capability (`story-play`, `collections`, `auth`), not by arbitrary technical layers (`services/`, `repositories/`, `entities/`) under each capability. A controller method reads **authorize → parse → delegate → map**. No SQL, transactions, retries, provider calls or business decisions in `apps/api` ([law](architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation)).
- **(B)** Nest classes hold HTTP work only (controllers, guards, filters, shutdown hooks). Product work is the injected services of the packages, created by each package's module and bound here through providers ([service structure](service-structure.md)). No injectable that only forwards to a package service.
- **(D)** One Nest module per capability. Bind package services with native providers: `@Injectable()` classes when they carry real HTTP-adjacent responsibility; the service class itself, or a `Symbol` token, with `useValue` / `useFactory` for a package service. Straightforward one-off registrations stay in the feature module. Use `<capability>.providers.ts` when operation bindings, tokens and dependency types are shared across controllers or are substantial enough to distract from routing. Controllers are not the home of unrelated feature-wide provider configuration. Process-wide connection composition belongs in `host/` (for example `StoryRuntimeService`), not in feature modules. No dependency registries, command buses, or provider factories that exist only to hide a readable `useValue`.
- **(D)** Use native Nest mechanisms by name: guards for authentication/coarse access, pipes for parsing, exception filters for error mapping, interceptors only for real cross-cutting response concerns, validated config parsed once outside packages, lifecycle hooks (`onModuleInit`, `beforeApplicationShutdown`, `enableShutdownHooks`) and `@nestjs/terminus` for health. Vocabulary: controller, guard, filter, provider, runtime, configuration, dependencies — not vague architecture nouns.
- **(D)** Validation: Nest's built-in `StandardSchemaValidationPipe` (`VALIDATE` in `http/validation.pipe.ts`) with the owning package's Zod schema. Zod implements Standard Schema; schemas live once in the package's browser-safe `./schemas` export. No parallel class-validator DTO for the same payload. The global Problem Details filter maps validation and domain refusals.
- **(D)** Tests: existing `createApp` option seams stay until a maintenance issue revises them. Future Nest tests should prefer native provider overrides when that avoids adding a production option whose only purpose is test substitution. This convention does not require installing `@nestjs/testing` or migrating the current suite.
- **(A)** File names follow Nest suffixes (`*.module.ts`, `*.controller.ts`, `*.guard.ts`, `*.filter.ts`) plus honest job names (`*.providers.ts`, `*.rules.ts`, `*.mapper.ts`). These are vocabulary, not dumping grounds.
- **(A)** Review expectations: the controller delegates rather than implementing domain behavior; a new provider names a real responsibility; no layer only forwards; a human can find the route, dependency token and owning package operation from the module and controller; file names match contents.

**Reference controllers (current source):**

- Reads, with a list and its cursor: `apps/api/src/modules/story-play/story-reading.controller.ts`.
- Commands, which carry a key and refuse by name: `apps/api/src/modules/story-play/story-play.controller.ts`.
- A read across packages and its cache headers: `apps/api/src/modules/collections/collections.controller.ts`.

A handler should be understandable from its decorators and function body alone.

## HTTP contracts and errors

- **(D)** Resource-oriented paths, plural nouns, kebab-case segments, camelCase JSON fields, ISO-8601 UTC timestamps, string IDs. Status codes carry meaning: 201 + `Location` for creation, 204 for empty success, 400 malformed, 401 unauthenticated, 403 authenticated but forbidden, 404 for both absent and not-visible-to-caller resources when existence is private, 409 state conflict, 412/428 for revision preconditions when used, 422 only if the contract distinguishes semantic validation, 429 limits, 503 dependency unavailable.
- **(D)** Error bodies use **RFC 9457 Problem Details** (`application/problem+json`, `type`, `title`, `status`, `detail`, plus a stable machine `code` extension) produced by one global exception filter. Never return stack traces, SQL, provider messages or internal identifiers in `detail`.
- **(B)** Every request body, query and param is parsed at the boundary; size limits are explicit; unknown keys in mutation bodies are rejected (`.strict()`) unless the contract says otherwise.
- **(B)** A route that changes state says in its requirement what a repeat of the same request does.
- **(D)** Lists are bounded: `limit` with a server maximum and an opaque cursor (see [stack data](stack-data.md#queries)). Mutations that a client may retry carry an idempotency key or a natural idempotent identity (`PUT` to a client-chosen UUID).
- **(D)** OpenAPI is generated from the code, not hand-maintained: describe a route with `@DescribeRoute`, then rewrite `apps/api/openapi.json`, which is also where to look a route up ([study and try the API](../../docs/guides/api.md)). Deeper API decisions: [api-contract-design](../skills/api-contract-design/SKILL.md) skill.

## Security and authorization

- **(B)** Deny by default. Authentication (who) is a guard; **authorization (may this principal do this to this object) is enforced in the owning package operation**, scoped in the query itself (`where owner_id = $principal`), not by a pre-check followed by an unscoped read. A route without an explicit public marker requires a session.
- **(B)** Object-level checks on every object reference from the client (IDs in path, body and query). Return 404 rather than 403 when revealing existence would leak information.
- **(B)** [Resource authorization](../../docs/system/identity-and-access.md#authorization): protect nested/aggregate/cache and independently mounted resource reads, domain effects and publication in the owning operation. Durable tasks carry scoped admitted identity, not user impersonation; recheck current rights at each sensitive effect. AuthN, object authorization, ENT, domain invariants and financial admission are distinct; no generic AuthZ workspace, browser or model authority.
- **(B)** Secrets come from the environment/secret store, are parsed once in config and never logged, put in URLs, cache keys, error bodies or client bundles.
- **(B)** Better Auth owns sessions, OAuth, CSRF and cookies ([identity and access](../../docs/system/identity-and-access.md#authentication)). No homemade session, token or password handling.
- **(D)** Cookies `HttpOnly`, `Secure`, `SameSite=Lax` unless the auth library sets stricter values; CORS is an explicit origin allowlist; `helmet` defaults; trust client IP only through configured trusted proxies.
- Depth: [security-architecture-review](../skills/security-architecture-review/SKILL.md), [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

## Async TypeScript and external SDKs

- **(B)** No floating promises: every promise is awaited, returned, or explicitly handled (`void task.catch(log)` only for true fire-and-forget with a logged failure). No `async` callbacks where the caller ignores the promise (`array.forEach(async …)`, event emitters).
- **(B)** Every outbound network call has a deadline: `AbortSignal.timeout(ms)` or the SDK's native timeout option, and propagates the caller's `AbortSignal` when one exists. No unbounded retries; retry only idempotent operations, with capped exponential backoff and jitter, preferably the SDK's native retry setting rather than a local loop.
- **(B)** A response or a unit of work with no natural end ends when the process begins to drain, and a test drains with one open.
- **(B)** Every edge states its time limit and its size limit in the [Bounds](requirement-sets.md) of the unit that owns it: a server, a pool, a client, a provider. A library's default that we rely on is written down as our limit.
- **(D)** Independent awaits run together (`Promise.all`); unbounded fan-out over user-sized input is chunked. Use `Promise.allSettled` only when partial success is the contract.
- **(D)** Use the vendor SDK directly from the owning package (`@temporalio/*`, `@aws-sdk/client-s3`, `redis`, `pg`, provider SDKs). Wrap it only to enforce a real application invariant (authorization, spend fence, idempotency, redaction) in a `*.client.ts` class that exposes only the operations we need; no facade over the whole SDK, no wrapper solely for mocking. Tests fake at the network boundary or use the SDK's own test utilities.
- **(B)** A paid or side-effecting provider call is preceded by its spend/idempotency fence and its outcome is recorded even when the result is ambiguous ([spending](spending.md)).

## Temporal, messaging and background work

- **(B)** Workflows are deterministic: no I/O, `node:*`, DOM or package SQL/provider imports; activities are imported as types only (`proxyActivities<typeof activities>`); use `@temporalio/workflow` APIs (`sleep`, `condition`, `uuid4`, `patched`). Workflows live in the package's `src/worker/` behind a `./workflows` export; the worker uses `workflowsPath` in development and a prebuilt `bundleWorkflowCode` bundle in production.
- **(B)** Activities are idempotent or guarded by the operation's own idempotency key (Temporal's guidance: workflow run ID + activity ID, enforced by the service the activity calls); each calls one method of an injected package service, and they carry explicit `startToCloseTimeout` and retry policy. Business logic never lives only inside an activity.
- **(D)** Use the SDK directly (`Client`, `NativeConnection`, `Worker.create`, `worker.run()`). Workflow IDs are meaningful business keys (`story-<id>-generate-<operationId>`) so duplicate starts are rejected natively. Version workflow changes with `patched`/worker versioning, never by editing in-flight logic.
- **(D)** No message broker until a real consumer exists. When one does, use the broker's native client and semantics (consumer groups, ack after commit, dead-letter) from the owning package; publish from the database transaction through an outbox only when the publish must be atomic with a state change. No universal job/envelope/bus layer.
- Depth: [durable operations](../knowledge/durable-operations.md), [transactional-correctness-review](../skills/transactional-correctness-review/SKILL.md).

## Object storage

- **(D)** S3-compatible storage through `@aws-sdk/client-s3` (and `@aws-sdk/s3-request-presigner` for browser transfer) from the owning package. Keys are opaque, server-generated and prefixed by capability (`library/<documentId>/<revisionHash>`); they are never authorization. Large browser uploads/downloads use short-lived presigned URLs issued after an authorization check. Conditional writes (`IfNoneMatch: '*'`) for write-once objects. The database row, not the object's existence, is the business record.

## Configuration

- **(B)** Configuration comes from environment variables, validated once at startup with a Zod schema in the composition root (`config/env.schema.ts`, read by a `*.rules.ts` beside it), failing fast with a message that names the variable but never echoes a secret. Packages receive typed values as function/constructor parameters; packages never read `process.env`.
- **(D)** Names are `SCREAMING_SNAKE`, grouped by owner prefix (`DATABASE_URL`, `REDIS_URL`, `TEMPORAL_ADDRESS`, `AUTH_SECRET`). Defaults only for local development values that are safe; production-required values have no default. `.env.example` documents each variable; `.env*` files with real values are never committed.
- **(D)** No configuration framework, layered config files or runtime feature-flag service until a real need; a boolean env var is a feature flag.

## Observability

- **(B)** One shared Pino logger and OpenTelemetry setup per process ([observability package](../../packages/foundation/observability/REQUIREMENTS.md)). A package reports through the logger its host gives it, never through `console`: such a line has no service, no trace and no redaction, and reaches no log store. [How a log call is written](typescript.md#logging).
- **(D)** Names: a tracer or meter is `offscreen.<area>`, a metric or attribute `offscreen.<area>.<name>` unless a semantic convention names it, a span `{verb} {object}` in lowercase.
- **(B)** Never log secrets, tokens, cookies, full prompts, provider payloads, participant-authored text or personal data; redact at the logger configuration. Metric labels are low-cardinality (no user/story IDs).
- **(D)** Log at boundaries and decisions, not every function: request completion (pino-http), job start/finish, refused authorization, retries, and unexpected errors with `err`. Expected domain refusals are `info`/`warn`, not `error`.
- Depth: [observability-design-review](../skills/observability-design-review/SKILL.md).

## Infrastructure and delivery

- **(D)** Native tooling first: official `Dockerfile` patterns (multi-stage, non-root, `turbo prune` for workspace closure), Helm for Kubernetes manifests, health probes that never depend on remote services for liveness, migrations as a separate release step. The [compatibility and delivery](../../docs/system/compatibility-and-delivery.md) and [engineering environment](../../docs/system/engineering-environment.md) requirements own the actual platform; this file adds no platform requirement.
- **(D)** Each installed infrastructure component has a named owner and an intended consumer in the roadmap; a component with neither is a candidate for removal, decided by the owner, never by an agent.

## Recognizable anti-patterns (review triggers)

`BaseService`/`BaseRepository`/`AbstractHandler` hierarchies · a `utils` module wrapping `fetch` with retries for every caller · catch-log-rethrow at every layer · `try { … } catch { return null }` hiding failures · `process.env.X` read inside a package · string-built SQL with interpolated input · authorization performed in the controller and skipped by a second caller · a "manager"/"orchestrator" class whose methods each call one SDK method · custom retry/timeout loops around an SDK that already offers both · sleeping/polling where the SDK provides an awaitable or signal.

## References

[NestJS docs](https://docs.nestjs.com/) (controllers, providers, modules, pipes, exception filters, lifecycle events, Terminus) · [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) · [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · [Temporal TypeScript SDK](https://docs.temporal.io/develop/typescript) · [AWS SDK for JavaScript v3 S3](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/) · [typescript-eslint no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/).
