# Initial direction and source investigation | D09

**Evidence boundary:** main `06fa5655c05ff1639fea0c4a521226f014e451c0`, observed again unchanged at end of source retrieval. Current AGENTS.md, CHATGPT.md, work authority, design/review rules, professional knowledge (durable operations, API/network contract cues), session continuity and programme routes consulted. Read-only GitHub source retrieval; no local checkout, dirty state, in-flight worktree or installed runtime observed. Source facts are not native proof. This is a working Design checkpoint, not a selected specification or executable ABI. Paths below are repository-relative at the inspected SHA.

## 1. Source map and consequences

| Source / symbol | Observation and design consequence |
| --- | --- |
| `docs/technical/platform/http-api-and-client-contracts.md`; `docs/technical/client/state-and-server-boundary.md`; `docs/technical/platform/execution-and-delivery.md` | Binding existing guarantees: frozen client identity, 202 acceptance not publication, GET truth, SSE hints, no automatic replay, current owner capture, atomic admission/outbox. D09 should realize these on the renewed edge, not introduce contrary semantics. |
| `apps/api/src/modules/stories/controllers/catalogue-and-launch.ts::putLaunch/getLaunch` | PUT/GET by caller key, URL/body equality and authenticated owner, explicit seam. Opening receipt must be recoverable before client knows campaign ID. Existing HTTP 200 launch semantics remain legacy-compatible. |
| `apps/api/src/modules/stories/controllers/story-commands.ts::admitResolution`; `story-reads.ts::resolutionReceipt/read` | PUT 202 resolution via StorySeam; receipt GET currently via local application; current snapshot GET via seam. Do not copy mixed local/distributed wiring into new composition. |
| `apps/api/src/modules/stories/story-http-context.ts::runStoryRequest/mapStoryErrorToHttp` | Authenticated owner derived from request; invalid/not_found/conflict/unavailable map to 400/404/409/503. Generic failure maps to 503. D09 distinguishes known refusal from unknown admission; status alone is not effect evidence. |
| `apps/api/src/modules/stories/game-authority-client.ts::createRemoteStorySeam` | Explicit remote adapter for selected legacy routes, not evidence that renewed D04 is integrated. Need actual D04 deployment/port decision before new wire binding. |
| `packages/story-engine/src/stories/index.ts::createStoryApplication`; `resolution.ts::createStoryResolution` | Existing façade and preparation injection. `resolution-core.ts` and `storyteller-resolution-authority.ts` located via source owner README but not fully inspected; investigate actual transaction/idempotency and tests before detailed freeze; do not reuse legacy business semantics by default. |
| `packages/story-engine/src/stories/resolution-receipt.ts::createResolutionReceiptReader/read`, `resolutionRequestDigest`, `publicReceiptState`, `publicReceiptRecovery` | Actual owner+story+operation SQL join to generation, strict receipt codec, canonical SHA256, maps pending/running/succeeded/failed/uncertain. Read-only. Legacy generation `settled` and retry hints are not a D04 publication or D03 authorization contract; do not transplant their mapping. |
| `apps/api/src/modules/stories/controllers/story-events.ts::storyUpdates`; `story-update-hub.ts::createStoryUpdateHub` | Existing guarded subscription checks current owner and story; periodic reauthorization, owner/story stream limits, dedicated LISTEN connection/recovery hints. Source constants 15s heartbeat, 8/story, 16/owner. No durable replay/full narrative; local limits not fleet quota. Existing hub not changed. Before future new SSE, inspect complete hub settlement, slow authorization, proxy and backpressure proof. |
| `apps/web/src/shared/api/resolution-intent-store.ts`; `story-launch-intent-store.ts` | Zod frozen envelope/pointer, 24h TTL, owner-capture checks, exact compare-remove, async hash recheck. Resolution body storage is legacy, not license to persist a new verbatim private prompt. For new opening prefer minimal nonsecret pointer; if original input unavailable after reload, GET/recover existing receipt, do not reconstruct or auto-submit. |
| `apps/api/src/foundation/app.module.ts::foundationAppModule`; `developer-missions/module.ts::DeveloperMissionsModule.register` | Explicit dynamic Nest composition; existing foundation only health + private synthetic mission module. Reuse approach not a global generic registry. |
| `apps/api/src/foundation/http/transport.ts::createTransportGate/attachServerBounds` | Exact private routes, Origin/Cookie/Authorization forbidden, 32KiB body, 16KiB headers, 24 connections, 5s receive, 18s total, one request/socket. D08 must select separate authenticated admission/routing policy. E1 caps not assumed appropriate for new player routes. |
| `apps/api/src/foundation/http/operation-gate.ts::OperationGate`; `developer-missions/controller.ts::DeveloperMissionsController.admit` | 2 submit/6 read permits, no queue, actual promise settlement owns release; read disconnect aborts observations; submit not auto-cancelled; maps synthetic start uncertainty. Useful invariant, but E1 readiness/probe dependency and numeric budget are profile-specific. Reuse/refactor only against actual D08 profile; no parallel limiter stack with contradictory capacity. |
| `work/designs/open/campaign-scene-authority/ARCHITECTURE.md`, `BOUNDARIES.md` | Proposed owner/client key, distinct global internal operation ID; durable operation+outbox transaction, exact replay before freshness, owned readOperation by client key, monotonic version, held/uncertain/published/rejected. Proposal, not agreement. D04 owns final semantics and DTO. |
| `work/designs/backlog/durable-story-execution/README.md`; `authenticated-api-web-integration/README.md`; `work/designs/open/inference-foundation/README.md` | D06/D08 stubs at baseline, parallel owner selection now given; D03 ratified fixed guarded provider path, no new API/provider authority. Do not infer counterpart acceptance or native qualification. |

