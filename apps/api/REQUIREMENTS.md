# API requirements

Component requirements of `apps/api`, ID prefix `API`. **Owns:** the HTTP contract every route keeps (admission, authentication, bounds, validation, responses and errors), the request telemetry and the process lifecycle of the host. **Does not own:** product behavior (the [product pages](../../docs/product/README.md)), authorization decisions, business rules, SQL and workflows (the owning packages), session issuance and verification ([Authn](../../packages/platform/authn/REQUIREMENTS.md)), what telemetry is exported and admitted ([Observability](../../packages/foundation/observability/REQUIREMENTS.md) and the Collector configuration), and release ingress and TLS (the Gateway). The source map, route inventory, development notes and known gaps are in the [README](README.md); request and response schemas are the owning packages' `./schemas` exports.

## Purpose

The HTTP host the browser talks to: it admits and authenticates each request, bounds and validates it, delegates to the owning package's operation and maps the result to a stable HTTP contract, and it owns the process lifecycle around them. Consumers: the browser through the Web application, the Web server's session read, and local developer and operator tools.

## Required behavior

**Composition.** Constrained by the [`apps/api` architecture law](../../.agents/rules/architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation) and [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).

- **API-1** A handler validates its input, calls one owning package operation and maps the result. The API holds no business rule, SQL, transaction control, retry or provider call. (inspection)
- **API-2** The release entry point has no developer inspection or staff routes. When either inspection setting is present, even empty, it refuses to start before it starts telemetry or opens a connection.
- **API-3** Developer inspection and the unfiltered story archive exist only in `development-poc`, and staff routes only in the local staff entry point. Elsewhere their routes do not exist and answer `404`.
- **API-4** While the story settings are absent, or the story runtime lacks the starter content or writer route a story route needs, that route answers `503` `unavailable` and calls no operation.
- **API-67** The local staff entry point starts only when the checkout, the ordinary database login and the staff database login match its local profile and the staff login holds exactly the granted privileges. Otherwise it refuses to start, and no staff pool remains open.

**Configuration.** Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).

- **API-5** Configuration is read from the process environment and validated once, at startup. If any setting is invalid, startup fails before the listener opens.
- **API-6** A configuration failure names the invalid settings, never their values or file contents.
- **API-7** The settings of one capability are all absent or all valid. A partial set refuses startup.
- **API-8** A retired setting that is present refuses startup.
- **API-9** Where the local TLS certificate and key are configured, the API serves HTTPS with them; where neither is configured, plain HTTP. One without the other, or an unreadable pair, refuses startup.

