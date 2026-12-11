# API-REQ-01 | The API app has a target requirement set

**Type:** Documentation
**State:** Done, 2026-12-11. Owner approved decisions D1 to D10 and the written set; squash-merged to `main`. Conformance is a separate issue.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "the best foundational NestJS API app, as per industry standards", aimed at the near future, not the current shape.

## Outcome

`apps/api/REQUIREMENTS.md` (ID prefix `API`) states what a sound NestJS HTTP host must guarantee: what it composes and exposes, how every request is admitted, authenticated, bounded, validated and answered, how failures are rendered, what it records about each request, and how it starts, reports health and shuts down. Every existing API test is a specification test titled with the IDs it proves, an implementation test, or listed for the owner. Unbuilt statements have expected-failure tests. The set passes the [self-audit](../../../../../.agents/skills/component-requirements/SKILL.md#self-audit).

## Requirements

- **Kind of change:** requirements change (specification only). Production code does not change here. Conformance is a separate issue against the approved set.
- **Sources** (abbreviations used below): the [`apps/api` architecture law](../../../../../.agents/rules/architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation) (**AB**); [identity and access](../../../../../docs/system/identity-and-access.md) (**IA**); [security boundaries](../../../../../docs/system/security-boundaries.md) (**SEC**); [observability and operability](../../../../../docs/system/observability-and-operability.md) (**OBS**); [performance and capacity](../../../../../docs/system/performance-and-capacity.md) (**PERF**); [privacy and data lifecycle](../../../../../docs/system/privacy-and-data-lifecycle.md) (**PRV**); [data integrity](../../../../../docs/system/data-integrity.md) (**DI**); [durability and recovery](../../../../../docs/system/durability-and-recovery.md) (**DUR**); [compatibility and delivery](../../../../../docs/system/compatibility-and-delivery.md) (**CD**); the provider sets [Authn](../../../../../packages/platform/authn/REQUIREMENTS.md) (**AN**) and [Observability](../../../../../packages/foundation/observability/REQUIREMENTS.md) (**OBSP**); the existing [`apps/api/REQUIREMENTS.md`](../../../../../apps/api/REQUIREMENTS.md) (**SET**, a pre-skill set: its statements are claims to check, most trace to IA, DI and DUR); behavior found only in the code (**CUR**, listed for the owner, not promoted); and industry convention (**CONV**, a proposal).
- **Industry basis for CONV:** the NestJS documentation (global guards with an explicit public marker, pipes, exception filters, lifecycle hooks, Terminus); RFC 9110 (HTTP semantics), RFC 9457 (Problem Details), RFC 6585 and the IETF `RateLimit` header draft (429 with `Retry-After`); the OWASP REST Security, Authorization and Denial-of-Service cheat sheets and ASVS v4 chapters 4, 5, 7, 13 and 14; the Node.js `http.Server` timeouts (`headersTimeout`, `requestTimeout`, `keepAliveTimeout`) and the rule that the backend keep-alive outlives the proxy's idle timeout; Express `trust proxy`; Kubernetes pod termination (SIGTERM, readiness removed, `terminationGracePeriodSeconds`, SIGKILL) and probe semantics; the OpenTelemetry HTTP server semantic conventions; the Twelve-Factor config and disposability factors.
- **What this set does not own:** product behavior (the product pages), business rules, authorization decisions, SQL, workflows and provider calls (the owning packages), session issuance and verification (AN), what telemetry is exported and admitted (OBSP and the Collector configuration), release ingress and TLS (the Gateway, not yet designed).

## Assessment of the current app (evidence, not authority)

The shape is already conventional: thin entry points, a dynamic root module, one Nest module per capability, controllers that read authorize → parse → delegate → map, Nest's `StandardSchemaValidationPipe` with package Zod schemas, one Problem Details filter with a closed refusal table, Terminus probes, ordered shutdown, Helmet, exact route matching, body limits and content-free request telemetry. Against the target, the material gaps are:

| Area                       | Gap                                                                                                                                                                                       | Consequence                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Rate limiting              | Nothing limits requests per account or per client address, although PERF requires it for story creation and every Storyteller command. `429` exists only for the per-player stream limit. | A single account or script can drive unbounded admission attempts against the paid path (Usage still bounds spending, not load). |
| Client address             | `x-offscreen-client-ip` is the socket address. No trusted-proxy policy exists, so behind the Gateway every request has the Gateway's address.                                             | Any per-address limit or audit record would be wrong in release.                                                                 |
| Authentication default     | Guards are attached per controller. A new controller without `@UseGuards` is public.                                                                                                      | Fail-open by omission; IA and SEC require fail-closed at the boundary.                                                           |
| Server timeouts            | Node defaults apply (`requestTimeout` 300 s, `headersTimeout` 60 s, `keepAliveTimeout` 5 s).                                                                                              | Slow-client resource holding; idle-connection races with the Gateway's own timeout.                                              |
| Shutdown                   | No drain deadline, no readiness flip before the server stops accepting, open event streams can hold shutdown.                                                                             | Rollouts can drop requests or be killed mid-drain by SIGKILL.                                                                    |
| Request identity           | A UUID is generated for the log but never returned to the client.                                                                                                                         | A participant or operator cannot quote a failure to support; logs cannot be matched to a report.                                 |
| Error rendering            | The Origin refusal answers `{ code }`, not Problem Details; the auth mount's shutdown refusal answers `{ code: 'shutting_down' }`, a code outside the table.                              | Two error shapes on one API.                                                                                                     |
| Unknown routes and methods | Behavior is CUR only (Express 404 rendered by the filter, HEAD refused).                                                                                                                  | Unstated; a framework upgrade could change it silently.                                                                          |

Nothing above is fixed in this issue.

## Candidate statements

IDs are assigned when the set is written. The bracket gives the source. `→ Dn` points at an owner decision.

### Composition and entry points

- The API hosts only HTTP concerns: routing, authentication of the session, request validation, delegation to a package operation and mapping of its result. It contains no business rule, SQL, transaction control, retry or provider call. (inspection) [AB]
- Each capability is registered only when its configuration is present and valid. An absent optional capability's routes do not exist; they do not answer `503`. [SET, AB]
- The release entry point contains no development inspection or staff routes, and refuses to start when inspection configuration is present, even empty, before any connection is opened. [SEC: development and release separation]
- Development-only routes (inspection, local staff) exist only in their local entry points and only in `development-poc`. [SEC, IA: operator and developer access]

### Configuration

- Configuration is read and validated once at startup from the process environment. If any setting is invalid, startup fails with a nonzero exit before any listener or connection opens. [AB, CONV: Twelve-Factor]
- A configuration failure names the invalid settings, never their values. [SEC: secrets never in logs]
- A capability's settings are all present or all absent; a partial set refuses startup. [CUR → keep, conventional fail-fast]
- Retired settings, when present, refuse startup. [CUR → see D10]

### Request admission

The order below is the contract. Each step refuses before the next runs, and a refusal calls no operation.

1. **Route.** A request is matched by exact method and path: no trailing-slash, letter-case or `HEAD` alias of an admitted route. An unmatched request answers `404` Problem Details `not_available`. [CUR → CONV: OWASP REST, allow-list of methods]
2. **Origin.** A state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) whose `Origin` is not the configured Web origin answers `403` Problem Details `invalid_origin`. `(not built)`: the body is not Problem Details today. [IA: mutations only from trusted origins]
3. **Size and media type.** A body larger than its route's limit answers `413`; a body that is not `application/json` on a route that takes one answers `415`; malformed JSON answers `400`. The body is never read past its limit. **Policy:** the limits in the source (64 KiB default, 256 KiB on the launch routes). [PERF: submitted input is size-bounded]
4. **Rate.** → see the rate-limiting group and **D2**.
5. **Session.** Every route is authenticated unless it is explicitly declared public. → **D1**. [IA, SEC: fail closed]
6. **Session incarnation.** As in SET (`428`, `400`, `409 web_owner_changed`), for every route that acts on story state. [IA: a browser never acts under a different session]
7. **Validation.** Every path parameter, query field and body is validated at runtime against the owning package's schema before the handler runs. Unknown body fields are refused. Identifiers are canonical lowercase UUIDs. [SEC: input validated at every untrusted boundary; AB]
8. **Delegation.** The handler passes only the verified session's user as the actor. An actor named in the body, a header or the query is never read. [IA]

