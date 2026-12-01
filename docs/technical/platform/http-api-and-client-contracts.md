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

## Narrative application edge E1 (D07/D09)

**Selected application-edge architecture; owner-ratified 2026-12-01 at `c99b1b9de7904223deac1933db0b3df909f80112`.** [Owner decision](../../../work/designs/open/playable-campaign-integration/OWNER-ACCEPTANCE.md) · [independent Pass 02](../../../work/designs/open/playable-campaign-integration/committee/pass-02.md). No source construction, real composition acceptance, native qualification or live authorization is implied. This is the renewed provider-free narrative profile only; legacy and D08 fixture contracts remain unchanged.

D09 owns wire, bounded transport and observation invariants; D07 owns application feature composition, not another runtime or operation ledger. The [D04 command/read contract](../../../packages/domain/campaign-authority/PLAYER-SEAM.md) owns decoded commands, receipts, strict read DTOs, primitive validation, canonical domain request bytes and stable owner/key identity. The native actor is request-bound, supplied only by the existing identity authority; domain permission and replay checks belong to D04's transactions. Exact original PUT replay reconciles retained canonical bytes and digest before freshness; GET never establishes byte equality with a hypothetical input, wakes work, re-arms execution or publishes. Distinguish client key, internal operation and native execution identity. No caller-supplied actor/digest, session-revocation-at-commit promise or new provider permission. Use one D04-owned pure codec implementation in `@offscreen/story-interface/narrative-campaign`, selected by the [D04 physical correction](../../../work/changes/open/campaign-scene-authority/readiness/edge-pkg-correction.md). D04 server and D07 web/API consume the same pure public interfaces; the SQLful authority package exports only `/server` and `/persistence`, no `/contracts` alias. D07 owns independent `@offscreen/story-interface/narrative-wire` raw-byte framing. No browser dependency on server/persistence packages, duplicate codecs or module-graph exception. Placement is settled at planning level; focused independent review and actual D04 export/P01 evidence on the authorized target still gate codec-consuming dispatch (see [construction register](../../../work/changes/open/playable-campaign-integration/README.md#material-physical-seam-holds)).

Selected namespace `/api/application/v1` (seven operations, no wildcard dispatch):

| Method and suffix | D04 port | Request cap | Response cap |
| --- | --- | --- | --- |
| PUT `/campaign-launches/:clientOperationId` | submitOpening | 196608 B | 1024 B |
| PUT `/campaigns/:campaignId/decisions/:clientOperationId` | submitDecision | 2048 B | 1024 B |
| GET `/campaign-operations/:clientOperationId` | readOperation | 0 | 1024 B |
| GET `/campaigns/:campaignId` | readCurrent | 0 | 131072 B |
| GET `/campaigns/:campaignId/history` | readHistory | 0 | 131072 B |
| GET `/campaigns/:campaignId/scenes/:sequence` | readScene | 0 | 131072 B |
| GET `/campaigns` | listCampaigns | 0 | 196608 B |

Use D04's canonical lowercase variant UUIDv4 and canonical positive decimal sequence 1..2048, no leading zero, sign, encoded segments, duplicate slash, fragments or alternative methods. Opening path/body key must match; decision path/body key AND campaign must match before invocation. No query except history/collection. Canonical optional query grammar: history `?limit=N`, `?before=N` or `?limit=N&before=N`; collection `?limit=N`, `?createdAt=T&clientOperationId=K` or `?limit=N&createdAt=T&clientOperationId=K`; no query also valid, default 20. N is 1..50 for limit, 1..2048 for before; T exact 24-character UTC millisecond ISO string `YYYY-MM-DDTHH:mm:ss.sssZ` with valid date and roundtrip, K canonical UUIDv4. Collection cursor is one pair, never partial; D04 checks current owner and exact timestamp. Builder emits literal ASCII including colons (not URLSearchParams percent escaping); reject unknown/duplicate/out-of-order fields, percent-encoding, empty query and plus. At most 256 target bytes for player routes, retain fixture 128. Canonical query grammar must be proven on actual browser, Next rewrite, API raw original target and direct API; normalization upstream can erase original spelling, so do not claim preservation of unseen raw bytes. Any malformed/disabled/unsupported renewed target stays out of legacy routes, no fallback. Route policy chooses fixed method/path template and caps before allocating a permit. Safe D08 host refusal vocabulary remains distinct from D04 domain refusal.