**Admission.** Constrained by [authentication](../../docs/system/identity-and-access.md#authentication), [trust boundaries](../../docs/system/security-boundaries.md#trust-boundaries) and [performance and capacity](../../docs/system/performance-and-capacity.md#required-behavior). Every refusal in this group is made before any operation is called and changes nothing.

- **API-10** A request matches a route only by its exact method and path: there is no trailing-slash, letter-case or `HEAD` alias of a route. Any other request under `/api`, including a retired route, answers `404` `not_available`.
- **API-11** If a state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api` carries an `Origin` other than the configured Web origin, it answers `403` `invalid_origin` as Problem Details. The authentication routes are excluded; Authn checks their origin ([AN-30](../../packages/platform/authn/REQUIREMENTS.md)), and the billing webhook is excluded because Stripe sends no `Origin` and its signature authenticates it (API-77).
- **API-12** A body larger than its route's limit answers `413` and is not read past the limit. A body that is not `application/json`, or is content-encoded, on a route that takes JSON answers `415`. Malformed JSON answers `400`.
- **API-13** On a route with the larger body limit, a request without a session cookie answers `401` before its body is read.
- **API-14** Every path parameter, query field and body is validated against the owning package's schema before the handler runs. A failure answers `400`, or `422` on a route that declares semantic validation. Identifiers are canonical lowercase UUIDs.
- **API-15** The session is checked before the request's parameters and body are validated.

**Authentication.** Constrained by [authentication](../../docs/system/identity-and-access.md#authentication) and [authorization](../../docs/system/identity-and-access.md#authorization).

- **API-16** Every route requires a verified session unless it is declared public. A route declared neither way requires a session.
- **API-17** The public routes are exactly the health probes and three Better Auth operations: social sign-in, the GitHub callback and sign-out. No other path under `/api/auth` reaches the SDK.
- **API-18** A missing, expired or revoked session answers `401`, and an unavailable identity store `503`. An unexpected failure of the session lookup never authenticates.
- **API-19** Only the request's cookie header is passed to session verification.
- **API-20** The operation receives only the verified session's user as the actor. An actor named in the body, a header or the query is never read.
- **API-21** The API authorizes no resource itself: the owning operation does, and the API maps its refusal. A resource the caller may not read and a missing one answer the same `404` body, byte for byte apart from its request id.
- **API-22** `GET /api/me` returns only the session user's own browser-safe projection defined by [Authn](../../packages/platform/authn/REQUIREMENTS.md), including the session incarnation tag.
- **API-68** The session user can change their own display settings and no one else's ([AN-55, AN-56](../../packages/platform/authn/REQUIREMENTS.md)). An unknown setting or value answers `400` and changes nothing. `(not built)`
- **API-23** Every route that reads or changes story state requires exactly one `X-Offscreen-Owner` header carrying the session incarnation tag. A missing header answers `428` `web_owner_required`, a malformed or duplicated one `400` `web_owner_malformed`, and a tag unequal to the verified session's `409` `web_owner_changed`, which tells the client to fence its session scope and is not a domain conflict.
- **API-24** An event stream carries the tag as the `owner` query field instead, because a browser event source cannot send headers; the same refusals apply.
- **API-25** Work that outlives the guard, such as an event stream or a staff disclosure, looks the session up again before it releases a response or a batch, and stops when that session is no longer the one that opened it.
- **API-26** Developer inspection and staff routes run their additional server-side checks (allow-list, grant, the story's opt-in) before the operation, and a subject the caller is not granted answers the same `404` as a missing one. The rules are owned by [operator and developer access](../../docs/system/identity-and-access.md#operator-and-developer-access) and the owning packages.
- **API-74** In `development-poc`, with `PREVIEW_SUBSCRIBER_REDIS_URL` naming a Redis user other than the cache's, the API receives the Worker's live previews and offers them to developer inspection ([SP-181](../../packages/domain/story-play/REQUIREMENTS.md#best-effort)); a failing or unavailable preview connection never stops the API or any route. Without the setting no preview exists.

**Rate limits.** Constrained by [performance and capacity](../../docs/system/performance-and-capacity.md#required-behavior).

- **API-27** Story creation and every command that starts Storyteller work are limited per account and per client address. A request over a limit answers `429` `rate_limited` with `Retry-After` and starts no work.
- **API-28** Every other authenticated route is limited per account and every public route per client address, so no route is unlimited.
- **API-29** A limit holds across all API processes that share the process Redis (`REDIS_URL`). Without `REDIS_URL`, and while Redis is unavailable or fails a count, each process enforces the same limits on its own. `REDIS_URL` alone is a complete setting (API-7); the story settings require it.
- **API-30** The client address is the socket's, or the `X-Forwarded-For` address added by the configured number of trusted proxy hops. A forwarded address beyond those hops is ignored, and with no trusted hop configured the header is ignored.

**Commands.** Constrained by [command identity](../../docs/system/data-integrity.md#required-behavior) and [unknown outcomes](../../docs/system/durability-and-recovery.md#required-behavior).

- **API-31** A story command carries the identity Story Play defines for it ([SP-16, SP-22, SP-41](../../packages/domain/story-play/REQUIREMENTS.md#continuing-a-story)): a start carries the actor's client key; a choice names its story, passage and option; a retry names the failed attempt. Each command also carries the maximum the participant was shown ([SP-32](../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step)). The API mints no command identity and signs no quote. `(not built)`
- **API-32** `202` means the command was durably admitted and its consequence may still be unsettled; an identical repeat returns the same step, also as `202`. `200` on a command means the owner has committed its result. Each command route declares which of the two it returns.
- **API-33** If starting the admitted work fails after the command was acknowledged, the command still answers `202` with its step, and one fixed warning without error text is logged; the owning package's reconciliation starts the work.
- **API-78** `POST /api/stories/:storyId/passages/:number/illustration` with the maximum the story view reported asks for an illustration of that passage ([SP-208 to SP-212](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)): it is a story command (API-31 to API-33), answers `202` with the illustration's identity, and an identical repeat returns the same illustration.

**Responses.** Constrained by [what a response carries](../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries).

- **API-34** A success body carries only the fields of the route's public response schema; members of an operation's result that the schema does not name, such as its status discriminant, are not sent.
- **API-35** Every response under `/api` carries `Cache-Control` with `no-store` (a route may add `private`).
- **API-36** Every response carries `X-Content-Type-Options: nosniff`, a `Content-Security-Policy` that forbids framing by other origins, and no `X-Powered-By`.
- **API-37** No response carries CORS headers: the API serves only its own Web origin.
- **API-79** `GET /api/stories/:storyId/passages/:number/illustration?owner=` (an `<img>` sends no header, so the owner tag is the `owner` query parameter, as for the event stream) answers a shown illustration's stored image bytes with the content type Story Play read ([SP-217](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)), `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. Every case Story Play answers `not_found` is the same `404` problem as a missing story. Illustrations are generated only through the scripted generator in `development-poc`; live illustrations are disabled.

**Event streams.** Constrained by [authorization](../../docs/system/identity-and-access.md#authorization) and [what a response carries](../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries).

- **API-38** A player stream message names the resource and its view version and carries no content. A client that sees a hint, reconnects or receives a heartbeat showing a changed version reads the resource. A heartbeat proves only that the connection is alive. The messages are Story Play's progress events ([Story Play](../../packages/domain/story-play/REQUIREMENTS.md)); the API adds no field and no event id. (inspection)
- **API-39** A stream whose source fails ends without sending anything from the failure. A stream that cannot be opened is refused before any stream byte is sent.
- **API-40** On the developer stream, only a timeline record moves the event id, and a heartbeat repeats the last timeline id, so a reconnect resumes after the last record seen.

**Provider events.** Constrained by [effect identity](../../docs/system/data-integrity.md#required-behavior) and [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior). The Worker claims recorded events ([WRK-9](../worker/REQUIREMENTS.md#required-behavior)).

- **API-70** When a provider delivers an event by webhook, the API checks the delivery's signature with that provider's secret before anything else; a delivery with a missing or invalid signature is refused and nothing is recorded. Stripe is the one provider today (API-77, [BIL-11](../../packages/commerce/billing/REQUIREMENTS.md)).
- **API-71** A verified event is recorded durably, once per provider event identity, by the package that owns the provider ([BIL-13](../../packages/commerce/billing/REQUIREMENTS.md) for Stripe), for that package to process. The API answers success only after the record commits, and a repeated delivery of a recorded event answers success without a second record.

**Errors.** Constrained by [trust boundaries](../../docs/system/security-boundaries.md#trust-boundaries).

- **API-41** Every error response under `/api` is RFC 9457 Problem Details (`application/problem+json`) with `type`, `title`, `status` and a stable `code` from the one closed refusal table in the source. This includes refusals made before routing and by the authentication mount.
- **API-42** An error body carries nothing from the exception, the input, a library, the database or a provider. Its only other field is `requestId`, and, where a refusal carries one, the maximum (`maximum_changed`). (not built: `launch_unknown` with `certainAfter` is still returned)
- **API-43** A thrown value the API does not classify answers `500` `internal_error`. Each `5xx` writes one log record holding only its code, status and request id.
- **API-44** If a failure happens after the response started, the response ends with no diagnostic payload.
- **API-45** A `429`, and a `503` `content_busy`, carry `Retry-After`.
- **API-46** The status codes mean the following, and never what the last column says. After an unknown outcome the client reads the same operation ([unknown outcomes](../../docs/system/durability-and-recovery.md#required-behavior)). (inspection)

| Status              | Meaning                                                                                                             | What it must not mean                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 400, 413, 415, 422  | The body, identifier or media type failed validation                                                                | Permission to send a corrected paid command under a new id                   |
| 401                 | No valid session; the operation was not called                                                                      | A reason to retry as a new command under a new session                       |
| 404                 | Missing, or not readable by this caller; one identical concealed body                                               | A way to infer another user's data, or proof that a command was not admitted |
| 409                 | The frozen id, a version fence, a stale selection or a changed session incarnation refused it, told apart by `code` | Permission to overwrite blindly or invent a new id                           |
| 428                 | The session incarnation tag is missing                                                                              | Permission to replay the old action after bootstrapping                      |
| 429                 | This caller exceeded a limit of this route or stream                                                                | A limit for every other route, or a reason for an automatic mutation retry   |
| 503, transport loss | Unavailable or unknown; possibly before the effect, possibly committed                                              | Proof that nothing happened, or proof that a command settled                 |

**Request identity and telemetry.** Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry).

- **API-47** Each request gets a server-generated id, returned in an `X-Request-Id` header on every response. A caller-supplied `X-Request-Id` is never used.
- **API-48** Each request writes one terminal log record when its response finishes or its connection closes: the request id, method, status, duration and the route template when it has one. A completed `5xx` is logged at error; a request the client abandoned is `request aborted` at info.
- **API-49** Each request records one duration observation, in seconds, when its response finishes or its connection closes, whether or not it is logged, distinguishing a completed from an aborted request.
- **API-50** The route attribute is the template the framework matched, and only from the API's fixed route list, never anything built from the URL. It is absent for unmatched URLs, unlisted routes and refusals made before a route matched. A matched route does not mean its controller ran.
- **API-51** In development only, each request gets one server span. It joins the W3C `traceparent` the request carries, and never reads `tracestate` or `baggage`, so a page Web renders and the API requests it makes are one trace ([WEB-41](../web/REQUIREMENTS.md)); only Web's server sets that context, because the release route and Web's development forwarding remove it from browser requests ([workloads WL-15](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior), [WEB-55](../web/REQUIREMENTS.md)). Selected operations inside a request get one child span each, whose outcome is `returned` or `threw`; `returned` is not success. Any other span is dropped before the export queue.
- **API-52** A log record written while a request is handled carries that request's trace and span identifiers.
- **API-69** In development, when a request starts a durable execution, the execution carries the request's trace context, so the Worker's unit of that execution continues the same trace ([WRK-42, WRK-59](../worker/REQUIREMENTS.md#required-behavior)). It carries only `traceparent`, only while the API records the request's span, and makes no span for the start.
- **API-53** The database pools report their state from the moment they open until they close: the runtime pool from startup, the staff pool once its login is accepted.

**Health.** Constrained by [health](../../docs/system/observability-and-operability.md#health).

- **API-54** Liveness is served outside `/api` and answers from the process alone, without touching any dependency.
- **API-55** Readiness is served outside `/api`, checks only the database, reports not ready while the check fails and ready again once it passes. Its duration is bounded by the database probe deadline ([Db](../../packages/foundation/db/REQUIREMENTS.md)). Optional dependencies (cache, telemetry) never affect it.
- **API-56** The probes are not routed by the Gateway. (inspection)

**Lifecycle.** Constrained by [durability and recovery](../../docs/system/durability-and-recovery.md#required-behavior).

- **API-57** When shutdown begins (SIGTERM or SIGINT), readiness answers not ready from then on, and the listener stops accepting connections. Taking the pod out of routing before the signal is the workload's ([removed from routing before stopping (WL-16)](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).
- **API-58** Once the listener stops, admitted requests and admitted authentication and staff work drain, and new authentication work answers `503`. The database pools close only after that drain, and telemetry is flushed last.
- **API-59** A failed startup writes one fixed log record, closes whatever it had opened, flushes telemetry and exits nonzero.
- **API-60** An unhandled rejection or uncaught exception writes one fixed log record and ends the process with a nonzero exit. There is no restart inside the process.

**Compatibility.** Constrained by [rollout](../../docs/system/compatibility-and-delivery.md#rollout).

- **API-61** During a rollout the API accepts every request the previous Web release sends. A field or route is removed only after no released Web version uses it. (inspection)

**Public surface.** The package's compiled entries, imported through its own name.

- **API-72** `@offscreen/api/app` exports at runtime exactly `SERVER_TIMEOUTS` and `createApp`, and nothing else.
- **API-73** `@offscreen/api/config` exports at runtime exactly `readConfig`, `readInspectionConfig`, `readPreviewSubscriberUrl`, `readStoryArchiveEnabled` and `readStoryConfig`, and nothing else.

**Billing.** Constrained by [customer payments](../../docs/system/financial-integrity.md#required-behavior). [Billing](../../packages/commerce/billing/REQUIREMENTS.md) owns the operations.

- **API-75** The billing routes exist only when the billing settings are configured ([BIL-1](../../packages/commerce/billing/REQUIREMENTS.md)); otherwise they answer `404` `not_available`. The three settings are one capability (API-7), and a key that is not a test-mode key refuses startup.
- **API-76** `GET /api/billing`, `POST /api/billing/checkout`, `POST /api/billing/portal` and `POST /api/billing/refresh` require a session and the owner tag (API-23) and act only for the session's user; they take no body, and no field names an account, a price or a customer. `GET` and `refresh` answer `200` with the view; `checkout` and `portal` answer `200` with the Stripe URL. `already_subscribed` and `no_customer` answer `409`, `retry_later` `503` with `Retry-After`, and `failed` `502` `billing_failed`.
- **API-77** `POST /api/billing/webhook` needs no session, owner tag or `Origin`. It reads its `application/json` body as raw bytes, at most 256 KiB, and passes them unparsed with the `Stripe-Signature` header to `receiveEvent` (API-70, API-71). `invalid_signature` and `livemode_refused` answer `400` with that code. An accepted event, new or repeated, answers `200` and is then processed (`processEvent`) after the response, so processing never delays or changes the acknowledgement; a failure to store the event answers `500`, so Stripe delivers it again.

## Invariants

- **API-62** Request logs, metrics and spans, and the framework's own log records, never carry the URL, query, headers, body, cookies, user identifiers, exception messages or stacks ([no private content in telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants)).
- **API-63** A telemetry failure (meter, tracer, exporter) never changes a response or repeats, alters or ends an operation ([telemetry never changes an outcome](../../docs/system/observability-and-operability.md#invariants)).

## Bounds

- **API-64** **Limit:** a connection that has not delivered its request headers within the headers timeout, or its whole request within the request timeout, is closed and no operation is called. Event streams are exempt from the request timeout.
- **API-65** **Limit:** shutdown completes within the drain deadline. Open event streams end without a payload when the drain begins; work still running at the deadline is abandoned, its outcome left to the owning package's recovery, and the process exits nonzero.
- **API-66** **Limit:** when [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) refuses a player stream at its per-process or per-user limit, the API answers `429` `rate_limited` with `Retry-After` before any stream byte.
- **Policy:** JSON body limit 256 KiB on the story start, so that the longest Story Prompt and storyteller prompt fit in any script and with every character escaped, and 64 KiB on every other route but the billing webhook (256 KiB raw): [`configure-http.ts`](src/bootstrap/configure-http.ts) and [`auth-http.ts`](src/modules/auth/auth-http.ts).
- **Policy:** request limits per minute (per route 300; story work 20 per account and 60 per address; each authentication operation 30 per address): `RATE_LIMITS` in [`rate-limit.ts`](src/http/rate-limit.ts). Server timeouts (headers 10 s, request 30 s, keep-alive 65 s): `SERVER_TIMEOUTS` in [`app.ts`](src/app.ts). Drain deadline 20 s within a 30 s termination grace period: `DRAIN_DEADLINE_MS` in [`process-lifecycle.ts`](src/bootstrap/process-lifecycle.ts). Trusted proxy hops: `API_TRUSTED_PROXY_HOPS`, 1 in release (the Gateway), 0 by default.

## Not required

- Business rules, SQL, workflows, provider calls and their timeouts: the owning packages.
- Session issuance, verification and the authentication routes' own checks: [Authn](../../packages/platform/authn/REQUIREMENTS.md). The browser's session-scope fencing: `@offscreen/authn-web`.
- Exactly-once commands and authorization decisions: the owning packages, under [data integrity](../../docs/system/data-integrity.md) and [identity and access](../../docs/system/identity-and-access.md).
- URL versioning and an OpenAPI document: the only client is the first-party Web application, which shares the packages' schemas at compile time; API-61 states compatibility across a rollout.
- Response compression, TLS termination and an edge rate limit: the Gateway.
- Load shedding on event-loop pressure and a startup probe: not until a measured workload needs them ([capacity is claimed only from measurement](../../docs/system/performance-and-capacity.md#required-behavior)); the listener opens only after initialization.
- What the Collector admits and the exact exported vocabulary: the observability infrastructure's configuration.