### Authentication and authorization

- **Default deny.** A route is reachable without a session only if it is explicitly marked public. A route added without either marking is authenticated. → **D1** [IA, SEC: fail closed; CONV: Nest global guard with a public marker]
- The public routes are exactly: the health probes, the three exact Better Auth operations (social sign-in, the provider callback, sign-out). (inspection, plus a test that enumerates the registered routes) [AN, CUR]
- A missing, expired or revoked session answers `401`; an unavailable identity store answers `503`; both before any operation. [IA, SET]
- The guard only authenticates. Authorization of the resource, action and purpose is the owning operation's, in its transaction; the API never adds a weaker or a substitute check. [IA: an edge check only admits a session]
- A resource that is missing and one the caller may not read answer the same `404` body. [IA]
- `GET /api/me` returns only the session user's own browser-safe projection. [IA, AN, SET]
- Work that outlives the guard (an event stream) rechecks the session and closes when it is no longer current. [IA: long-lived connections re-prove access]
- Only the session cookie is passed to session verification; no other caller header influences it. [AN, CUR]
- Developer and staff routes add their own server-side checks on top of the session (allow-list, grant, opt-in) and conceal a non-granted subject as `404`. Their rules are owned by IA and the owning packages; the API states only that the check runs before the operation. [IA]

