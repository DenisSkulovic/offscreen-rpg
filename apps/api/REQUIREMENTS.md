# API requirements

The requirement set of `apps/api`, in the [requirement-set shape](../../.agents/rules/documentation.md#requirement-sets). It states the HTTP contract semantics every route keeps and the process obligations of the host. System guarantees are linked, not restated: the actor and access rules in [identity and access](../../docs/system/identity-and-access.md), command identity and committed reads in [data integrity](../../docs/system/data-integrity.md), unknown outcomes in [durability and recovery](../../docs/system/durability-and-recovery.md), response contents in [privacy and data lifecycle](../../docs/system/privacy-and-data-lifecycle.md), sanitized errors and internal endpoints in [security boundaries](../../docs/system/security-boundaries.md). The route inventory is in the [README](README.md#feature-modules) and the source; request and response schemas are the owning packages' schema exports.

## Purpose

The HTTP host the browser talks to: it authenticates each request, validates its input, delegates to the owning package's operation and maps the result to a stable HTTP contract, and it owns the process lifecycle around them. The Web application is not a second backend. Consumers: the browser through the Web application, the Web server's session read, and local developer and operator tools.

## Required behavior

### Actor

- A missing, expired or revoked session answers 401, and an unavailable identity store 503, before the operation is called ([authentication](../../docs/system/identity-and-access.md#authentication)).
- The guard only authenticates. The owning operation authorizes the resource, action and purpose in its own transaction ([authorization](../../docs/system/identity-and-access.md#authorization)).
- `GET /api/me` returns only the session user's own browser-safe projection defined by [Authn](../../packages/platform/authn/REQUIREMENTS.md), including the session incarnation tag. It is not a directory.
- The session user can change their own display settings and no one else's ([AN-55, AN-56](../../packages/platform/authn/REQUIREMENTS.md)); an unknown setting or value answers 400 and changes nothing. (not built)

### Session incarnation

- Every story route requires exactly one `X-Offscreen-Owner` header carrying the session incarnation tag. A missing header answers 428 `web_owner_required`, a malformed or duplicate one 400, and a tag unequal to the verified session's tag 409 `web_owner_changed`. The check runs after authentication and before any effect, and reuses the verified actor.
- The event stream is the one exception: it carries the tag as the `owner` query field, because a browser event source cannot send headers. The same refusals apply. API request logs and spans never record the URL.
- A 409 `web_owner_changed` is not a domain conflict; it tells the client to fence its session scope ([authentication](../../docs/system/identity-and-access.md#authentication)).
- The Origin check and resource authorization are independent of the tag.

### Operation identity

- An ordinary command (decision, opening start, retry) carries a client-supplied operation id in canonical lowercase UUID form. A story launch instead carries the launch id the server minted inside its signed launch quote, one per quote, sent back unchanged. `(not built)`
- The same id with a different intent, including a different version fence, answers 409 and changes nothing. The rest of the rule is [command identity](../../docs/system/data-integrity.md#required-behavior).

### Acceptance and commitment

- `202` means the command was durably acknowledged and its consequence may still be unsettled. An identical replay returns the same receipt, also as `202`.
- `200` on a command means the owner has committed its result. A status read answers `200` with the current state.
- Each command route declares which of the two it returns.

### Reads and event stream

- Private reads answer with `Cache-Control: no-store`.
- An event-stream message names the resource and its view version and carries no content. A client that sees a hint, reconnects or receives a heartbeat showing a changed version reads the resource. A heartbeat proves only that the connection is alive.
- Subscribing requires the session and a current authorized read of the resource, rechecked periodically; the stream closes on revocation ([authorization](../../docs/system/identity-and-access.md#authorization)).

### Status meanings

Error bodies are RFC 9457 Problem Details with a stable `code` and bounded safe fields ([trust boundaries](../../docs/system/security-boundaries.md#trust-boundaries)).

| Status              | Meaning                                                                                                             | What it must not mean                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 400, 413, 415, 422  | The body, identifier or media type failed validation                                                                | Permission to send a corrected paid command under a new id                   |
| 401                 | No valid session; the operation was not called                                                                      | A reason to retry as a new command under a new session                       |
| 404                 | Missing, or not readable by this caller; one identical concealed body                                               | A way to infer another user's data, or proof that a command was not admitted |
| 409                 | The frozen id, a version fence, a stale selection or a changed session incarnation refused it, told apart by `code` | Permission to overwrite blindly or invent a new id                           |
| 428                 | The session incarnation tag is missing                                                                              | Permission to replay the old action after bootstrapping                      |
| 429                 | Bounded overload of this route or stream                                                                            | A limit for every other route, or a reason for an automatic mutation retry   |
| 503, transport loss | Unavailable or unknown; possibly before the effect, possibly committed                                              | Proof that nothing happened, or proof that a command settled                 |

After an unknown outcome the client reads the same operation ([unknown outcomes](../../docs/system/durability-and-recovery.md#required-behavior)).

### Process lifecycle

- On shutdown the API stops admitting requests and drains admitted work, including authentication operations, before it closes the database. Forced termination is not clean settlement.

### Request telemetry

- Each request records one duration observation when its response finishes or its connection closes, whether or not it is logged, distinguishing a completed from an aborted request.
- The route attribute is the template the framework matched and only from the API's fixed route list, never anything built from the URL. It is absent for unmatched URLs, catch-alls, unlisted routes and refusals made before a route matched. A matched route does not mean its controller ran.
- In development only, each request gets one server span. It joins the W3C trace context the request carries, so a page Web renders and the API requests it makes are one trace ([WEB-41](../web/REQUIREMENTS.md)). Only Web's server sets that context: the release route and Web's development forwarding remove it from browser requests ([workloads](../../infra/workloads/README.md#required-behavior), [WEB-55](../web/REQUIREMENTS.md)). (not built: a caller's trace context is never read) Selected operations inside a request get one child span each, whose outcome is `returned` or `threw`; `returned` is not success.
- A log record written while a request is handled carries that request's trace and span identifiers.
- Any other span is dropped before the export queue.

## Not required

- Business rules, SQL, workflows and provider calls: the owning packages.
- Session issuance and verification: [Authn](../../packages/platform/authn/REQUIREMENTS.md). The browser's session-scope fencing: `@offscreen/authn-web`.
- What the Collector admits and the exact admitted vocabulary: the observability infrastructure's configuration.
