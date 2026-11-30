# Cross-route HTTP identity, receipt, and client-read contract

**Selected guarded web protocol E1 (2026-11-29; source realized and accepted at bounded scope 2026-11-30 at `ab4cff1c6093994d655ea2a7e82ad5fa9c7d5ad7`; native qualification incomplete, see [deferred proof](verification-programmes.md#nextjs-foundation-e1-deferred-native-qualification)).** New browser/SSR protected calls use additive `/api/web/v1` on the existing legacy Nest host, with a closed exact method/path alias map to current controllers. No generic pass-through, private operator API, new capability or fallback to unversioned paths. Preserve original Origin, body, query, response and legacy owner/capability authorization; normalize admitted aliases before ordinary API Origin, body size and route policy. Reject ambiguous/encoded bypasses, nested prefixes, unsupported methods and absolute targets. Unversioned routes remain legitimate terminal, fixture and old-artifact compatibility, not guarded E1 certification. Native `/api/auth` OAuth/callback remains public auth entry; no generic auth alias. Require `X-Offscreen-Web-Protocol: 1` on every v1 response, including refusals. `GET /me` and `/admin/me` relative to v1 are observational cookie-only identity bootstrap, optional expected tag compared if supplied; return safe existing DTO and derived owner. All other JSON/read/write routes require exactly one `X-Offscreen-Owner`; missing 428 `web_owner_required`, malformed/duplicate 400, valid credential with unequal tag/purpose 409 `web_owner_changed` without replacement tag or projection/effect; unauthenticated 401, staff denial 403 or existing concealed 404, unavailable 503. Successful JSON/empty protected responses echo exactly one admitted owner tag, except staff enter returns actual new staff tag; successful exit/sign-out echo old admitted tag solely for settlement. Missing/malformed marker or incompatible version is unavailable, never a fallback. Owner-mismatch 409 is not domain-revision conflict and never reissued under a replacement tag.

Guarded scope: existing web-used stories, drafts, storytellers, optional Chamber and Admin methods only, terminal consent/approve (not pair/exchange/token), staff enter player-tagged, staff exit staff-tagged, exact POST `/session/refresh` and `/session/sign-out` relative to v1 using native auth lifecycle and original credentials. SSE `/stories/:id/updates` alone uses exactly one `ownerTag` query field (no owner header), strip before canonical query handling, redact in logs, compare actual cookie incarnation on admission and periodic reauthorization; close on mismatch/revocation and reconnect with original tag. Existing 15s periodic policy, hint-only GET reconciliation and independent stream limits remain. Ordinary SSR reads have 5s absolute headers+body deadline composed with caller cancellation, no redirects or caller-supplied absolute targets, no-store and safe status distinctions. Preserve existing browser JSON/command timeouts and no automatic mutation replay; streaming does not inherit short JSON deadline. [Identity](identities-and-access.md) owns tag derivation, [state](../client/state-and-server-boundary.md) owns browser acceptance. All five older guarantees below continue; v1 strengthens the actual initiating-owner check. No legacy unmanaged/public rollout certification, new spend or domain authority.

**Selected topology and authority.** The browser talks only to the Nest API's `/api/...` player routes. Behind that facade, an internal service command is a separate, narrower boundary ([Service calls are not player routes](#service-calls-are-not-player-routes)). This page owns the rules no single controller owns. Five hold on every authenticated player route, and each has one heading below; [error and uncertainty recovery](#error-and-uncertainty-recovery) gives the shared status meanings:

1. The session owner is the only actor scope ([actor](#authenticated-actor-scope)).
2. A paid or world-changing command is one durable operation. The client supplies its id, the server freezes it, and a retry reuses it ([frozen id](#frozen-operation-identity)). Direct prepared Play and one-Story-Prompt launch follow this; a 202, queued, running or uncertain response names that same operation, and retrying a transport never means "start another story". Historical fork commands likewise name one source scene and produce one child branch identity.
3. A `202` is acceptance, never a committed world ([202 versus commit](#accepted-response-versus-committed-world)).
4. GET is the only committed truth. The SSE committed-view hint is a narrow invalidation channel, never full push and never scene content ([GET versus SSE](#get-truth-and-sse-hints)).
5. A response is a projection for its owner, never a stored row ([projection](#private-dto-projection)).

The launch and fork parts of rule 2 are selected targets for those routes, not source-inspected behavior. Handler headings below were source-inspected at `b3113814`; the named integration tests were read and not re-run, and no provider call was made. This page adds no player right, no retry and no player route.

**Does not own:** the route inventory ([API map](../../../apps/api/README.md), [story routes](../../../apps/api/src/modules/stories/README.md), [draft and opening routes](../../../apps/api/src/modules/drafts/README.md)), Zod shapes ([story-interface](../../../packages/story-interface/package.json) and sibling domain interface packages), session policy ([Authentication and sessions](identities-and-access.md#authentication-and-sessions)), client cache and reload UX ([Commands and hints](../client/state-and-server-boundary.md#commands-and-hints)), Temporal delivery ([Story execution with Temporal](execution-and-delivery.md)), service ownership ([Proposed service ownership](topology.md#proposed-service-ownership)), or staff grants ([Admin topology](../admin/topology-and-authorization.md)).

**Reader question:** What must a second client respect on every authenticated player route, even when the route list lives in a controller map?

**Read one heading:** [actor](#authenticated-actor-scope) · [frozen id](#frozen-operation-identity) · [202 versus commit](#accepted-response-versus-committed-world) · [GET versus SSE](#get-truth-and-sse-hints) · [errors](#error-and-uncertainty-recovery) · [projection](#private-dto-projection) · [new route review](#review-a-new-route) · [service calls](#service-calls-are-not-player-routes) · [unknowns](#unknowns)

## Private developer API Foundation E1

**Selected and owner-ratified 2026-11-29** at `52fafa61558bc6b85077da0c174498f07ce59ace` ([committee pass 02](../../../work/designs/archive/api-foundation/committee/pass-02.md)); initial source foundation accepted 2026-11-30; native qualification NOT RUN. This isolated synthetic operator composition is **not** the guarded `/api/web/v1` legacy adapter, a browser route, an auth grant or a product command. Existing legacy Nest routes, Better Auth, SSE, player/staff owner and SQL command/outbox guarantees remain unchanged. Use one explicit Nest singleton application in `apps/api/src/foundation/`, same workspace, separate compiled entry `dist/src/foundation/main.js`. No legacy app import, Worker/poller, DB/cache/S3/provider/telemetry client, session middleware or generic dispatcher in the loaded foundation graph. The [development owner](developer-environments.md#api-foundation-e1-opt-in) selects its sole loopback Deployment and privileged exec route. Inputs are synthetic and nonsensitive; Temporal history contains them. Privileged kube administrators are outside the cooperative isolation claim.

| Method and exact path | Contract |
| --- | --- |
| POST `/api/developer/v1/missions/:missionId/submit` | Exact JSON `{ "input": "Hello" }`; one native start using prior durable operator intent; 202 only on acknowledged exact Run. |
| POST `/api/developer/v1/missions/:missionId/reconcile` | Same original UUID and input, read-only candidate resolution followed by exact-Run verification. No reissue. |
| GET `/api/developer/v1/missions/:missionId/runs/:runId` | Exact known Run, no body or query, immediate point-in-time verified observation. |
| GET `/api/health/startup`, `/api/health/ready`, `/api/health/live` | Empty 200/503, local state; liveness independent of remote service. |

Mission IDs canonical lowercase UUIDv4; Run IDs canonical lowercase UUID. Input nonblank untrimmed, <=4096 UTF-16 units, well-formed Unicode; exact one-key JSON object, strict UTF-8 validation, 32 KiB encoded body cap, only application/json with absent or UTF-8 charset and absent/identity encoding. No query, unexpected methods/paths, Origin, Cookie or Authorization; no GET body. Unknown path 404. Use Nest without default body parser, route-specific native Express JSON parser, explicit static errors and no-store. Never return raw SDK errors, input, history, headers or credentials. Mission wire shape: `{missionId,workflowId,runId,state}` where workflowId derives from mission ID; 202 `accepted`; 200 `running` or terminal `completed|denied` with exact validated `outcome`, or `failed|cancelled|terminated|timed-out` with static matching `code`. Error body exactly `{code}`: 400 `invalid-request`, 413 `body-too-large`, 415 `unsupported-media`, 429 `admission-busy`, 503 `not-ready` before effect; 409 `already-started` or `execution-mismatch`, 404 `execution-unknown` (never permission to resend), 503 `start-uncertain` or `observation-unavailable`. No 202 on uncertain ack, no automatic retry/new UUID, no cancellation of durable Workflow on lost HTTP response. The [Worker contract](agent-worker.md#api-foundation-e1-shared-mission-compatibility) owns canonical mission and exact read semantics. This is a synthetic direct-start exception only; real paid/game mutations keep SQL admission/outbox.

**Bounded process:** literal `127.0.0.1:3004`, 24 max accepted connections, one request/socket and Connection:close, 16 KiB header limit, absolute 5s receive deadline until validated request and 18s total socket cap. No queue; 2 submit and 6 observation chains per pod; 12s monotonic absolute admitted-operation budget, <=5s each native RPC and <=1s abort settlement grace, compose signals once. Never release a permit while its actual native promise is unsettled. On unsettled abort, fail readiness/admission and initiate nonzero shutdown; disconnected submit after dispatch continues bounded settlement, read-only observation may abort. Verify namespace on each operation; one nonoverlapping readiness probe per 5s, last success <=10s and no subsequent failure, mismatch fatal until owner-verified new generation. Startup 15s absolute; signal latch before acquisition, no Nest competing signal hooks, stop admission/readiness immediately, settle actual admitted work, close HTTP then owned client once; 20s graceful process deadline, 30s Kubernetes grace, incomplete cleanup nonzero. No forced-close option as graceful substitute. Health is not Worker polling or native proof. See [client-only runtime](execution-and-delivery.md#client-only-temporal-runtime) for native connection custody.

**Realization boundary (owner acceptance 2026-11-30).** Source candidate `d49d87157f594c090bbe4dcb3e3e171d9f73295c` contains all 18 Changes / 56 tasks and the maintained native qualification driver. Build, installed-pin local HTTP/RPC fixtures, compiled import closure, wire/settlement/journal and rendered configuration parity passed at the recorded offline tiers. Six inherited environment/image tests fail on the exact DER baseline; the module graph diagnostic identities were unchanged. This is not native, release or production certification. The private synthetic route remains explicitly opt-in and is not authorized for real activation, user data or product adoption by source acceptance. [Deferred qualification and exact evidence boundary](verification-programmes.md#api-foundation-e1-deferred-native-qualification); [driver limitations](../../../apps/api/README.md#known-foundation-e1-driver-gaps); [environment seams](developer-environments.md#api-foundation-e1-integration-and-activation-gaps). D08/D09 and D07 retain authenticated browser/API integration, durable operation admission/delivery and actual playable integration. No public mount or default graph cutover is implied.

## Authenticated actor scope

**Reader question:** Whose row may this response contain?

**Normative status:** source-inspected HTTP behavior. It does not widen who may read a story or a draft. Session policy stays on [Authentication and sessions](identities-and-access.md#authentication-and-sessions).

Stories HTTP handlers call `StoryPlayerIdentity.requireStoryPlayer` through `runStoryRequest` in `apps/api/src/modules/stories/story-http-context.ts` (cookie session or story-only bearer). `DraftsController.run` and `OpeningsController.run` still call `IdentityService.requireUser`. Each path passes that user id in as `ownerId` before the application operation. No session throws Nest `UnauthorizedException` (HTTP 401) and the operation is not called. A driver failure while reading the session throws HTTP 503 `Identity service unavailable`, which is also before the operation.

Story snapshot and resolution-receipt reads require `story.ownerId` to equal that session id. A miss throws `StoryError('not_found')`, which the controller maps to HTTP 404 `{ code: 'not_found' }`. Draft reads and saves use `DraftError('not_found')` and the same status and code. The other-session cases in the resolution, SSE, and draft integration tests assert 404. An empty cookie asserts 401. An unknown resolution id for the owner also asserts 404.

**Normal:** the signed-in owner calls `GET /api/stories/:id` or `GET /api/stories/:id/resolutions/:operationId/receipt` and receives that owner's projection.

**Negative:** 401 and 404 keep the meanings in [Error and uncertainty recovery](#error-and-uncertainty-recovery). A missing id and an id the caller does not own share the 404, and its body is never that user's row.

`GET /api/me` returns the caller's own `id`, `name`, and `email`. It is the session user, not a directory of players.

Admin staff routes and Chamber routes are outside this verified set. See [Unknowns](#unknowns).

## Frozen operation identity

**Reader question:** After a lost response, which request may be sent again?

**Normative status:** source-inspected for resolution admission, opening request and retry, and draft save. Other command families are [unknown](#unknowns). The lifecycle rule is [Five owners](../engine/lifecycle-and-compatibility.md#five-owners). This heading is the HTTP consequence.

The client supplies the operation id. The server stores that id. A later attempt uses the same id and the same body.

Resolution admission in `admitStorytellerResolution`:

- The same `operationId`, the same `expectedRevision`, and a deep-equal submission leave the stored submission in place. The HTTP handler is still `PUT` 202. That identical call still goes through admission, including an enqueue of the same operation id. It is a command replay, not a receipt GET.
- The same `operationId` with a different revision or a different submission throws `StoryError('conflict')` (HTTP 409) and leaves the stored submission in place.
- A different `operationId` while a resolution already exists for the current revision throws conflict (HTTP 409).

The resolution integration test asserts that sequence: the first `PUT` is 202, the identical `PUT` is 202, a changed option is 409, and a fresh UUID is 409.

Opening request uses the path id as the generation id. On the scripted opening module, `createGenerations.insert` keeps the existing row when the input is deep-equal and throws `GenerationError('conflict')` when that id is reused with different input. On the storyteller opening module, the same id is kept when draft, revision, content id, and start package match. A difference in one of those fields throws `GenerationError('conflict')`. In both opening modules, a prior row owned by someone else, or of another generation kind, throws `GenerationError('not_found')` (HTTP 404). A second opening while the latest one is `pending`, `running`, or `uncertain` throws `GenerationError('busy')`. The opening controller maps `busy` to HTTP 409. That 409 allocates no replacement generation id.

Opening retry is `PUT /api/drafts/:draftId/openings/:id/retries/:retryId` with HTTP 202. The handler loads generation `:id`. When recovery rules allow it, the same row returns to `pending` and `storytellerRetry` records the supplied `retryId`. The handler inserts no new generation id. A retry the recovery rules reject throws conflict (HTTP 409).

Draft save uses the client-supplied draft id and `expectedRevision`. An identical body is returned unchanged when the server revision equals the submitted `expectedRevision` or is exactly one higher. A different body at the wrong revision throws `DraftError('conflict')` and the row stays as it was. The draft integration test asserts that one of two concurrent different saves is 200 and the other is 409, and that a stale `expectedRevision` is 409.

The version field name is part of the frozen body. Resolution and draft save use `expectedRevision`. Start uses `expectedDraftRevision`. Interval control uses `expectedControlRevision`. A different fence under the same operation id is a conflict.

**Normal:** the player chose option A under operation id `O` and revision 1. The response was lost. The client sends the same `PUT` with the same id, revision, and option A.

**Negative:** retrying a paid operation must not be described as silently minting a fresh operation id. This applies to every client of these routes, including the terminal presentation: a second client path has no exemption from the frozen id, the version fence or the conflict rule, and recovering from an ambiguous failure reuses the same operation. A 409 from a changed body, a second resolution id, or a busy opening is not permission to invent a new id.

## Accepted response versus committed world

**Reader question:** Did this HTTP status publish the next world state?

**Normative status:** source-inspected for the handlers that declare `@HttpCode`. Handlers that omit `@HttpCode` are [unknown](#unknowns) as a class. This section is not a route catalogue.

| Handler | Declared status | What the handler has done when it returns |
| --- | --- | --- |
| `PUT /api/stories/:id/resolutions/:operationId` | 202 | Awaited resolution admission, then returned the current public snapshot. Admission can leave `resolution.state` at `pending`. |
| `PUT /api/drafts/:draftId/openings/:id` and its retry | 202 | Awaited opening request or retry, then returned the opening preview. Preview `state` may still be `pending`. |
| `PUT /api/stories/:id/start` | 200 | Awaited start, then returned the current public snapshot. |
| `PUT /api/stories/:id/controls/:operationId` | 200 | Awaited the interval control, then returned the current public snapshot. |
| `PUT /api/drafts/:id` | 200 | The draft transaction returned the saved row, or the identical replay of the current row. |

The resolution fixture's 202 body still has story `revision` 1, `resolution.state` `pending`, and `canRespond` false. After that same operation is completed in the fixture, the receipt `state` is `settled`, the snapshot `resolution` is null, and the story revision has moved. The 202 body was a read of the not-yet-settled snapshot.

Interval control is the contrasting case on [Implemented fixed interval](execution-and-delivery.md#implemented-fixed-interval): HTTP 200 for that control means the database change has committed, even when Temporal has not yet received the wake hint. This page keeps 200 and 202 as different outcomes. It does not restate the worker.

**Normal:** show the 202 snapshot as accepted and still pending. Replace the scene from a later GET whose revision or receipt state says the world moved.

**Negative:** an HTTP 202 is not a settled world consequence. An SSE message is not one either. See [GET truth and SSE hints](#get-truth-and-sse-hints).

## GET truth and SSE hints

**Reader question:** Which response is allowed to replace the scene?

**Normative status:** source-inspected. Client cache keys and polling intervals stay on [Commands and hints](../client/state-and-server-boundary.md#commands-and-hints). This heading says what the HTTP messages are.

`GET /api/stories/:id` is the owner-scoped public snapshot. `GET /api/stories/:id/resolutions/:operationId/receipt` is the owner-scoped receipt. The receipt reader selects and returns. Its own comment says it does not enqueue, retry a provider, or update a generation row. The resolution fixture records outbox count and generation `state` / `status_revision` around that GET and asserts they are unchanged. A missing or unowned receipt is 404. An empty cookie is 401.

Receipt fields are `operationId`, `storyId`, `state` (`admitted`, `processing`, `settled`, `failed`, `uncertain`), `viewVersion`, `resolutionVersion`, `reason`, `recovery`, and `requestDigest`. Stored generation `pending` is reported as `admitted`. Stored `running` is reported as `processing`. `admitted` and `processing` are distinct from `settled`. `recovery` is a coarse hint. The attempt-level retry gate remains authoritative. A `retry` hint still names the existing operation.

`GET /api/stories/:id/updates` is Server-Sent Events. Subscribe requires the session and a successful owner read of the story. Anonymous is 401. Another owner is 404. A committed-view hint matches `storyUpdateHintSchema`: `eventId`, `storyId`, `viewVersion`, and `kind: 'committed-view'`. The updates fixture asserts the hint has neither `paragraphs` nor `candidate`.

Heartbeat data is `{ ok: true, listenerHealthy }` about every 15 seconds (`HEARTBEAT_MS`). `listener-recovered` data is `{ ok: true }` after LISTEN reconnects. Heartbeats continue while `listenerHealthy` is false. A heartbeat does not show that NOTIFY is healthy, and it does not show that the story changed.

Story list pagination uses a `before` story id. Draft list pagination uses a `cursor`. Those query names apply to different resources. The module READMEs keep the per-route detail.

**Normal:** on `story-update`, or on `listener-recovered`, GET the snapshot, and GET the receipt while the operation is still unresolved. Ignore a hint whose `storyId` is a different story.

**Negative:** an SSE message is not a settled world consequence. Render the next passage from GET. A heartbeat does not send a paid command.

## Error and uncertainty recovery

**Reader question:** What may the client do after a non-success status?

**Normative status:** source-inspected mapping for the story, draft, and opening controllers. It is not a new recovery right. Explicit player recovery UX stays on [Commands and hints](../client/state-and-server-boundary.md#commands-and-hints).

| Status | Where it is mapped | What it means here | What it must not mean |
| --- | --- | --- | --- |
| 401 | `requireUser` when the session is missing | The application operation was not called. | 401 is not a reason to retry as a new command. |
| 400 | `invalid`, and `OpeningInputError` | The body or identifier failed validation. | A corrected paid command under a new id. |
| 404 | `not_found` | The id is missing or not owned by this session. | 404 must not be described as a way to infer another user's data. |
| 409 | `conflict`, and opening `busy` | The frozen id, version fence, or in-flight opening rejected the write. A draft conflict leaves the saved row unchanged. | 409 must not be described as permission to overwrite a draft blindly. |
| 429 | SSE subscribe when `story_stream_limit` or `owner_stream_limit` is thrown | This stream was refused. | A limit for every other route. Those limits were not read. |
| 503 | `unavailable`, any other thrown error in these handlers, an identity driver failure, or a missing update hub | The handler did not produce the projection. | Proof the story was deleted, or proof a command settled. |

`StoryError` responses are `{ code, reason? }`. `reason` is included only when the error carries one. The unowned story read and the unowned receipt throw `not_found` with no reason. `DraftError` and `GenerationError` responses from these controllers are `{ code }` only.

An uncertain generation is reported on the receipt as `state: 'uncertain'` and `recovery: 'operator'` when the state is uncertain or the failure code is `usage_uncertain`. That hint is operator recovery of the existing operation. It allocates no fresh operation id.

**Normal:** on 409 for a draft, GET `/api/drafts/:id`, keep the unsaved local edits, and submit again only against the revision that GET returned, with the same draft id.

The "must not mean" column is this section's negative.

## Private DTO projection

**Reader question:** Which stored fields is a player response allowed to contain?

**Normative status:** source-inspected for the public schemas and presenters named here. It is not an audit of every JSON key on every route, and it adds no disclosure.

A player response is an authorized projection for the session owner. It is not the stored generation row.

- Public choice options (`choiceSpecificationSchema`) are `id`, `label`, optional `description`, and optional `risk`. The schema has no `intention` field.
- `playablePresentation` maps a playable offer's options to `id` and `label` only.
- The resolution receipt schema has no submission field. The resolution fixture asserts the chosen option id is absent from the receipt JSON, and asserts the scripted fixture's hidden intention strings are absent from the public snapshot JSON.
- Scripted and storyteller opening reads return `openingPreviewSchema`: id, source revision, currentness, mode, state, optional storyteller, content, and package fields, optional `canRetry`, and a nullable candidate of scene content plus a choice. They omit `attemptId` and the stored generation input.
- A mechanical opening candidate copies `plan.intention` into option `description` and `plan.risk` into `risk`. That description is visible choice text on the authorized preview. It is not a provider prompt, and it is not another owner's row.

Chamber inspection can read a selected intention through the developer adapter. That adapter is not this player projection, and this page does not make it a player endpoint.

**Normal:** render the snapshot's choice labels. Reload the scene with GET. Read operation progress from the receipt fields listed above.

**Negative:** a 404 body is not another user's snapshot. A public label, and a mechanical `description`, are not a request for stored prompts, attempt rows, or unselected plan consequences.

## Review a new route

**Reader question:** What must be reviewed before a new player route exists?

**Normative status:** a review checklist for a future route. Completing the checklist does not authorize the route, the command, or a player right. Product authority and the owning technical contract come first.

| Review | The route is not ready until |
| --- | --- |
| Identity | The session user id is the only owner passed in. A missing session is 401 and the operation is not called. Another owner receives the same 404 as a missing id, and the body has no foreign row. |
| Command admission | The operation id and the route's version field stay frozen. The same id with a different body conflicts. HTTP 202 is used only when the world consequence can still be unsettled after the response. A paid retry names the existing operation id. |
| Schema and contracts | Request and response use a strict public schema. The response is a projection. A new public field is an explicit projection change. |
| Client cache | The scene is replaced from GET. An SSE payload, when one exists, is an invalidation hint and has no passage body. A 202 is not stored as a committed scene. |
| Security | An unowned id and a missing id share 404. The body does not say that another account holds the id. |
| Error mapping | 400, 401, 404, 409, 429, and 503 keep the meanings in [Error and uncertainty recovery](#error-and-uncertainty-recovery). |

Each row fails by contradicting its owning heading: minting a fresh id after 401 or a lost paid response, returning a raw generation or story row, treating a 202 or SSE message as the settled scene, claiming a 404 means another account holds the id, or overwriting a draft after 409.

## Service calls are not player routes

**Reader question:** Does naming a service add a player HTTP route, or turn a broker message into one?

**Normative status:** the player-versus-service boundary below is the selected topology. One internal command pair is implemented; the rest is a proposed target from 2026-11-19. This heading adds no player route.

Current runtime: a player command is direct HTTP to the Nest API. The actor, frozen operation id, 202, GET, and error headings above still govern that call. With `GAME_AUTHORITY_MODE=distributed`, Nest forwards only the owned snapshot read and one scripted resolution to Game Authority at `GET /internal/v1/stories/:storyId` and `PUT /internal/v1/stories/:storyId/resolutions/:operationId`. The browser still calls `/api/stories/...`. The internal server does not mount `/api`. A forged service credential is refused. A wrong owner is not found. The same operation id returns the stored admission. Start, campaign commands, and publication are not on that server. Embedded mode (unset `GAME_AUTHORITY_MODE` on host processes) does not make the internal call. The source map is [Game Authority](../../../apps/game-authority/README.md).

Selected boundary (target, 2026-11-19): a direct HTTP call from one service to another is a command to that owner. It is not a business event, not an SSE hint, and not a player route. A broker message never arrives as a player HTTP body. A Temporal signal is not an HTTP route on this page. Player routes do not accept a notification command or a fictional-market command from the browser. `GET /api/stories/:id/scenes/:sequence` is an owned historical read of that story's checkpoint. It does not assemble the scene from live campaign or item tables, and it does not authorize a command from a historic offer. The live snapshot stays `GET /api/stories/:id`. Start, campaign commands, and publication stay where they are.

**Negative:** a fresh player operation id never recovers a lost response (see [Frozen operation identity](#frozen-operation-identity)), so it cannot duplicate an admitted roll, a story-item transfer, or another committed effect. An imaginary market is not a service. This page does not add a market endpoint. Effect identity stays on [Proposed service schemas and delivery records](data-and-persistence.md#proposed-service-schemas-and-delivery-records).

## Contract dependencies

| This claim | Relation | Governing claim | Why a change triggers review |
| --- | --- | --- | --- |
| [Authenticated actor scope](#authenticated-actor-scope) | constrained-by | [Authentication and sessions](identities-and-access.md#authentication-and-sessions) | A session or membership change has to keep 401-before-work and owner-scoped 404. This page cannot invent an access right to absorb that change. |
| [Frozen operation identity](#frozen-operation-identity) | constrained-by | [Five owners](../engine/lifecycle-and-compatibility.md#five-owners) | Lifecycle command identity says a retry reuses the captured operation. The HTTP rule has to keep that id. |
| [GET truth and SSE hints](#get-truth-and-sse-hints) | co-change | [Commands and hints](../client/state-and-server-boundary.md#commands-and-hints) | Client invalidation has to keep GET as the scene. A hint payload change has to be reviewed with that client rule. |
| [Private DTO projection](#private-dto-projection) | constrained-by | [Authentication and sessions](identities-and-access.md#authentication-and-sessions) | What the viewer may read stays the access rule. A public field that exposed another owner's stored row would violate it. |
| [Service calls are not player routes](#service-calls-are-not-player-routes) | constrained-by | [Proposed service schemas and delivery records](data-and-persistence.md#proposed-service-schemas-and-delivery-records) | A player HTTP replay stays on the frozen operation id. It does not become permission to apply a committed effect again. |
| [Service calls are not player routes](#service-calls-are-not-player-routes) | constrained-by | [Commands, business events, and workflows](execution-and-delivery.md#commands-business-events-and-workflows) | Direct HTTP, a broker event, and a Temporal workflow stay different transports. This page cannot turn a broker message into a player route. |

## Unknowns

These were not established in the files read for this page.

- Settings, campaign-action, activity-control, document-admission, visit-ack, fork, and custom-intent handlers take an id in the URL. Their admission functions were not read. A fresh UUID is not assumed to be rejected the way resolution admission rejects one.
- Several `PUT` handlers omit `@HttpCode`. This page states no default status for them, and it states no world-commit claim for them.
- The controller comment on custom-intent interpretation says that handler does not mutate game state. The application function was not traced, so that comment stays unverified here.
- `PUT /api/stories/:id/start` is declared HTTP 200 and returns the snapshot from the awaited application call. Whether a later worker write can still follow that 200 was not traced past that call.
- SSE `429` was read only on the story-update subscribe path.
- Admin controllers and Chamber controllers were not re-audited. They are not evidence for the player-route rules above.
- Response bodies for a missing id and for another owner were not compared byte for byte. The named tests assert status 404 in both situations. That is not a timing-oracle result.
- No integration test named here was re-run at `b3113814`.

## Evidence read

Read at `b3113814`, and not re-executed (the `packages/story-engine/src` links below are the current owners of what `b3113814` read under the since-removed `packages/application`):

- [identity.ts](../../../apps/api/src/modules/auth/identity.ts)
- [stories route map](../../../apps/api/src/modules/stories/README.md)
- [drafts controller](../../../apps/api/src/modules/drafts/controller.ts)
- [openings controller](../../../apps/api/src/modules/drafts/openings-controller.ts)
- [story-update hub](../../../apps/api/src/modules/stories/story-update-hub.ts)
- [resolution admission](../../../packages/story-engine/src/storyteller/admission.ts)
- [opening request and retry](../../../packages/story-engine/src/storyteller/openings.ts)
- [generation insert](../../../packages/story-engine/src/generations/service.ts)
- [scripted opening busy check](../../../packages/story-engine/src/generations/openings.ts)
- [draft save](../../../packages/story-engine/src/drafts/index.ts)
- [receipt reader](../../../packages/story-engine/src/stories/resolution-receipt.ts)
- [story wire shapes](../../../packages/story-interface/src/stories.ts)
- [opening wire shapes](../../../packages/story-interface/src/openings.ts)
- [interaction wire shapes](../../../packages/story-interface/src/interactions.ts)
- [playable presentation](../../../packages/storyteller/src/tasks/playable-proposal.ts)
- [resolution HTTP test](../../../tools/api-integration/test/story-resolution.integration.ts)
- [SSE HTTP test](../../../tools/api-integration/test/story-updates.integration.ts)
- [draft HTTP test](../../../tools/api-integration/test/drafts.integration.ts)