### Rate limiting and abuse bounds

- **Limit:** story creation and every command that starts Storyteller work are limited per account and per client address before any work is admitted. A refused request answers `429` Problem Details `rate_limited` with `Retry-After`, and starts no work. `(not built)` → **D2** [PERF]
- **Limit:** every other authenticated route has a coarser per-account limit, and every public route a per-client-address limit, so that no route is unlimited. `(not built)` → **D2** [CONV: OWASP DoS, ASVS 13]
- **Policy:** the limit values live in the source beside the limiter, not in the set. [PERF: values are policy]
- The client address is taken from the socket, or from `X-Forwarded-For` only through the configured number of trusted proxy hops. A forwarded address from an untrusted hop is ignored. `(not built)` → **D3** [CONV: Express `trust proxy`; SEC: no authority from caller input]
- **Limit:** at most a configured number of event streams are open per process, in addition to the per-player limit the Story Play package enforces. A stream beyond it answers `429`. `(not built)` → **D2** [PERF: work bounded by construction]

### Timeouts

- **Limit:** a client that does not finish sending its headers, or its whole request, within the configured time has its connection closed with no operation called. `(not built)` → **D4** [CONV: Node `headersTimeout`, `requestTimeout`; OWASP DoS]
- **Policy:** the idle keep-alive timeout is longer than the release Gateway's idle timeout. `(not built)` → **D4** [CONV]
- Event streams are exempt from the request timeout and are instead bounded by their heartbeat and the session recheck. [SET, CUR]
- Outbound timeouts (database, Temporal, Redis, object storage) are owned by the providing packages. (Not required here.)

### Responses

- A successful response body is the owning package's projection, unchanged; the API adds no field. [PRV: a response is an authorized projection]
- Every `/api` response carries `Cache-Control: no-store`. [PRV, SET]
- Every response carries the conventional security headers: `X-Content-Type-Options: nosniff`, a policy that forbids framing by other origins, a restrictive `Content-Security-Policy`, no `X-Powered-By`, and `Strict-Transport-Security` where the API serves TLS. [CONV: OWASP REST, Helmet defaults; CUR]
- No CORS headers are sent; the API serves only its own Web origin. → **D7** [CONV]
- `202` and `200` on commands keep the SET meanings (acknowledged versus committed); each command route declares which it returns. [DI, DUR, SET]

### Errors

