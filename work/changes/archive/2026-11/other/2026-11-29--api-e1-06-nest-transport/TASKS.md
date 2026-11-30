# API-E1-06 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Closed configuration and wire projection | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `apps/api/src/foundation/config.ts`, `apps/api/src/foundation/developer-missions/wire.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/src/config.ts::parseConfig`; `packages/domain/storyteller-developer/src/http-mission.ts::MissionReply`; `docs/technical/platform/http-api-and-client-contracts.md#private-developer-api-foundation-e1`.
Algorithm: Accept only explicit OFFSCREEN_API_FOUNDATION_PROFILE=synthetic-e1, _NAMESPACE offscreen-dev-[1-9][0-9]*, _NAMESPACE_ID lowercase UUID, _ADDRESS exact fixed dev frontend, _QUEUE agent-worker-e1-v1, _POD_UID UUID, _POD_NAME bounded DNS name. Reject unknown prefix keys, any present credential regex from Worker plus DATABASE_URL, DB_/S3_/REDIS_/BETTER_AUTH_/AUTH_/OTEL_ and OFFSCREEN_AGENT_ values; no secret values/keys echoed. No port/address fallback. Return immutable config. Wire validator: exact lowercase UUIDv4 mission, canonical Run UUID, JSON plain object exactly input string <=4096 UTF16 nonblank well-formed, preserve bytes/value, GET no body/query. Project typed success/error statuses from canonical table and static exact shape; never raw error or input. Runtime and operator helper share this pure wire validator (no Nest import).
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Transport gate before Nest route admission | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `apps/api/src/foundation/http/transport.ts`, `apps/api/src/foundation/http/errors.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/developer-missions/wire.ts`; `work/designs/open/api-foundation/RUNTIME.md#r3--explicit-nestexpress-transport-and-process-ownership`; `apps/api/src/foundation/http/operation-gate.ts`.
Algorithm: Native Express middleware only fixed exact method/path patterns; reject encoded aliases, query/absolute target, unsupported method, extra segment, browser Origin/Cookie/Authorization even empty, body on GET including transfer-encoding; validate Content-Type application/json UTF-8 only and identity encoding before strict express.json limit 32768, inflate:false, raw verify fatal TextDecoder and reject malformed Unicode after parse. Parser exceptions sanitized 400/413/415; no-store on all mission success/error and Connection:close. No JSON grammar reimplementation; parsed single-field value authoritative. Unknown 404 static no raw Nest message. Register middleware before routes; do not apply to legacy. Attach native server maxConnections=24, maxRequestsPerSocket=1, explicit header cap 16384 (process flag/assert), absolute 5s reception timer per accepted socket until complete validated request; 18s total; track bounded socket set and cleanup on close. Node headersTimeout/requestTimeout supplementary. Incomplete/expired socket destroyed before gate, not native effect; over-connection drop is not HTTP 429.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Nest modules and fixed controllers | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `apps/api/src/foundation/app.module.ts`, `apps/api/src/foundation/developer-missions/module.ts`, `controller.ts`, `apps/api/src/foundation/health/controller.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/http/transport.ts`; `apps/api/src/foundation/developer-missions/wire.ts`; `apps/api/src/foundation/http/operation-gate.ts`; `packages/domain/storyteller-developer/src/http-mission.ts`.
Algorithm: Singleton explicit modules, DI tokens for owned gate/state/mission adapter (composition factory supplies values, no global registry). NestFactory uses bodyParser:false, abortOnError:false, logger:false, forceCloseConnections:false, return503OnClosing:false; prefix api once. Exactly three developer endpoints and three empty health GETs; no controllers from legacy. Gate after validated transport, tryAcquire maps 429/503, await adapter through tracked scope; release only via gate custody; no eager start or result wait. POST explicit @HttpCode or response status 202 only ack, reconcile 200, static errors no-store, health 200/503 empty. Use response close event for observation abort, no automatic cancellation. No public auth/CORS. 07 binds actual process.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