API/Next E1 bounded source acceptance is not native qualification. API README records driver authorization, exact artifact/slot provenance, readiness and history gaps. D09 does not commission their repair. Legacy compatibility and E1 private route isolation stay in effect. Actual legacy source transaction, route alias inventory, tests, current D08/D06 architecture and package graph remain investigation inputs; no claim of exhaustive source census.

## 2. Alternatives and proposed selection

| Alternative | Judgment |
| --- | --- |
| Explicit feature controllers, shared small protocol helpers and existing host composition | Preferred. Route is capability; no untrusted generic dispatch; domain owns codec, digest and business facts. |
| Fully bespoke endpoints | Reasonable if only one consumer and helpers add nothing; prefer local helpers before extracting shared package. Risk duplicated uncertainty and owner enforcement. |
| Central operation ledger/service | Reject: duplicates D04 durable command truth and introduces split-brain transaction/recovery; no demonstrated need. |
| Direct Temporal start and polling run | Reject product path: E1 exception cannot provide SQL admission/outbox, durable domain publication or financial authority. |
| Hold HTTP until workflow completes | Reject for story missions: disconnect/restart ties user wait to durable effect and amplifies ambiguous retry. |
| GET-first bounded polling | Preferred first renewed delivery; simpler auth, request bounds, reconnect and restart. Set actual cadence/limits after D08 host and expected workload; no infinite immediate loop, one in-flight read per active owner/key, bounded backoff+jitter, stop on terminal/retired owner, suspend/back off on unavailable. |
| GET + SSE hints | Viable later or if measured latency/load warrants; existing legacy stream preserved. Hint only after commit, scoped/revocation-aware, bounded, GET on reconnect. No new route required for M1. |
| Full narrative/progress push, broker, event store | Different capability, not needed to recover an authoritative operation. |

Physical posture: narrow capability-specific feature module(s) in renewed Nest composition under `apps/api/src/foundation/` is a candidate, not final directory/package. Keep HTTP DTO boundary free of Nest/DB/Temporal imports if sharing with client. No new workspace without a demonstrated dependency boundary. D08 owns host policies; D07 may compose the first real command feature as the joint deliverable. No route registration change yet.

## 3. Provisional interface offers (not frozen signatures)

Use D04's proposed owner/client key, not workflow ID. Opening and continuation share the owner key namespace as proposed by D04; a changed command kind, resource, version or input under same key conflicts. Session incarnation is a fresh admission/read check, not durable idempotency namespace. Do not use a client-supplied actor or digest as authorization. Exact canonical bytes and digest are domain-owned; transport passes only strict validated input, and may echo an owner-produced digest if safe. No generic `execute(kind,payload)` public route.