- Every error response under `/api`, including those raised before Nest routing (Origin, body parsing, the auth mount), is RFC 9457 Problem Details with `type`, `title`, `status` and a stable `code` from one closed table. `(not built)` for the Origin and auth-mount shutdown refusals. [SEC: sanitized errors; SET]
- An error body carries nothing from the exception's message, the input, a library, the database or a provider. Only `code`, `status` and bounded fields listed in the table (`certainAfter`) are sent. [SEC]
- A thrown value the API does not classify answers `500 internal_error` and is logged as one record with its classification and the request id, never its message or stack in the response. [SEC, PRV]
- A failure after the response started closes the response without a diagnostic payload. [CUR → CONV]
- The status meaning table of SET is kept, linked to DI and DUR for unknown outcomes. [SET, DI, DUR]
- Every error response carries the request id (D5). `(not built)`

### Request identity and telemetry

- Each request gets a server-generated id. It is returned in an `X-Request-Id` response header on every response and appears on every log record written while the request is handled. A caller-supplied id is never trusted as the request id. `(not built)` for the response header → **D5** [CONV; OBS: correlation]
- SET's request telemetry statements are kept: one duration observation per request distinguishing completed from aborted, a route attribute only from the fixed route template list, one terminal log record per request, child spans only for listed operations. [OBS, OBSP, SET]
- Request records and spans never carry the URL, query, headers, body, cookies, user identifiers or error text. [PRV: no private content in telemetry]
- A caller's trace context is never read: each request starts a new root trace. → **D8** [SET, SEC: browser input is untrusted]
- Telemetry failure never changes a response. Link OBS. [OBS]

### Health and lifecycle

- Liveness answers from the process alone and never consults a dependency. [OBS]
- Readiness checks only required dependencies (today: the database), is read-only, finishes within a bounded time and reports not ready on an ambiguous observation. Optional dependencies (cache, telemetry) never fail it. [OBS]
- The probes are served outside `/api` and are not reachable through the Gateway. [SEC: internal endpoints never public; CUR]
- When shutdown begins (SIGTERM or SIGINT), readiness turns false at once while the listener keeps serving admitted traffic for a configured delay, then the listener stops accepting. `(not built)` → **D6** [CONV: Kubernetes endpoint propagation]
- Admitted requests, including authentication operations, then drain. Open event streams are closed with no payload so clients reconnect elsewhere. The database and other connections close only after the drain. [SET, DUR]
- **Limit:** the whole shutdown completes within a configured deadline below the orchestrator's termination grace period. Work still running at the deadline is abandoned, the process exits nonzero, and its outcome is left to the owning package's recovery (unknown outcomes per DUR). `(not built)` → **D6** [CONV, DUR]
- The exit status is zero only after a clean drain. A startup failure, a forced stop or a failed cleanup exits nonzero; cleanup never masks the primary failure. [CUR, CONV]
- An unhandled rejection or uncaught exception terminates the process nonzero after one sanitized log record; the orchestrator restarts it. There is no in-process restart loop. [CONV: crash-only; Node default]

### Compatibility

- During a rollout, the API accepts every request shape that the previous Web release sends. A field or route is removed only after no released Web version uses it. → **D9** [CD: old and new versions coexist]

## Not required (candidate)

- **API versioning** (`/v1`): the only client is the first-party Web application released with it; compatibility across one rollout is the statement above. → **D9**
- **An OpenAPI document:** the package `./schemas` exports are the interface specification, shared at compile time with the only client. The architecture law permits OpenAPI in `bootstrap/` but does not require it. → **D9**
- **Response compression and TLS termination:** the Gateway.
- **Load shedding on event-loop pressure:** not until a measured workload shows the need (PERF: capacity is claimed only from measurement). Runtime metrics are already emitted.
- **A startup probe:** the listener opens only after initialization, so readiness suffices.
- **Exactly-once commands, idempotency keys and authorization decisions:** the owning packages (DI, IA).
- **What the Collector admits:** the observability infrastructure.

## Owner decisions

All ten were approved as recommended by the owner on 2026-12-11, on the ground that each follows industry convention.

