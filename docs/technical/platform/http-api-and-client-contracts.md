# Cross-route HTTP identity, receipt, and client-read contract

**Owns:** the rules no single controller owns, binding on every authenticated player route the Nest API adds. The browser talks only to the Nest API's `/api/...` routes; Next.js is not a second backend.

**Current source.** The API host mounts these routes and nothing else:
- the Better Auth handler at exactly `POST /api/auth/sign-in/social`, `GET /api/auth/callback/github` and `POST /api/auth/sign-out` (`apps/api/src/modules/auth/auth-http.ts`);
- `GET /api/me` behind `AuthGuard` (`apps/api/src/modules/auth/identity.controller.ts`);
- the health probes `GET /healthz/live` and `/healthz/ready`, outside `/api`.

No story, play, library or developer route exists. A request to a retired protocol path does not execute (`apps/api/test/auth-me-http.test.mjs`). The first story routes are the Wave VI selection in [First Story Experience §4](../../../work/designs/open/first-story-experience/E2-CANDIDATE.md#4-http-contract), which is selected and not implemented.

Five rules hold on every authenticated player route. Each has one heading below, and [error and uncertainty recovery](#error-and-uncertainty-recovery) gives the shared status meanings:

1. The session owner is the only actor scope ([actor](#authenticated-actor-scope)).
2. A paid or world-changing command is one durable operation. Its id is supplied once (by the client for ordinary commands, by the server inside the quote for a story launch), the server freezes it, and a retry reuses it ([frozen id](#frozen-operation-identity)).
3. A `202` is acceptance, never a committed world ([202 versus commit](#accepted-response-versus-committed-world)).
4. GET is the only committed truth. An SSE message is a narrow invalidation hint, never full push and never scene content ([GET versus SSE](#get-truth-and-sse-hints)).
5. A response is a projection for its owner, never a stored row ([projection](#private-dto-projection)).

**Does not own:** route inventories (each owning API module's README, once it exists), request and response schemas (the owning packages' browser-safe schema exports), session policy ([authentication and sessions](identities-and-access.md#authentication-and-sessions)), resource authorization ([security and trust boundaries](security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)) or service ownership ([topology](topology.md)).

## Authenticated actor scope

**Reader question:** Whose row may this response contain?

- The verified session user id is the only actor passed to an operation. A missing session answers 401 and the operation is not called. A session storage failure answers 503, also before the operation (`resolveSession` in `packages/platform/authn/src/session.ts`).
- `AuthGuard` only authenticates. The owning operation authorizes the resource, action and purpose in its own transaction.
- A resource the caller may not read gets the same concealed 404 as a missing one, and its body is never another user's row.
- `GET /api/me` returns the session user's own `id`, `name`, `email` and `ownerTag` (`currentUserSchema`). It is not a directory of players.

### Session incarnation

The browser must not apply a response, or send a command, under a session incarnation other than the one that rendered the page ([First Story Experience §6](../../../work/designs/open/first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8); implemented by the API's `OwnerTagGuard` and `OwnerQueryTagGuard` and the browser's `OwnerScope` in `@offscreen/authn-web`):
- `GET /api/me` returns the opaque `ownerTag` ([derivation](identities-and-access.md#session-incarnation-tag)).
- Every story route requires exactly one `X-Offscreen-Owner` header. A missing header answers 428 `web_owner_required`; a malformed or duplicate one 400; a tag unequal to the verified session's tag 409 `web_owner_changed`. The check runs after authentication and before any effect, and reuses the verified actor.
- SSE carries the tag as the `?owner=` query field, because `EventSource` cannot send headers. The tag is not a credential. The API's request logs and spans never record the URL, so it does not reach API telemetry.
- A 409 `web_owner_changed` is not a domain conflict. The client fences the whole session scope: it cancels in-flight reads, clears the private cache, hides private content and asks the player to reload. A page rendered for a different incarnation than the persistent scope reloads by itself. It never replays the click under the replacement tag, and a refused command keeps its recovery pointer.
- The Origin check and resource authorization stay independent of the tag.

## Frozen operation identity

**Reader question:** After a lost response, which request may be sent again?

- For ordinary commands (decision, opening start, retry) the client supplies the operation id (a canonical lowercase UUID). A story launch is the exception: the server mints the `launchId` inside the signed launch quote, one id per quote, and the client sends it back unchanged with Begin (selected, not implemented; [first-playable shared contracts §2.2](../../../work/designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)). Either way the server stores the id with the canonical intent, and a later attempt uses the same id and the same body.
- The same id with an equal intent replays the stored receipt. The same id with a different intent, including a different version fence, is a 409 and changes nothing.
- A replay checks authority, the exact intent and the original receipt before any mutable freshness check.
- A 409, 503 or lost response is never permission to mint a fresh id for the same intent. Every client path, including a second client, has the same rule. A genuinely new attempt (an offered retry) is a new, explicitly consented operation, not a replay.

**Normal:** the player chose option A under operation id `O`. The response was lost. The client sends the same `PUT` with the same id and body, or reads the operation by `O`.

## Accepted response versus committed world

**Reader question:** Did this HTTP status publish the next world state?

- `202` means the command was durably acknowledged; the world consequence may still be unsettled. An identical replay returns the same receipt and is also `202`. A `202` body is never shown as the committed scene.
- `200` on a command means the owner has committed its result. A status GET answers `200` with the current state.
- Each route declares which of the two it returns; a route that does not is not ready ([review a new route](#review-a-new-route)).

## GET truth and SSE hints

**Reader question:** Which response is allowed to replace the scene?

- An owner-scoped GET is the only committed truth. Reads are observational: no enqueue, retry, provider call or state change, and `Cache-Control: no-store` for private data.
- An SSE message is an invalidation hint naming the resource and a view version. It carries no passage body, candidate or private text. On a hint, a reconnect or a heartbeat that shows a changed version, the client GETs.
- Subscribing requires the session and a current authorized read of the resource, re-checked periodically; the stream closes on revocation. A heartbeat proves only that the connection is alive.
- SSE is not an authentication mechanism and never sends a command.

## Error and uncertainty recovery

**Reader question:** What may the client do after a non-success status?

| Status | Meaning | What it must not mean |
| --- | --- | --- |
| 400, 413, 415, 422 | The body, identifier or media type failed validation | Permission to send a corrected paid command under a new id |
| 401 | No valid session; the operation was not called | A reason to retry as a new command under a new session |
| 404 | Missing, or not readable by this caller; one identical concealed body | A way to infer another user's data, or proof that a command was not admitted |
| 409 | The frozen id, a version fence, a stale selection or a changed session incarnation rejected the request; distinguished by `code` | Permission to overwrite blindly or invent a new id |
| 428 | The expected session incarnation tag is missing | Permission to replay the old click after bootstrapping |
| 429 | Bounded overload of this route or stream | A limit for every other route; an automatic mutation retry |
| 503, transport loss | Unavailable or unknown; possibly before the effect, possibly committed | Proof that nothing happened, or proof that a command settled |

Error bodies are stable, sanitized `{code, ...bounded safe fields}`: never a raw SDK, SQL or provider error, input or private metadata. After an unknown outcome the client reads the same operation once; it never infers a known failure.

## Private DTO projection

**Reader question:** Which stored fields is a player response allowed to contain?

A player response is an authorized projection for the session owner, defined by a strict public schema. It is never a stored row. A new public field is an explicit projection change. Player DTOs never carry private intent, other users' prompts, tool ids, receipts, token details, scratch or plan paths, raw references or provider diagnostics. A developer inspection surface is a separate, separately authorized projection, never a player endpoint.

## Review a new route

**Reader question:** What must be reviewed before a new player route exists?

Completing this review does not authorize the route, the command or a player right; product authority and the owning technical contract come first.

| Review | The route is not ready until |
| --- | --- |
| Identity | The session user id is the only actor passed in. A missing session is 401 and the operation is not called. An unreadable resource gets the same 404 as a missing one. Story routes check the session incarnation tag. |
| Command admission | The operation id and the version fence are frozen; the same id with a different body conflicts. `202` is used only when the consequence can still be unsettled. A paid retry never silently mints a new id. |
| Schema and projection | Request and response use strict public schemas; the response is a projection. |
| Client cache | The scene is replaced only from GET. An SSE payload is a hint with no body. A `202` is not stored as committed. |
| Error mapping | Statuses keep the meanings in [error and uncertainty recovery](#error-and-uncertainty-recovery). |

## Service calls are not player routes

A direct HTTP call from one service to another is a command to that owner. It is not a business event, an SSE hint or a player route. A broker message never arrives as a player HTTP body, and a Temporal signal is not an HTTP route. An internal service endpoint is never mounted under `/api`, and a forged service credential is refused. A player's lost response is recovered through the frozen operation id, so a service retry never applies a committed effect twice.

## Contract dependencies

| This claim | Relation | Governing claim | Why a change triggers review |
| --- | --- | --- | --- |
| [Authenticated actor scope](#authenticated-actor-scope) | constrained-by | [Authentication and sessions](identities-and-access.md#authentication-and-sessions) | A session change has to keep 401-before-work and the concealed 404. This page cannot invent an access right. |
| [Session incarnation](#session-incarnation) | constrained-by | [Session incarnation tag](identities-and-access.md#session-incarnation-tag) | The tag's derivation and stability are owned there. |
| [Private DTO projection](#private-dto-projection) | constrained-by | [Selected resource authorization](security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) | What a caller may read stays the authorization rule. |