```ts
// Logical offer only; nominal IDs, D08 actor proof and D04 DTO types come from owners.
interface OperationRequestContext {
  readonly actor: TrustedActor;  // D08 resolved server-only actor/capability/incarnation
  readonly deadline: MonotonicDeadline; // host-owned, remaining budget
}
interface OperationKey { readonly clientOperationId: ClientOperationId }
interface OperationReadPort<Receipt> {
  read(ctx: OperationRequestContext, key: OperationKey): Promise<ReadOutcome<Receipt>>;
}
interface CommandAdmissionPort<Input, Receipt> {
  admit(ctx: OperationRequestContext, key: OperationKey, input: Input): Promise<AdmissionOutcome<Receipt>>;
}
type AdmissionOutcome<R> =
  | { kind: 'recorded'; receipt: R } // known committed owner receipt, first or replay
  | { kind: 'refused'; reason: SafeRefusal } // authoritative known refusal
  | { kind: 'unknown' }; // no authoritative commitment observation
// Read is observational, never reconciliation by mutation.
type ReadOutcome<R> = {kind:'found'; receipt:R} | {kind:'not-visible'} | {kind:'unavailable'};
```

`TrustedActor`, deadline representation, canonical `Input`, `SafeRefusal`, receipt version and exact owner/status codes are unresolved owner interfaces. These named methods are type-level ports, not a registry or requirement to wrap an existing compatible owner API. Concrete first adapters are opening and decision only if D04/D07 selects them. A fixture must enforce actual owner scoping, same-key/input comparison, bounded state/replay and negative cases; explicitly test-only, never registered on normal app. No production shared fake persisted store.

**Wire offer:** capability-specific PUT with caller key in path, strict versioned body; GET owner-scoped receipt by caller key (opening before campaign ID exists). Illustrative logical suffixes `campaign-launches/:clientOperationId`, `campaigns/:campaignId/decisions/:clientOperationId`, `campaign-operations/:clientOperationId`; no actual prefix/path freeze until D08/D04/D07 agreement. Known pending recorded admission -> 202; known terminal replay or receipt GET -> 200 (including truthful rejected/uncertain *recorded* state on GET); precise mapping to be agreed. 202 never for unknown commit; 503 sanitized unknown/unavailable as distinct code; 404 concealed absent/foreign, not proof no concurrent admission; 409 changed input/stale domain distinct from D08 owner-changed; 401/403/428/429 per settled edge/authority semantics. Reject unexpected fields, no raw provider errors, prompts, private result/stage refs, credentials or arbitrary execution ids. Enforce bounded request/response and no-store. No GET body or automatic write on polling. Exact caps and code inventory pending real codec/host; no claim of readiness.

**Receipt offer:** echo clientOperationId, kind, public resource reference where allocated, owner-produced operation version, bounded safe state/reason and exact committed result reference only if domain proves publication. Optional safe digest to compare original intent, conditional on owner's privacy judgment (do not expose low-entropy secret hashes). Internal operation/mission/attempt/run identities remain in trusted custody; do not expose merely for polling. No aggregate API state persisted. D04's proposed admitted/running/held/uncertain/published/rejected states and monotonic version are evidence for design, not frozen D09 enum. D06 execution completion is never sufficient for `published`; D03 uncertain liability never automatically cleared by a GET. Distinguish transport unknown (no receipt observed) from known recorded operation in uncertain state. If execution status lags, expose bounded domain-owned truth rather than synthesize success from inconsistent multi-system reads. Current scene and historical operation result remain distinct.

**Order:** capture actor and key before any async work; auth and bounded parse before domain call; compare same owner/key/exact request in D04 authoritative transaction (replay before stale-base check). D04 owns lock, command/outbox atomicity, collision and authorization recheck. D09 never holds a transaction around remote network I/O. Return only recorded outcome or safe uncertainty. A timed-out submit cannot be declared rolled back; a permit remains until actual bounded dependency settlement, failure/drain policy by D08. GET current receipt before explicit recovery, including new same-viewer session, never auto-replay under changed owner tag. A wrong-owner read or command has no effect; no cached receipt bypass. Keep original input only in permitted memory; if unavailable no reissue. Client side acceptance rechecks initiating owner after awaits and before applying projection, compares authoritative operation/view version, never optimistic publication.