| #   | Decision                                                                        | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | How authentication is applied                                                   | A global Nest guard, default-deny, with an explicit `@Public()` marker on the probes and auth routes. This is the pattern in the Nest documentation; it makes a forgotten guard fail closed. The owner-tag guard stays per controller for story routes.                                                                                                                                                                                                                                                                  |
| D2  | Rate limiting: where, keyed how, and what happens when the shared store is down | In the API, as a Nest guard after authentication, with `@nestjs/throttler` and a Redis store so limits hold across replicas. Keys: the account for authenticated routes, the client address for public routes, both for story creation and Storyteller commands. If Redis is unavailable, fall back to the same limits held per process (still bounded, slightly looser) rather than refusing all commands; Usage still bounds spending. The Gateway may add a coarse per-address limit later; it cannot key by account. |
| D3  | Trusted proxies                                                                 | One configured setting: the number of trusted hops (release: the Gateway, 1; local development: 0, since the Web dev server's address is loopback). Never `trust proxy: true`.                                                                                                                                                                                                                                                                                                                                           |
| D4  | Server timeouts                                                                 | Approve as limits now. Policy values: headers 10 s, whole request 30 s (streams exempt), keep-alive 65 s (above common proxy idle timeouts of 60 s). Final values set against the Gateway's timeouts when release ingress is designed.                                                                                                                                                                                                                                                                                   |
| D5  | Request id                                                                      | Always server-generated; returned as `X-Request-Id` on every response and in the Problem Details body as `requestId`; never accept the caller's.                                                                                                                                                                                                                                                                                                                                                                         |
| D6  | Shutdown                                                                        | Readiness false at once, a short delay (5 s) before closing the listener, a drain deadline (20 s) under a 30 s grace period, streams closed at drain start, exit nonzero on a forced stop. Values are policy.                                                                                                                                                                                                                                                                                                            |
| D7  | CORS                                                                            | None. The browser reaches the API on the Web origin (dev rewrite, release Gateway path).                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D8  | Incoming trace context                                                          | Keep: never read it from the browser. Revisit only when a trusted internal caller (the Web server) needs a joined trace; then read it only from that peer. **Superseded at merge by the owner's WEB-REQ-01 decision D2:** the API joins the trace context, and the release route and Web's development forwarding strip it from browser requests (API-51).                                                                                                                                                               |
| D9  | Versioning and OpenAPI                                                          | No URL versioning, no OpenAPI document now; compatibility across one release instead. Revisit OpenAPI when a second client or an external consumer appears.                                                                                                                                                                                                                                                                                                                                                              |
| D10 | CUR behaviors to keep as requirements                                           | Keep: exact route matching and refusing `HEAD`; all-or-nothing capability settings; refusing retired settings (or delete that check once the retired names are gone from every environment, which is simpler).                                                                                                                                                                                                                                                                                                           |

## Existing tests: first mapping

| Test                                                                                                                                                                                                                                                        | Disposition                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `problem-details.test.mjs`                                                                                                                                                                                                                                  | Specification: errors group                                                                                                                                                   |
| `launch-body.test.mjs`                                                                                                                                                                                                                                      | Specification: admission step 3                                                                                                                                               |
| `auth-guard.test.mjs`, `auth-me-http.test.mjs`, `auth-shutdown.test.mjs`                                                                                                                                                                                    | Specification: authentication group and shutdown drain                                                                                                                        |
| `owner-tag.test.mjs`                                                                                                                                                                                                                                        | Specification: admission step 6 (one test; the header refusals need their own cases)                                                                                          |
| `health-http.test.mjs`                                                                                                                                                                                                                                      | Specification: health                                                                                                                                                         |
| `request-logging.test.mjs`, `request-metrics.test.mjs`, `request-route.test.mjs`, `request-trace.test.mjs`, `operation-trace.test.mjs`, `nest-logger.test.mjs`, `pool-metrics.test.mjs`, `telemetry-options.test.mjs`, `telemetry-startup-failure.test.mjs` | Specification: request identity and telemetry; startup failure                                                                                                                |
| `story-routes.test.mjs`, `collections.test.mjs`, `story-archive.test.mjs`, `events-missing-response.test.mjs`, `live-admission-refusal.test.mjs`                                                                                                            | Specification where they assert status mapping, registration and stream behavior; route-specific product assertions belong to the owning package and are listed for the owner |
| `admin-routes.test.mjs`, `admin-startup.test.mjs`, `dev-stories.test.mjs`                                                                                                                                                                                   | Specification: development-only entry points and their checks                                                                                                                 |
| `host-tls.test.mjs`                                                                                                                                                                                                                                         | Specification: configuration (local TLS)                                                                                                                                      |
| `story-runtime.test.mjs`, `story-play-providers.test.mjs`                                                                                                                                                                                                   | Probably implementation tests of composition; decided when the set is written                                                                                                 |
| `legacy-document-modes.test.mjs`                                                                                                                                                                                                                            | Specification of the retired-settings refusal, or deleted with it (D10)                                                                                                       |
| `integration/first-story-http.test.mjs`                                                                                                                                                                                                                     | Hangs (README known gap); a journey test owned with Story Play, not an API specification test                                                                                 |

New tests needed for the `(not built)` statements: default-deny over the registered route list, rate limits, trusted proxy, server timeouts, the Origin and auth-mount Problem Details bodies, `X-Request-Id`, the shutdown sequence and deadline, and the unhandled-rejection exit.

## Handoff

Written: [`apps/api/REQUIREMENTS.md`](../../../../../apps/api/REQUIREMENTS.md), IDs API-1 to API-68, replacing the pre-skill set in place. Inbound anchors repointed in the ADR drafts 0005 and 0006, the Grafana proposal and the README.

- **`(not built)`, with `todo` tests in `test/http-contract.test.mjs`:** API-11 and API-41 (the Origin refusal and the auth mount's shutdown refusal are not Problem Details), API-16 (default deny), API-27 to API-30 (rate limits, shared store, trusted proxies), API-31 (server-minted launch id, owned with Story Play), API-42 and API-47 (request id), API-45 (`Retry-After` on 429), API-57 and API-65 (shutdown sequence and deadline), API-60 (unhandled rejection), API-64 (server timeouts), API-66 (per-process stream limit). Seven of these tests (API-29, API-30, API-31, API-57, API-60, API-65, API-66) are placeholders that fail by design; the conformance issue writes their bodies with the mechanism.
- **Verified by inspection:** API-1, API-38 (stream frames relay Story Play's events; a stream test would be better), API-46 (status meanings), API-56, API-61.
- **Traced only to the consumer or current code, kept by D10:** API-8 (retired settings), API-10 (exact routes), API-7 (all-or-nothing settings). API-67 (staff entry login checks) is derived from least-privilege identities in security boundaries.
- **Implementation tests (no ID):** two in `story-runtime.test.mjs` (runtime composition).
- **Adopted from WEB-REQ-01 at merge:** API-51 now joins the W3C trace context the request carries `(not built)`, with an expected-failure test in `request-trace.test.mjs` (the old new-root-trace assertion was removed from the combined test); API-68 lets the session user change their own display settings `(not built)`, with a placeholder test until the route is designed with Authn. Stale anchors into the old set were repointed in Authn, Db, Cache and the workloads README.
- **Moved:** the Origin known gap left the README; it is API-11 `(not built)`.
- **Run:** see the merge commit's Evidence trailer.

## Plan

1. ~~The owner decides D1 to D10.~~ Done.
2. Write `apps/api/REQUIREMENTS.md` from the approved statements, replacing the pre-skill set in place. Keep the README as the source map, request flow, operating notes and known gaps; move the "Adding an endpoint" steps that state requirements into the set.
3. Retitle and rewrite the tests; add expected-failure tests (`todo`) for every `(not built)` statement.
4. Run the self-audit, `pnpm exec turbo run test --filter=@offscreen/api` and `pnpm check:structure`.
5. Update the epic row. Conformance (building the `(not built)` statements and simplifying what the set does not need) is the next issue.