Map confirmed recorded preparing/admitted/running PUT to 202; held/uncertain/published/rejected PUT to 200; all authorized GET receipts/read DTOs to 200. Exact D04 code/status pairs: 400 invalid-command; 404 not-found (concealed); 409 key-conflict/stale-choice/not-eligible/capacity; 503 admission-unknown or observation-unavailable. Only typed D04 result may emit domain refusal. Host failures keep D08 marker/code rules; after invocation timeout/loss does not certify no admission, and local unavailable cannot synthesize a durable held/uncertain state. Strictly distinguish owner-change 409 from domain 409. Validate marked success owner tag (exact initiating tag) and route status+DTO+identity before accepting; error handling follows existing D08 exact header policy, not a second auth scheme. No cache, redirects, raw result, account ID, SQL/native identity or provider detail. If no valid reply after invocation, client holds ambiguity even on unexpected status/code/body. Bound safe error bodies to 1024 B, no private text. Never send new scene prose inside a receipt; publication reference triggers authorized read only.

### Compact framing and settlement

Reuse D08 aggregate header/credential/security/framing precedence and native root adapter, with exact PUT origin check, detached native player proof and initiating owner-tag comparison before any domain invocation. Root raw classifier and private admitted context are authoritative; exact handler verifies its own route ID. No legacy parser, generic dispatcher, fallback, new lane or public native start. BodyParser stays disabled for renewed targets; legacy policy unchanged. No content compression. PUT exact application/json; absent/identity encoding, one canonical decimal Content-Length or single chunked, never both. GET zero body, absent/0 length, no transfer encoding. Compare canonical decimal length lexically against route cap before conversion. Allocate one bounded buffer only after permit; check length before copy, actual end/complete and declared-length agreement, no retained tiny-chunk list. Node may assign following bytes to another parsed request; every parsed request independently passes admission. Visible malformed framing refuses; incomplete/unread message closes through bounded actual cleanup. Preserve the 16 KiB aggregate header cap, separate preheader/proxy bounds, target 256 bytes for narrative and 128 for fixture. Conditional headers never synthesize 304. Browser/SSR independently enforce decoded byte caps, reject redirects, unknown markers, HTML and malformed responses; exact route/identity/status/DTO and initiating tag on success, no owner echo on errors. Native proof of effective Next path/query and raw API target; do not claim access to pre-normalization spelling erased upstream.

Selected wire v1 is exact compact native `JSON.stringify` spelling of ordinary decoded data, not a second canonical domain commitment. Reject BOM, invalid UTF-8, raw over-cap. Before native parse scan UTF-16 once with quote/escape state, matching bracket stack (depth <=16) and conservative `1 + open + colon + comma <=20000` outside strings; refuse malformed nesting/string termination. Native JSON.parse owns syntax; iteratively count parsed nodes (root and every array element/object property value, <=10000) and container depth <=16. Require `JSON.stringify(parsed) === inputText` to reject duplicate decoded keys, alternate escapes, extra whitespace, -0 and noncanonical numbers. Never merge parsed objects or invoke user code. The exact decoded DTO validator owns scalar validity, field shape, safe integers, optional presence, identity and domain canonical equality. Sender uses only validated ordinary DTO, serializes once, checks UTF-8 cap and correlation. No truncation or arbitrary JSON spelling guarantee. Same guard for bounded read responses before route DTO decode; native/combined legal-extrema proof remains required. This replaces the earlier lexical-tokenizer proposal, not D08 fixture spelling.

One exact nonqueued permit in the selected mode. Absolute monotonic host deadline 4s, receive cutoff <=min(2s,remaining), browser/SSR total 5s, D04 deadline clipped to remaining positive host budget; no fresh phase after deadline, drain or connection loss. Busy marked 429, draining/stuck 503; no retry loop. Opening PUT records confirmed reservation only, never awaits mission. Track actual receive/cleanup, native authentication and started domain promise, including late resolve/reject; logical timeout or HTTP loss does not release actual capacity. Reuse root permit, exact phase/token, stale-callback fencing, existing 20s outstanding diagnostic and DB shutdown custody. Also track actual native response finish or socket teardown; install listeners before write, verify already closed state, destroy incomplete writer/socket by original deadline with bounded cleanup and await actual teardown. Finish is not client delivery or durable outcome. No second status, detached work or `Promise.race` as settlement. Post-invocation serialization failure/timeout/loss is ambiguous; emit safe admission-unknown/observation-unavailable only if writable/eligible, otherwise loss. No rollback assertion. Preserve no-store, exact marker/content type/byte length, no Set-Cookie/Location/ETag/Last-Modified. One JS permit does not bound proxy/kernel connections or aggregate buffered busy responses; actual finite connection, request and buffered-byte limits, slow reader and legacy coexistence proof remain gates. No global legacy timeout/parser changes.