## 4. Seam convergence and proof ownership

| Owner | Offer / decision needed | Latest safe point |
| --- | --- | --- |
| D08 | Trusted actor from actual credentials, owner-tag/refusal semantics, exact version/route registration, admission budget, cancellation and capability wiring; keep private synthetic route isolated. | Before affected composition/route freeze; actual host before integration. |
| D04 | Confirm owner/client key namespace, exact command canonicalization, same-key replay, ownership at effect boundary, no-store receipt lookup and immutable published result, safe state/version/reason. | Before shared codec and production admission mapping freeze. |
| D06 | Confirm durable handoff and status provenance; terminal result custody vs actual publication, hold/recovery and no HTTP coupling. D09 does not start workflows. | Before integrated state mapping/adoption, earlier if contract affects component semantics. |
| D03 | Confirm grant/attempt/settlement remains authoritative, no automatic paid retry after uncertain dispatch; D09 conveys safe refusal/uncertainty without granting new spend. | Before any funded route activation and M2/M3 proof. |
| D07 | Confirm capability route placement, browser frozen key/pointer and read/poll UI, actual domain projection. Combine joint integration proof with D08/D09 where proportionate. | Before player wiring; preserve M1/M2/M3 outcome obligations. |

Independent candidate: small pure parser/mapping and bounded explicit controller fixture only where semantic inputs settled independently of counterpart; no real route, actual domain ABI or alternate DB; may be co-owned by D08 or deferred if abstraction has no independent utility. Semantic gaps above hold affected construction; ordinary compatible drift can reconcile later. No global barrier and no interruption of neighboring commissions. Recheck exact counterpart revisions and affected source before freeze and again before joint integration.

**Discriminating proof intent, not test packet:** fixture component tests exact key validation/changed-input and wrong-owner refusal, no GET mutation, no 202 on unknown, stale projection rejection, timeout/permit settlement, no unaccepted production registration. Joint provider-free M1 on actual authenticated Next/Nest -> authoritative D04 admission/outbox -> D06 Worker -> D04 publication: lost HTTP response after commit, simultaneous same-key replay, changed input, stale choice, wrong owner, restart/replica read, exactly one admitted durable effect, read receipt and exact committed scene, uncertain/failure status without new execution. Inspect correlated domain/mission/attempt/result/scene identities and compare original historical result after later publication. No legacy/synthetic operator substitute. D08 native/auth/route gates and D06 host prerequisites remain; D07 owns joint browser path acceptance with D09 transport obligation. Funded M2/M3 additionally prove D03 grant/cap/attempt settlement, no unapproved dispatch or automatic paid retry after uncertainty; no spend authority now. Native proof NOT RUN.

## 5. Design for change

- Second operation family (e.g. Library edit or guarded non-story agent): explicit feature route, its own durable authority and codecs; reuse safe error/observation conventions, not a cross-domain ledger or universal campaign status enum. Extraction after actual second caller if cheaper.
- Long-running/future background work: keep client key, domain receipt and transport disconnect independence; execution can change scheduling without public Run IDs. New cancellation is a domain-authorized command, not transport abort.
- Higher concurrency or live hints: polling load scales with active clients; measure latency/load before SSE. Add bounded hint source after commit, reauthorization and reconnect GET without altering receipt truth or schema. Do not require durable stream replay for invalidation.
- Credential rotation or terminal client: durable owner key distinct from session incarnation; D08 changes credential adapters, not operation IDs. Explicit new-session recovery; no old owner callback or automatic replay.
- Paid/multimodal work: D03 may evolve provider custody, pricing and attempts independently. Domain admission and status reflect safe owner facts; never make provider choice, tool or retry a generic public parameter.

Next: refresh current main/neighbor decisions and actual transaction/route/test graph; select the smallest coherent physical specimen; challenge alternatives against source and negative cases; formal defense/review/ratification as required, canonical promotion then full packet planning. No implementation readiness or commission.
