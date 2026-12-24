# Web HTTP requirements

Component requirements of `@offscreen/web-http`, ID prefix `WH`. **Owns:** the one JSON-over-Fetch transport every web package uses to call the API, in the browser and from server loaders: what a call sends, when it counts as acknowledged, its deadline and cancellation, and the error it reports; and keeping an event stream of the API open. **Does not own:** endpoint paths, response schemas, the meaning of a business error, query keys, the meaning of a stream's events, caching, and when a read is repeated or a lost command recovered ([AW-20](../authn/REQUIREMENTS.md) and the calling web package); the session and the host's own session read ([WEB-10](../../../apps/web/REQUIREMENTS.md)); the API's routes and problem codes ([API](../../../apps/api/README.md)). The source files are listed in [Files](#files); development notes are in the [README](README.md).

## Purpose

One small, native Fetch transport, so that no web package writes its own request wrapper ([stack web: state and data](../../../.agents/rules/web-data.md#transport)). Consumers: admin-web, library-web, stories-web, story-play-web, story-workbench-web and authn-web, through the browser entry, the server entry, `isOwnerRefusal` and `retryTransientOnce`; story-play-web and story-workbench-web also use `keepStreamOpen`.

## Required behavior

**Sending a call.** Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication): a credential is never sent elsewhere, and a browser never acts under another session.

- **WH-1** The browser entry requests only a same-origin path under `/api/`. A path that leaves `/api/` in its literal or its percent-decoded reading, a protocol-relative or absolute URL, a backslash, a fragment or a control character is refused before any request is sent.
- **WH-2** Every call carries the caller's owner tag as `X-Offscreen-Owner`, which no other option can replace or remove.
- **WH-3** A call carries `X-Offscreen-Quote` only when the caller supplies a quote token.
- **WH-4** A call with a body sends it as JSON with `Content-Type: application/json`, and every call sends `Accept: application/json`.
- **WH-5** If the caller's input is invalid (the path, a header value, a body that cannot be serialized, or a server origin), the call fails before any request with an error distinct from a transport failure, so no retry policy treats it as transient.

**The server entry.** Constrained by [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials) and [WEB-44](../../../apps/web/REQUIREMENTS.md).

- **WH-6** Only the server entry sends a cookie: exactly the cookie header its caller passes, to exactly the origin its caller passes. It reads no environment, session or ambient request state.
- **WH-7** The server entry refuses an origin that is not `http` or `https`, or that carries user information, a path, a query or a fragment.
- **WH-8** The browser entry never sets a cookie header and sends credentials only to its own origin.
- **WH-9** A server-entry call made while a trace is active carries that trace's W3C trace context to the API, so a page and its API calls are one trace ([WEB-41](../../../apps/web/REQUIREMENTS.md)). The browser entry sends no trace context ([WEB-55](../../../apps/web/REQUIREMENTS.md)). Met by the host's `fetch` instrumentation, not by the transport; proven by Web's WEB-41 telemetry test (the server side) and WEB-55 proxy test (the browser side).

**Acknowledgement.** Constrained by the [transport rule](../../../.agents/rules/web-data.md#transport): a result is acknowledged only when the expected status and the caller's schema both match.

- **WH-10** A call resolves only when the HTTP status equals the caller's expected status (200 unless stated) and the caller's schema accepts the decoded body; it resolves to the schema's output.
- **WH-11** If the status is the expected one but the body is not JSON or the schema rejects it, the call fails with `malformed_response` and that status.
- **WH-12** If the status is another `2xx`, the call fails with `unexpected_status` and that status; it is never treated as success.
- **WH-13** A non-`2xx` response is reported with its status, its problem code and the problem document's other validated fields only when the caller's problem schema accepts the body and the document's `status` equals the HTTP status. Otherwise the call fails with `invalid_problem` and the HTTP status. `requestJson` gives no problem code a meaning of its own.
- **WH-23** The package exports `isOwnerRefusal`: a failure is an owner refusal when its `status` is `401`, or `409` with `code` `web_owner_changed`. Feature web packages and the owner scope use this export instead of copying the rule ([AW-22](../authn/REQUIREMENTS.md)). `requestJson` still does not interpret codes (WH-13).
- **WH-27** A failure is transient when it is an `ApiError` that is a lost connection or deadline (`transport` or `timeout`) the server had not already refused with a `4xx`, or that carries a `5xx` status with a code other than `invalid_problem`. No other value is. Only the retry rule (WH-28) asks this.
- **WH-28** The package exports `retryTransientOnce`, the one retry rule of a safe read: given how often the read has already failed and the latest failure, it answers yes only after the first failure and only when that failure is transient (WH-27). The session scope applies it to every read ([AW-20](../authn/REQUIREMENTS.md)); the transport itself never retries (WH-18).
- **WH-26** The package exports `problemSchema`, the one schema of the API's error body ([API-41, API-42](../../../apps/api/REQUIREMENTS.md)) that feature packages parse with. It requires `status` (400 to 599) and `code`, keeps only those, and accepts a body with any other field, `requestId` included, so a field the API sends or adds never hides a refusal. A package that reads another field of its own refusals extends this schema.
- **WH-24** `@offscreen/web-http` exports exactly `ApiError`, `isOwnerRefusal`, `keepStreamOpen`, `problemSchema`, `requestJson` and `retryTransientOnce` at runtime, and nothing else.
- **WH-25** `@offscreen/web-http/server` exports exactly `ApiError` and `requestJson` at runtime, and nothing else.

**Deadline and cancellation.** Constrained by [WEB-48](../../../apps/web/REQUIREMENTS.md): no API call waits without a deadline.

- **WH-14** Every call has a deadline that covers the response headers and the whole body. At the deadline the request and the body are aborted and the call fails with `timeout`.
- **WH-15** When the caller's signal aborts, at any point, the request and the body are aborted and the call rejects with the caller's abort reason, not a transport error. A signal already aborted sends nothing.
- **WH-16** Once response headers have arrived, a failure while reading the body (the deadline, a lost connection, the size limit) is reported with that HTTP status.
- **WH-17** If no response arrives, the call fails with `transport` and status 0.

**An event stream.** A browser reconnects a dropped `EventSource` itself, but gives up for good when the server answers with anything but a stream, and never reveals that answer ([live changes](../../../.agents/rules/web-data.md#live-changes)).

- **WH-29** `keepStreamOpen` opens one `EventSource` on a path that WH-1 allows, with the owner tag added to the path's own parameters as `owner`, and gives each connection to the caller for its listeners. While the browser reconnects by itself, it does nothing.
- **WH-30** When the browser gives a connection up, the caller's read of the same resource runs first, because only a read can tell that the resource or the session is refused. Once that read has settled, a new connection is opened after a randomized wait that doubles with each connection given up in a row, up to its limit, and starts again from the first wait once a stream was accepted. It is not opened while the page is hidden or the browser offline, but as soon as neither holds.
- **WH-31** Once the caller's signal aborts, the connection is closed and none is opened again. A caller aborts when it leaves, when its session ends, and when its read is refused.

## Invariants

- **WH-18** One call sends at most one request. The transport never retries and never follows a redirect (a redirect fails the call), so a failed command is never sent twice ([durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **WH-19** Every request forbids storage by any HTTP cache ([private responses are never stored](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)).
- **WH-20** An error exposes only its status, code and validated problem fields. Its message never contains a response body, URL, path, cookie, owner tag or token ([trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries)).
- **WH-21** The browser entry depends on no React, QueryClient, domain package or server-only module; the server entry is `server-only`. (inspection)

## Bounds

- **WH-22** **Limit:** a response body larger than the response size limit is not decoded; the call fails with `response_too_large` and the status ([no unbounded read](../../../docs/system/performance-and-capacity.md#invariants)).
- **Policy:** the waits before a stream is opened again (doubling from 2 s to at most 60 s; half of each wait is random): `FIRST_WAIT_MS` and `LONGEST_WAIT_MS` in [`src/event-stream.ts`](src/event-stream.ts).
- **Policy:** the read deadline (10 s), the write deadline (15 s) and the response size limit (4 MiB): `GET_DEADLINE_MS`, `WRITE_DEADLINE_MS` and `RESPONSE_LIMIT_BYTES` in [`src/json-client.ts`](src/json-client.ts).

## Files

Web HTTP is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder    | Holds                                               | May import from |
| --------- | --------------------------------------------------- | --------------- |
| `./`      | The browser entry, the client and the plain modules | none            |
| `server/` | The server-only entry                               | `./`            |

| File              | Its job                                                                                                                                                                                                                               | Must not hold                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `index.ts`        | The browser entry: exports exactly the root names (WH-24).                                                                                                                                                                            | Anything but exports                                                      |
| `json-client.ts`  | The one way to the API, from the browser or a server origin: what is sent, the one request, its deadline and cancellation, the bounded body and the failure of a call that stopped (WH-2 to WH-4, WH-6, WH-8, WH-14 to WH-19, WH-22). | What input may be sent (`input.ts`) or what an answer means (`answer.ts`) |
| `answer.ts`       | What an answer that arrived whole means: the accepted body, or the error for a wrong body, another success or a refusal (WH-10 to WH-13).                                                                                             | Reading the response or the deadline (`json-client.ts`)                   |
| `api-error.ts`    | The error a failed call is reported as, with its fixed message, and which failures are owner refusals, transient or worth one more try (WH-20, WH-23, WH-27, WH-28).                                                                  | Which code a failure gets (`answer.ts`, `json-client.ts`)                 |
| `input.ts`        | Which path, server origin and header value may be sent, and the `TypeError` for invalid input (WH-1, WH-5, WH-7).                                                                                                                     | Which headers a call carries (`json-client.ts`)                           |
| `event-stream.ts` | One event stream kept open: the connection, when a given-up one is opened again and when no more (WH-29 to WH-31).                                                                                                                    | What an event means or what is read again (the calling package)           |
| `wire.ts`         | `problemSchema`, the one schema of the API's error body (WH-26).                                                                                                                                                                      | The check that its status is the HTTP status (`answer.ts`)                |
| `server/index.ts` | The `server` entry, `server-only`: exports exactly the server names, with the origin request as `requestJson` (WH-6, WH-21, WH-25).                                                                                                   | A request of its own (`json-client.ts`)                                   |

## Not required

- Performing retries, backoff, deduplication and caching: the session scope's query client and a feature's exceptions to it ([stack web](../../../.agents/rules/web-data.md#policy-lives-on-the-client)).
- What an unknown command outcome means and how it is recovered: the calling package.
- Methods other than `GET`, `POST` and `PUT`, and streamed response bodies: no consumer needs them.
- Logging and metrics of calls: the host's request telemetry ([WEB-40](../../../apps/web/REQUIREMENTS.md)) and browser diagnostics ([WEB-51](../../../apps/web/REQUIREMENTS.md)).
- The host's session read, which has its own deadline and redirect rule ([WEB-10](../../../apps/web/REQUIREMENTS.md)).