[Browser custody](../client/state-and-server-boundary.md#narrative-application-client-e1-d07d09) · [Selected profile](deployment-and-compatibility.md#narrative-application-profile-e1-d07d09) · [Proof](verification-programmes.md#narrative-application-edge-e1-d07d09).

## Authenticated application integration E1 (D08)

**Selected, owner-ratified 2026-11-30; construction and native qualification NOT RUN.** Architecture `eaa59a7a5f9b4115a1289283255fab1fb45142a5`, [independent corrective verdict](../../../work/designs/open/authenticated-api-web-integration/committee/pass-02.md). This is the renewed application boundary inside the existing `game-api`, distinct from the legacy `/api/web/v1` alias and private synthetic Foundation E1. No generic route, session store, pool, service, workflow, provider or release activation. The existing identity authority and legacy behavior remain. D08 selects only the explicit development fixture; the separate [ratified narrative edge](#narrative-application-edge-e1-d07d09) selects D07/D09 transport and requires real composition and native proof before enablement. No operation ledger or Temporal admission here.

### Fixture methods and codec

| Method and target | Authorization | Success body |
| --- | --- | --- |
| GET `/api/application/v1/fixtures/alpha` | Current native player A, correct initiating tag | `{"fixtureId":"alpha","label":"Alpha fixture"}` |
| GET `/api/application/v1/fixtures/beta` | Current native player B, correct initiating tag | `{"fixtureId":"beta","label":"Beta fixture"}` |
| POST `/api/application/v1/fixtures/compute` | Current native player A, correct tag, exact configured origin, fixture-specific developer grant | `{"sum":13}` for input `{"left":4,"right":9}` |

A and B are distinct actual native account IDs from trusted owned configuration, not literal production IDs. A is the only fixture developer; B may read own fixture but cannot compute. Unknown or foreign fixture is same 404/code; no owner string in public DTO. Read data immutable, no game state, persistence, SQL beyond native identity, external effect or generic execution. Compute accepts the deliberately narrow canonical UTF-8 bytes `{"left":<integer>,"right":<integer>}` in exact order, ASCII digits 0..999 without leading zeros, no whitespace, BOM, duplicate/unknown fields, escaped keys, exponent/fraction, or trailing bytes. Client constructs exact compact JSON using fixed fields; decoder checks entire byte/string form (including no trailing newline), not JSON.parse then shape-check. Sum 0..1998. This artificial encoding is fixture-only, not a requirement on domain JSON. Body limit 1024 raw bytes; exact `application/json`, identity/no content encoding, no query; GET zero bytes. Response uses the fixed native writer below, not Express send/json; strict known DTO, <=4096 UTF-8 bytes, no-store, no Set-Cookie/redirect; marker `X-Offscreen-Web-Protocol: 1` for admitted namespace; owner echo only on valid success, no replacement tag on mismatch. Web must compare exact admitted tag, marker, strict DTO and capture before rendering. SSR uses fixed service binding and explicit GET only; browser compute exact same origin. Bootstrap/lifecycle remain legacy; no new bootstrap.

### Ingress, fixed response and request custody

- `apps/api/src/app.ts::createApp` selects a validated optional renewed module explicitly in dynamic module `imports`, not via lab optional extension. A new lane instance is created once by the root and shared with its explicit module/provider, route gate, adapter and DB lifecycle. No dependency on legacy story providers. A private context keyed by actual request is the only route admission handle. Early middleware at existing raw target entry classifies renewed literal target, rejects invalid/disabled namespace and security/framing headers, attaches immutable route/credential snapshot only for exact admitted path/method, then allows Nest routing. No `next()` settlement assumption. Existing legacy alias and generic API policy run only on nonrenewed requests; native handler path remains unchanged. Keep one global `api` prefix; controller literal paths `application/v1/fixtures/{alpha,beta,compute}`. No rewrite to unversioned controllers, no dynamic path/wildcard. Each handler checks exact private context and its own route ID, including any Nest/Express alternate spelling; missing/wrong context refuses, never executes. Disable module and proof page in ordinary profile; early namespace guard still refuses attempts. Next `proxy.ts` and `next.config.ts` add the three literal paths only under selected dev binding. A proxy cannot observe original bytes erased before its request object; enforce effective path and never cross authority or fall back. Prove real Next/Express ingress variants and direct API. No claims about unseen pre-normalization wire bytes.

- Keep `bodyParser:false`. Enabled composition installs conditional legacy `express.json({limit:'64kb'})` only without renewed admitted context; disabled keeps existing parser. Exact controller `@Req/@Res` invokes and awaits one full lane chain. No `@Body()`, no automatic success serialization; gate has no permit. For all renewed application JSON responses (including gate refusals where a body is legal) use a single bounded writer: construct only the known DTO or `{code}`, JSON.stringify once, UTF-8 Buffer <=4096, explicit status, `Content-Type: application/json; charset=utf-8`, exact byte `Content-Length`, `Cache-Control: no-store`, marker `X-Offscreen-Web-Protocol: 1`; set owner header only for exact successful 200 from admitted proof, otherwise remove it. No Set-Cookie, Location, ETag or Last-Modified; use native `ServerResponse.end(bytes)`, not Express `send/json`, redirects, or automatic serialization. Ignore conditional headers for these finite non-cacheable reads (including `If-None-Match: *`); no implicit 304 or precondition response. Validate/serialize before committing headers; on already committed/failed socket destroy or end safely, never write a second status. HEAD/unsupported methods never invoke; Node may suppress body for HEAD, and native protocol refusal may have no marker. No global legacy ETag/parser changes. On unread refusal or receive failure set `Connection: close`, end safe response if possible and destroy if not closed by <=1s bounded cleanup. Track actual admitted receive cleanup; no reuse of an incompletely received message. A pre-admission refusal has no application permit, and is not a whole-host connection quota.

- POST exact `application/json`, absent/identity encoding, canonical decimal Content-Length <=1024 or single `chunked` Transfer-Encoding, never both. Count only actual **native HTTP-framed message body** bytes (including chunked decoded data, not framing overhead); reject mismatched observable completion, malformed framing, overflow and unsafe unread bodies. A lower declared length can cause Node to parse following bytes as another message; they cannot be attributed to the first body by application code. Every parsed request independently passes raw route/credential/actor admission; close unsafe unread messages, do not claim detection of bytes already assigned to another message. GET body zero, length absent or 0, no transfer encoding; reject Expect if visible (Node may already emit 100). Duplicate security/framing headers and mixed framing reject if visible; Node parse errors may close without marker/status. Header stage cap 16 KiB aggregate names/values/delimiters at Nest, target <=128 bytes, separate from Node preheader and proxy budgets. No global legacy timeouts or body limit change. Next 16.3.5 `resolve-routes.ts` early slash/backslash redirects, cloneable body and destination normalization, `proxy-request.ts` URL reconstruction/30s default proxy timeout and downstream response close prove the intermediary is not byte preserving (pinned upstream behavior). Exact effective target at Next and exact `originalUrl` at Nest, including any visible query separator, must be one admitted literal path and method. Gate refuses visible alternate encodings; an already normalized indistinguishable canonical request may reach its own authorized handler. No cross-authority fallback. Browser protected client constructs only literal relative paths, SSR only admitted fixed-service GET; both use fetch `redirect:'error'`, no-store, bounded response read (4096 decoded bytes), exact status, single marker, admitted success tag and strict DTO; refuse redirects/opaque or HTML/unmarked/malformed/304 as protocol unavailable, not authorization or sign-out. No replacement tag or retry/fallback. Reject unexpected response owner tag on errors; safe marked 401/409 retire under existing owner rules, 503 unavailable; reject invalid body/code/status pairing. Normal browser navigation/sign-in remain separate. Upstream buffering and normalization before proxy and native parse errors are outside the 1 KiB/4s application contract; preserve global Next/Express behavior.

- Exact precedence for literal supported target: disabled/unsupported 404 `web_not_found` -> malformed headers/credential mode 400 `web_malformed` -> wrong/missing POST Origin 403 `invalid_origin` -> missing tag 428 `web_owner_required` / malformed tag 400 -> draining/stuck 503 `web_unavailable` / busy 429 `web_rate_limited` -> body too large 413 `web_body_too_large` / receive or decode failure 400 `web_malformed` (deadline 503) -> native missing/expired 401 `unauthenticated`, dependency/invalid native proof 503 -> valid foreign/current-incarnation mismatch 409 `web_owner_changed` -> fixture owner 404 or developer 403 `web_forbidden` -> success. A syntactically valid staff-purpose tag is correlation only; after valid native player proof it mismatches and returns 409 without replacement. Malformed tag syntax is 400; absent/invalid session is 401. No staff authority invoked. Unknown/malformed target and pre-admission Node/Next refusal can lack marker; client does not treat them as trusted API success. No private data/tag on any failure. Actual raw framing/parser and middleware tests mandatory.

- One synchronous nonqueued permit per admitted controller invocation. Allocate an object with unique identity, monotonic admittedAt, phase receiving/authenticating/invoking/settling/retired, response disposition open/ended/lost, receive completion/cleanup promise, actual chain promise, per-permit timers/listeners and stuck flag. Root holds only `active: Permit | null` and drain latch; all callbacks check `active === capturedPermit` and phase/disposition, no shared busy/stuck mutation by retired handles. Install body/error/close and response/socket listeners synchronously before receive or any await, then check already destroyed/aborted and `res.writableFinished` to cover earlier events. Normal `end` plus `req.complete` and valid framing completes receive; `req.close` with complete message is not disconnect, even while auth pending; truncated close/aborted/error before complete fails receive. `res.close` with !writableFinished or socket error/close before response finish means loss, including after complete request; `res.finish` / close with writableFinished is normal response termination, not a proof of dependency settlement. Do not equate complete message or finish with work completion. On receive loss/timeout stop reading and use bounded cleanup (above); receive settles only after stream listeners/cleanup end, not just error response. On actual loss suppress response and new phases; response deadline bounds server response initiation, not network delivery; on deadline retire further invocation and success-write eligibility; if response is still open, emit one safe 503; on drain latch no new permits or phases and pending admitted request may finish a refusal (503 if connected). Actual started work never cancelled by response end or `Promise.race`. Check monotonic elapsed and loss/drain/disposition immediately before starting receive, native lookup and use case, and before projection/write, independent of timer delivery. Deadline 4s from acquire, receive <=min(2s,remaining), stuck at 20s outstanding diagnostic once for captured active permit, retaining capacity; busy 429 before stuck, draining/stuck 503. Timer callbacks recheck elapsed (if early rearm for remaining), exact capture and state; clear timers and remove only this request's listeners on settlement, ignore queued stale callbacks. Response-write failure follows actual connection-loss cleanup. Finally release once via identity compare-and-clear only after actual initiated promises and required receive/response-close cleanup settle; resolve exact drain promise after release; never release on timeout/normal close. Async future feature invokes tracked owner port once, no detached work; pure fixture synchronous. On drain await captured active settlement before shared pool close, no new process kill policy.

- Existing root `main.ts` uses Nest shutdown hooks; `DatabaseLifecycle.onApplicationShutdown` owns pool close and `StoryUpdateHubLifecycle.beforeApplicationShutdown` closes SSE/LISTEN. For enabled composition use an explicit `ExpressAdapter` subclass with `beforeClose()` synchronously latching lane drain before calling `super.beforeClose()`; disabled composition keeps default adapter. Fallback lane `onModuleDestroy` latches idempotently; `beforeApplicationShutdown` awaits lane settlement without starting work. Existing DatabaseLifecycle awaits same drain promise as defensive invariant before calling existing idempotent database.close, not another pool owner. This relies on verified cross-phase order only. On drain, stop new admission immediately at latch and suppress any not-yet-invoked use case; already started native promise/receive remains accounted; allow safe completion/refusal. `startApiWithCustody` cleanup uses same close path for acquired app; no admitted request before listener if app construction fails. Never close DB from a fixture timer, never call process.exit or install extra signal hook. A stuck underlying auth promise can delay shutdown indefinitely until orchestrator terminates; classify unclean/unknown, do not claim full legacy drain or new hard deadline. Verify startup failure/explicit close/signal and actual DB borrower settlement in compiled/native proof.

Native auth/actor semantics are owned by [identity](identities-and-access.md#d08-native-application-actor); profile and frozen activation by [development environments](developer-environments.md#d08-owned-application-fixture-launch). Model and standalone Node experiments do not establish installed framework, compiled or native application behavior. Upstream Next buffering, preheader/connection handling, legacy and raw pool queues are outside the per-process fixture permit; no whole-edge quota, throughput or failure-isolation claim. The separate [D07/D09 selected edge](#narrative-application-edge-e1-d07d09) defines larger route-specific bounds, deadline and unknown-after-invocation semantics; aggregate abuse/fairness and actual native composition/capacity remain held. Public routes require separately selected review. A timeout after invocation is not rollback or global absence of an operation. [Proof programme](verification-programmes.md#d08-authenticated-application-integration-e1).
