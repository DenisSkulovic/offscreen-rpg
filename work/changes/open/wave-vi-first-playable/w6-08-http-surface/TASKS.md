# W6-08 | Task queue

- **Base:** latest main with Wave V and W6-01/02/03 joined; T01 owner-tag source is present on the target. T02 and independent T03/T04 do not wait for W6-06/07. Record SHA and consumed producer outputs at dispatch.
- **State:** T01 and T02 done. The released part of T03 (browser-safe `./schemas`, member Stories list, publication reads) is done at unit scope; its SQL paging and content refusals are native and NOT RUN. `StoryView`, Home, launch and command shapes bind W6-06 outputs. The released part of T04 is done at unit scope; a real Redis drop and restart is NOT RUN, and the phase projection (`ReadPlayerPhase`) is unbound. `readHome`, `listStories`, `readStoryView`, their DTOs and `readPlayerPhase` are done at unit scope. Quote, launch and command request schemas are in `./schemas`, except the launch selection. **Selected task:** none; T05 waits for `startAdmitted`. **For T06:** `invalid-cursor` maps to 400 and `not-available` to 404.
- **Contract owners:** [FSX §4–§6](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#4-http-contract), [LWP §2–§7](../../../../designs/open/agent-streaming/E2-CANDIDATE.md#2-truth-and-the-three-streams) and [CHANGE](CHANGE.md).
- **Shared locks:** `apps/api/src/app.module.ts`, `config/env.schema.ts`, every package `package.json` exports, and the lockfile (custodian).
- **DAG (source):** T01 ∥ T02 ∥ T03 ∥ T04; T05 consumes T01/T02/T03 and actual command/start exports; T06 consumes T01/T02/T03/T04, with final module registration after the T05 composition root exists; T07 after T05/T06. T02–T04 independent source is released now, without waiting for W6-06/07. T03/T04 final projections and T05/T06 executable wiring wait for their actual outputs. Serialize `app.module.ts`, env, refusal table, exports and lockfile, not the independent tasks.
- **Controller shape (every route):** `@UseGuards(AuthGuard, OwnerTagGuard)` → `StandardSchemaValidationPipe(<owner ./schemas>)` → one package call → map the typed result.
  - An expected refusal throws a domain refusal that the global filter maps through the code table (T02).
  - No `try/catch` business logic, SQL or transaction in a controller.

## T01 | Session incarnation tag | PLANNER-READY

- **Depth:** PATCH (cryptographic comparison).
- **May write:**
  - `packages/platform/authn/src/{owner-tag.ts,session.ts,schemas.ts,config.ts,index.ts}` and `test/unit/owner-tag.test.*`;
  - `apps/api/src/modules/auth/{owner-tag.guard.ts,auth.module.ts}`;
  - `apps/api/test/owner-tag.test.mjs`.
- **Read:**
  - [FSX §6](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8);
  - [identities](../../../../../docs/technical/platform/identities-and-access.md#session-incarnation-tag-selected-not-implemented);
  - [HTTP canon](../../../../../docs/technical/platform/http-api-and-client-contracts.md#session-incarnation-selected-not-implemented);
  - `session.ts:21–45`, `config.ts:22–37`, `auth.guard.ts:20–40`, `identity.controller.ts`.
- **Algorithm:**
  - `deriveOwnerTagKey(secret)` = HKDF-SHA-256(`BETTER_AUTH_SECRET`, salt empty, info `offscreen.owner-tag.v1`, 32 bytes), computed once per auth instance in `createAuth` and held as `auth.ownerTagKey`, never in `AuthConfig`, so a logged or serialized config cannot leak it.
  - `deriveOwnerTag(key, userId, sessionId)` = `"v1.player." + hex(HMAC-SHA-256(key, "v1|player|" + userId + "|" + sessionId))`.
  - `resolveSession` keeps `session.session.id` long enough to derive the tag. `currentUserSchema` gains `ownerTag` (regex `^v1\.player\.[0-9a-f]{64}$`), and the native session id is still never returned.
  - `checkOwnerTag(headerValues, expected)` returns `missing | malformed | changed | ok`. It returns `malformed` for more than one header value or a comma-joined value. The comparison uses `timingSafeEqual` on equal-length buffers.
  - `OwnerTagGuard` reads `request.user.ownerTag`, which `AuthGuard` attaches, and the raw `X-Offscreen-Owner` header values. It maps the check result as follows:
    - `missing` → 428 `web_owner_required`;
    - `malformed` → 400 `web_owner_malformed`;
    - `changed` → 409 `web_owner_changed`.
  - For the SSE routes the guard reads `?owner=` instead. That query value is redacted in request logs (`request-logging.ts`).
- **Test:**
  - The tag is stable across `updateAge` renewal and differs on re-login.
  - All four guard outcomes.
  - A duplicate header is refused.
  - `/me` carries `ownerTag`.
  - The guard runs before the controller, proven with a spy controller that counts calls.
- **Stop:** Better Auth does not expose `session.id` on `getSession`.

## T02 | HTTP host infrastructure | DONE

- **Release:** now. Implement actual parser/config/filter/refusal infrastructure from FSX. Complete `satisfies Record<RefusalCode, number>` against actual producer exports before join; no placeholder union or weakened exhaustive table.
- **Depth:** PATCH.
- **May write:**
  - `apps/api/src/config/env.schema.ts`;
  - `apps/api/src/bootstrap/configure-http.ts`;
  - `apps/api/src/http/{problem-details.filter.ts,refusal-codes.ts,launch-body-parser.ts}`;
  - `apps/api/test/{problem-details,launch-body}.test.mjs`.
- **Read:**
  - [FSX §4.1–§4.2](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#41-status-and-errors);
  - [stack server, HTTP contracts and errors](../../../../../.agents/rules/stack-server.md#http-contracts-and-errors);
  - `configure-http.ts:30–47`, `app.ts:46`, `env.schema.ts:18–40`.
- **Algorithm:**
  - **Config:** `STORY_QUOTE_TTL` (seconds, at most 600), `STORY_QUOTE_KEYS` (the key ring as JSON `{current:{kid,key}, previous:[…]}`, no default), `REDIS_URL` for the subscriber, `STARTER_CONTENT_DIR`, and the Temporal client address, namespace and task queue. Report names only on failure.
  - **Body parser:** a cookie precheck answers 401 when no session cookie is present on the two launch routes. Then `express.json({limit:'256kb', strict:true, inflate:false, type:'application/json'})` mounts on exactly `POST /api/stories/launch-quotes` and `PUT /api/stories/launches/:launchId`, before the global 64 KiB parser. A wrong media type answers 415 and an oversize body 413.
  - **Filter:** one global Problem Details filter.
    - It maps a package refusal `{code}` through one closed `refusal-codes.ts` table typed `satisfies Record<RefusalCode, number>` over the refusal-code union the packages export, so an unmapped code is a type error, not a 500. This Change fills the [FSX §4.1](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#41-status-and-errors) codes; W6-10 and W6-10b add their own codes to the union and the table.
    - `commitUnknown` maps to 503 `outcome_unknown`.
    - Content read outcomes: `erased` and `corrupt` map to a sanitized 503 `content_unavailable`; `busy` maps to 503 `content_busy` with `Retry-After: 1`.
    - An unmapped error maps to a sanitized 500.
    - The body is `application/problem+json` with `type`, `title`, `status` and `code`. It never carries SDK, SQL, input or private text.
  - **Concealment:** `AuthorityDenied` and a missing resource produce an identical 404 `not_available` body.
- **Test:**
  - The maximal valid body (24,000 × `\u0000` plus every settings field at its bound) parses.
  - A gzip body is refused.
  - Another route still refuses a 65 KiB body.
  - A request without a cookie gets 401 before the body is parsed.
  - Every table code maps to its status.
- **Stop:** Express 5 re-parses an already parsed body.
- **Left for later tasks:** story settings are `readStoryConfig`, which T05 calls from `server.ts` (add it to T05's paths); the same change needs the development environment generator and `turbo.json` to supply `STORY_QUOTE_KEYS`, `REDIS_URL`, `STARTER_CONTENT_DIR` and the Temporal values. Refusal-table exhaustiveness over package refusal unions is checked at integration, when such unions exist. `AuthorityDenied` is matched by name until the API depends on `@offscreen/stories`. `STORY_QUOTE_KEYS` carries unpadded base64url keys of at least 32 bytes.

## T03 | Player read projections | PLANNER-READY

- **Release:** now for the owning browser-safe DTOs, `listMemberStories` and publication/Journal reads. Final pending-launch and StoryView action projections consume actual W6-06 status/eligibility; phase projection consumes actual W6-07 state. Publish stable committed DTO source for W6-09 consumption without claiming the HTTP route is joined.
- **Depth:** high: the coherent snapshot and the concealment rules.
- **May write:**
  - `packages/domain/stories/src/stories/list.ts` with its export and unit test;
  - `packages/domain/story-play/src/reads/{home,story-list,story-view,publications}.ts`;
  - `src/schemas/**` with the `./schemas` export;
  - `test/{unit,integration}/reads*`.
- **Read:**
  - FSX §2 and §4 "Read DTOs";
  - [entry and onboarding](../../../../../docs/product/experience/entry-and-onboarding.md) L20 (the Home rule);
  - W6-06 status reads;
  - WVW-08 `readPublication`.
- **Algorithm:**
  - **`listMemberStories(db, actor, {cursor, limit ≤ 50})`:** a keyset over `(created_at, story_id)` of member rows with `can_read`. The cursor is opaque and bound to the actor. Title fallback "Untitled story".
  - **`readHome`:** one read transaction.
    - Count the authorized stories up to 2, then project `continue` (exactly one complete story, including one still preparing), `my-stories`, or `begin` (verified empty).
    - Add the server-projected pending, failed and held launches from the Story Play admissions of this actor.
    - No recency ordering.
    - A partial read throws, never returning an empty result.
  - **`readStoryView`:** one REPEATABLE READ transaction. It runs `requireCurrentParticipant(read)` first. It returns:
    - the head publication's paragraphs and offered intentions;
    - the active operation;
    - the actions derived from current eligibility (W6-06 retry clearance and opening-block state);
    - the safe progress phase;
    - `version` = SHA-256 of the canonical projection, documented in the schema as an **opaque equality token**: it is never ordered or compared for recency. The same publication with changed actions is a new version. Ordering is the client's request sequence (W6-09 T05).
    - A paragraph or publication body that reads `erased` or `corrupt` throws the content outcome (mapped to 503 `content_unavailable`); `busy` throws `content_busy` (503, `Retry-After`).
  - **`listPublications`:** newest-first keyset by sequence; the foundation is excluded.
  - **Schemas:** strict Zod request and response schemas for every FSX route, exported browser-safe from `./schemas` with no server import. The DTOs carry exactly the FSX fields.
- **Test:**
  - Home: zero, one (preparing), one (complete) and two stories, plus a forced partial failure.
  - A foreign story gives the same refusal as a missing one.
  - The foundation never appears in the list.
  - A schema test rejects every field outside the FSX DTOs.
- **Stop (affected projection only):** a W6-06 status read does not expose the retry or opening-block eligibility. Continue DTO/list/publication portions; do not fabricate eligibility.
- **Test (additional):** an erased head paragraph gives 503 `content_unavailable`, a `busy` body gives 503 with `Retry-After`.

- **Done (views):** DTOs in `./schemas`; `activeOperation` is null for work with no command receipt (initialization, auto-advanced opening) and for another member's operation; `safeProgress` has no source and is omitted; `researching` is never emitted. Home lists at most 50 launches by launch id with `moreLaunches`.
- **For T07 (native):** `readStoryView` takes the member row `FOR SHARE` inside REPEATABLE READ, so a concurrent capability change can raise 40001, which nothing retries; `readCurrentParticipant` is the lock-free check written for such snapshots. Prove it or change it. All new read SQL is NOT RUN.
- **From the W6-06 review (Medium):** a duplicate command can be refused `transaction_failed` while the original commits; HTTP answers "check status", never a definitive non-admission. Status reads of failed attempts take the global finance lock; rate-limit those routes.

- **Planner decision, launch selection in the browser:** the selection schemas depend on pure definitions inside `@offscreen/stories` and `@offscreen/storyteller`, and `./schemas` may import only zod. Until a browser-safe home for them exists, `echoedSelectionSchema` checks only `kind` and the server validates the whole selection; there is no browser schema for the launch-quote request.
- **Required by the web (W6-09 T05):** map the head-check reasons to the FSX codes, in particular a stale choice to `decision_superseded`, and give `quote_invalid` and the other composer codes a table entry. The web treats any code outside its closed pre-admission list as ambiguous.
- **For T05:** the Problem Details filter must also send `certainAfter` on `launch_unknown`; strip `status: 'quoted'` from quote responses; command purposes are `decision | opening-start | retry` with no `consent` field, which FSX §4 words differently.

## T04 | Player progress stream | PLANNER-READY

- **Release:** now for subscriber, hints, stream mechanics and isolated fixtures. Bind authoritative phase reads only when actual admitted/attempt/publication state contracts are available.
- **Depth:** high: ordering, reconnect and bounded buffers.
- **May write:**
  - `packages/foundation/cache/src/subscriber.ts` with its export and test;
  - `packages/domain/story-play/src/progress/{hints,player-phase,player-stream}.ts`;
  - `test/{unit,integration}/progress*`.
- **Read:**
  - [LWP §2–§7](../../../../designs/open/agent-streaming/E2-CANDIDATE.md#2-truth-and-the-three-streams);
  - `cache/src/client.ts:30–40` (100 ms command timeout, 30 s socket timeout).
- **Algorithm:**
  - **`createSubscriber(client)`:** `client.duplicate()` with no command timeout and no socket timeout, under a separately configured ACL user, one per process.
  - **`createHintPublisher(redis)`:** `publish('story:{id}:hint', '1')`, carrying no content. A publish failure is swallowed and counted, so a broker failure never affects a paid step.
  - **`openPlayerStream(deps, actor, storyId, owner)`** returns an async iterable of events:
    1. Subscribe.
    2. Read an authorized snapshot (`requireCurrentParticipant(read)` plus the safe phase from public owner state).
    3. Emit `ready {protocol:1, owner, tier:'player', storyId}` and the phase.
    4. Drain the coalesced dirty bit.
    5. Every 15 s, send a heartbeat and re-read the phase and authority. On a change, emit the phase. On a refusal, end the stream with no payload.
  - **Limits:**
    - 2 streams per user per story and 20 per process (in-memory counters; over the limit the request is refused with 429 before headers);
    - a queue of 64 events, after which the stream ends;
    - no SSE `id` on player events.
  - **Subscriber reconnect:** every local stream re-reads its phase.
- **Test:**
  - The subscription startup race: a hint published between subscribe and snapshot is not lost.
  - A Redis drop and restart.
  - The caps.
  - A slow consumer is ended.
  - A revocation ends the stream within one heartbeat.
  - The payload never contains anything except the phase enum.
- **Stop:** the cache package's client cannot `duplicate()` with overridden options.

- **Done:** `createSubscriber` (build its base client from the subscriber ACL user URL); `./progress` exports the hint publisher and `openPlayerStream`; the browser-safe event and phase schemas are in `./schemas`. Phase values `preparing`, `writing`, `researching`, `awaiting_publication`, `held`, `failed`, `completed` name the LWP §2 list. A hint always emits the phase, as the refetch prompt; a heartbeat emits it only when the unsent revision changes.

## T05 | Command and quote controllers | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01, T02, canonical T03 schemas and actual W6-06 quote/command/status and W6-07 `startAdmitted` exports for executable command wiring.
- **May write:**
  - `apps/api/src/modules/story-play/{story-play.module.ts,commands.controller.ts,quotes.controller.ts}`;
  - `apps/api/src/app.module.ts`;
  - `apps/api/test/story-play-commands.test.mjs`.
- **Read:**
  - FSX §4 route table rows for `launch-quotes`, `launches`, `quotes`, `decisions`, `opening-start` and `retries`;
  - W6-06 CHANGE outcome;
  - W6-07 `startAdmitted`.
- **Algorithm:**
  - Providers come from factories over the existing database token, the quote key ring, the Temporal client (`Connection.connect` at module init, closed in `beforeApplicationShutdown`) and the hint publisher (passed to the composers as `hints`).
  - Each route is one composer call, then exactly one `startAdmitted(receipt, {startAttempt, log})` call. The controller contains no lifecycle rule of its own; `startAdmitted` swallows and logs a failed start, and it never changes the 202 response.
  - Responses:
    - a launch → `202 {launchId, storyId, statusUrl}`;
    - a command → `202 {operationId, admissionId, attemptId}`;
    - a quote → 200.
  - The `:launchId` and `:operationId` path parameters are canonical lowercase UUIDs.
- **Test:**
  - Each route parses, delegates and maps, tested with fake composers.
  - `startAdmitted` is called exactly once per command response (spy).
  - `commitUnknown` → 503.
- **Stop:** the W6-06 composers require the HTTP layer to verify the quote.

## T06 | Read and stream controllers | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01/T02 and actual T03/T04 read/stream interfaces for controller source. T05 composition root for final shared registration only.
- **May write:**
  - `apps/api/src/modules/stories/{stories.module.ts,stories.controller.ts,catalogue.controller.ts}`;
  - `apps/api/src/modules/story-play/{reads.controller.ts,events.controller.ts}`;
  - `apps/api/src/app.module.ts`;
  - `apps/api/test/story-reads.test.mjs`.
- **Read:**
  - FSX §4 read rows;
  - [LWP §3, §7](../../../../designs/open/agent-streaming/E2-CANDIDATE.md#3-transport);
  - W6-02 selectable profiles;
  - W6-03 `readStarterRelease`.
- **Algorithm:**
  - Routes:
    - `GET /stories/home`, `GET /stories`;
    - `GET /storyteller/profiles?selectable=true`;
    - `GET /creative-settings/options`;
    - `GET /starter/templates`, `GET /starter/experiences` (the release is read once at module init from `STARTER_CONTENT_DIR`);
    - `GET /stories/launches/:launchId` (`X-Offscreen-Quote` passed through to the status read);
    - `GET /stories/:id`;
    - `GET /stories/:id/operations/:operationId`;
    - `GET /stories/:id/publications` and `/publications/:sequence`.
  - Every read response carries `Cache-Control: no-store`.
  - `GET /stories/:id/events` uses `@Sse()` over `openPlayerStream`:
    - authorization runs before headers;
    - after headers the stream closes with no diagnostic payload;
    - a 15 s heartbeat comment.
- **Test:**
  - Each route maps its read.
  - The SSE handshake event comes first.
  - A wrong owner tag closes before headers.
  - `?owner=` never appears in a log line.
- **Stop:** none.

- **T05/T06 source built (unit scope):** story, quote, command, read, catalogue and event-stream routes; commands call `startAdmitted` over a Temporal client with the Worker's data converter. The story settings (`STORY_QUOTE_KEYS`, `STORY_QUOTE_TTL`, `REDIS_URL`, `STARTER_CONTENT_DIR`, `TEMPORAL_*`, `PAYLOAD_CODEC_KEYS`, `WRITER_ROUTE`, `OBJECT_STORAGE_*`) are optional as a whole: with none set the API boots and quote, command, event-stream, launch-status and starter routes answer 503 `unavailable`; a partial set fails startup. The development env generator, chart and release env shim do not supply them. Success-path stream tests, rate limits, a real Temporal start and all SQL are deferred.
- **Open (planner):** no funding provider exists, so the package refuses every funded admission; quotes are still issued. `PAYLOAD_CODEC_KEYS`, `WRITER_ROUTE` and `OBJECT_STORAGE_*` parsing is duplicated from the Worker host and needs one owner. Catalogue response shapes are this Change's and have no browser schemas.
- **For W6-09:** add `quote_invalid`, `invalid_selection`, `copy_first`, `premise_too_long` and `too_many_references` to the web's pre-admission codes.

## T07 | Native API suite | PLANNER-READY

- **Depth:** high.
- **Requires:** T05/T06 and the actual admission and execution source on main for native execution; fixture/test authorship may overlap against stable contracts.
- **May write:** `apps/api/test/integration/first-story-http.test.mjs`; `apps/api/package.json` script `test:integration`.
- **Algorithm:** boot the real Nest app over a disposable PostgreSQL 18 (`DB_TEST_ADMIN_URL`), a disposable Redis, a local Temporal dev server and the W6-05 scripted transport. Run the [PROOF G02](PROOF.md#g02-cases) cases.
- **Stop:** any case needs a live provider, a shared namespace or a shared Redis.
- **Native PASS (2026-12-07):** `apps/api/test/integration/first-story-http.test.mjs`, 8 of 8 on the real app, PostgreSQL 18.7, Redis, a Temporal dev server and a scripted transport with test-injected funding: owner tag, body bounds, launch replay and lost acknowledgement, reads and concealment, decision, retry, stream and revocation.
- **Fixed, for review (authorization):** the story view returned 500 when a member row changed during the read (`FOR SHARE` under REPEATABLE READ). It now reads membership without the lock, as this card allowed, so a revocation committing mid-request is not awaited by that one response. Other callers keep the lock.
- **NOT RUN:** opening-start and hold; prepared launch; erased, corrupt or busy content; multi-story paging; catalogue routes; reconciler after a failed start; Redis loss; the deployed database role and real sign-in. A command quote is still issued for a spent head; only the PUT refuses it.
- **Test-only synthetic funding (owner-approved 2026-12-07):** `STORY_SYNTHETIC_FUNDING=enabled` with `STORY_SYNTHETIC_FUNDING_ACCOUNTS` (explicit Usage account ids), only with `development-poc` and `MODELS_TRANSPORT=scripted`, in API and Worker; the provider answers only the funding question and reads or writes nothing. Accounts, lanes and policies are provisioned only through Usage admin commands. **NOT RUN:** dispatch and settlement end to end under it; a database lane that is not `synthetic_only` (pure rule tested); the API cannot see the Worker's transport, so a Worker without the provider refuses at dispatch by source reading only.
- **Concurrent revocation PASS (2026-12-07):** `packages/domain/story-play/test/integration/story-view-revocation.integration.ts`, 2 of 2 on PostgreSQL 18. A revocation commits while a view is held, the held view answers from its snapshot, and later requests are denied like a missing story (domain level). Admission, quote, publication, inspection, step authorization, retrieval effects, Journal reads and the player stream keep the locking check (source). The writer's `search_documents` is lock-free and records no effect, as WVW-07 "Read fence" specifies; the next step authorization denies a revoked member.
- **Independent review of synthetic funding (2026-12-07): no Critical or High;** a live worker cannot start with it and holds no other funding provider. **Before any live funding provider exists (owned by that activation):** nothing in the data separates synthetic from real accounts or lanes beyond the configured id list; settlement uses the scripted evidence source whatever the transport; scripted mode accepts a model API key and runs the configured script module.
