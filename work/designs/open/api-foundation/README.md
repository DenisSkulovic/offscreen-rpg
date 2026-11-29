# API Foundation E1 | HTTP application composition

**Standing:** open investigation, not selected architecture, defense, commission or runtime proof. **Owner:** repository owner; design/planning: ChatGPT. **Posture:** clean-slate API application architecture, evolutionary reuse of ratified lower foundations. **Investigation baseline:** main `de6417da7a035f06bd18c9da35e368b1e84567a1` (remote observed 2026-11-29); concurrent `implementation/worker-runtime` observed at `6d6fafcdbb7c3fe80f9bd0da320546ddf230b437`, not a qualified or integrated dependency. **Next decision/review:** 2026-11-29 workshop: [architecture candidate](ARCHITECTURE.md) now proposes isolated operator-only Nest composition, exact HTTP/Temporal semantics and shared-client reuse. [Deployment and operator custody candidate](DEPLOYMENT.md) maps the inspected Worker role, registry, journal, image and lifecycle seams. [Runtime refinement](RUNTIME.md) records matching installed pins and selects bounded exact immediate observation and explicit HTTP/process custody. [Targeted pin/HTTP follow-up](PIN-PROBE.md#targeted-follow-up) passed locally. [Self-defense](DEFENSE.md): runtime contract defended; full E1 evidence-gated on joined Worker integration. Next: reconcile joined Worker, close affected integration findings, submit independent committee. No live mutation, deployment, provider calls or spending authorized.

## Intent and candidate evolution

NestJS is an independently deployable authenticated HTTP application, not a Next.js implementation detail or the owner of game state. It hosts transport adapters, request admission, identity composition, bounded command/query execution, streaming delivery, health and lifecycle. Domain packages own business operations, authorization and transactions. Temporal owns durable control flow; Workers own execution of admitted effects. Neither the HTTP response nor an SSE hint commits game truth. A package boundary does not require a network boundary.

Candidate E1: minimal real Nest composition and a private, explicitly admitted developer-only synthetic mission submit/observe route using the selected [Worker contract](../../../../docs/technical/platform/agent-worker.md). Prefer one isolated opt-in profile/entrypoint inside the existing API workspace, preserving existing POC callers and deployment graph until a separately reviewed cutover. This is not a decision to create another permanent service or to mount a new route on the legacy public host. Resolve how the profile is selected, exposed, authorized and stopped before defense. No public developer route, user-selectable model/namespace/queue, paid inference, arbitrary workflow runner, game mutation, transcript storage, full Auth redesign or browser playground selected. A later real provider and user-facing UI slice requires their own admission and spending decisions. Exact Worker E1 native qualification and compatible integration are dependencies, not assumed success.

Candidate HTTP behavior: submit with stable caller-owned UUID and bounded synthetic input, return a truthful admission receipt; read operation state and typed result separately, bound observation, never cancel a durable run because an HTTP client disconnects. Reconcile duplicate/unknown starts against exact namespace, Workflow ID, Run ID, type, queue and admitted canonical request. Respect retention limits; no indefinite exactly-once claim, no automatic replacement UUID. Select status mapping and ownership semantics after inspecting the actual Worker client source and pinned SDK. Use a client-only Temporal connection, not the native Worker host merely to submit; test acquisition and close without importing the Worker bundle or poller runtime. No API-owned second scheduler, generic operation DB or durable product admission mechanism added by default. For future domain mutations preserve the accepted SQL command/outbox transaction contract; do not generalize direct synthetic start into a bypass.

## Initial source inventory (observations, not runtime acceptance)

The baseline has 52 tracked files under `apps/api`, 39 TypeScript files under `src` totaling 141,902 bytes, and 16 direct runtime workspace dependencies. `package.json` pins Nest 12.0.3 (Express), Better Auth 1.7.5, pg 8.23.0, Drizzle 0.45.2, RxJS 7.8.2 and Zod 4.6.5. No direct Temporal dependency, WebSocket/GraphQL/gRPC server found in inspected API manifest and registration. `README.md` incorrectly says no package test command; manifest declares build + node test. Do not interpret listing or declared dependencies as proof of runtime behavior.

Explicit Nest route count from registered controller decorators: 69 (34 story, 18 admin, 8 drafts/openings/catalogue, 6 terminal auth, 3 identity/health). Excludes Better Auth wildcard and optional lab extension. Production global prefix `/api`. Source inventory:

| Group | Source / routes (relative to /api) |
| --- | --- |
| Health | bootstrap/api-controllers.ts: GET health/live, health/ready |
| Identity | modules/auth/identity.ts: GET me; app.ts mounts Better Auth at auth/{*path} before JSON parser |
| Story catalogue | stories/controllers/catalogue-and-launch.ts: GET stories, stories/launch/:operationId, stories/presets/catalogue, stories/presets; PUT stories/launch/:operationId, stories/presets/:presetId |
| Story commands | stories/controllers/story-commands.ts: PUT under stories/:id: settings/:operationId, delegation-policy/:operationId, delegated-offers/:operationId, actions/:operationId, activity-controls/:operationId, action-execution-controls/:operationId, accepted-plan-controls/:operationId, world-obligation-controls/:operationId, retries/:retryId, forks/:forkId, start, resolutions/:operationId, controls/:operationId |
| Story reads | stories/controllers/story-reads.ts: GET under stories/:id: settings, scenes/:sequence, history, events, visit, documents/projected-passages, documents/:documentId, documents, resolutions/:operationId/receipt, root |
| Story documents/intents | stories/controllers/story-documents.ts: PUT under stories/:id: custom-intents/:interpretOperationId, custom-intent-accepts/:operationId, visit/acks/:ackId, documents/:operationId |
| SSE | stories/controllers/story-events.ts: SSE GET stories/:id/updates |
| Drafts | drafts/controller.ts: GET drafts, drafts/:id; PUT drafts/:id; openings-controller.ts: GET drafts/:draftId/openings/latest and catalogue; PUT drafts/:draftId/openings/:id and :id/retries/:retryId; storytellers-controller.ts: GET storytellers |
| Admin cases | admin/controllers/admin-cases.ts: POST admin/cases, admin/cases/:caseId/assign, admin/cases/:caseId/status; GET admin/cases, admin/cases/:caseId, admin/cases/:caseId/campaigns/:campaignId/situation |
| Admin evidence | admin/controllers/admin-evidence.ts: GET admin/audit, admin/usage/status, admin/campaigns/:campaignId/operations, admin/operations/:operationId; POST admin/access/check |
| Admin players | admin/controllers/admin-players.ts: GET admin/players, admin/players/:playerId, admin/players/:playerId/campaigns |
| Admin session | admin/controllers/admin-session.ts: POST admin/session/enter, admin/session/exit; GET admin/me, admin/staff/:staffId/access |
| Terminal | terminal-auth/controller.ts: POST terminal-auth/pairings, pairings/:id/approve, pairings/:id/exchange; GET pairings/:id/consent, tokens/current; DELETE tokens/current (all relative to terminal-auth) |

Paths above under `apps/api/src/`; the [current API route guide](../../../../apps/api/README.md) remains a source navigation owner. Current canonical [HTTP contracts](../../../../docs/technical/platform/http-api-and-client-contracts.md), [identities](../../../../docs/technical/platform/identities-and-access.md), [trust boundaries](../../../../docs/technical/platform/security-and-trust-boundaries.md), [execution](../../../../docs/technical/platform/execution-and-delivery.md) are constraints, not wholesale API implementation mandates for the isolated E1.

## Findings and investigation targets

| Observation | Consequence / design hypothesis |
| --- | --- |
| `app.ts` builds one dynamic AppModule; `bootstrap/api-providers.ts` assembles domain and infra providers centrally. | Explicit composition and injectable test seams are useful; consider capability modules with narrowly exported providers rather than a growing global catalogue. Do not replace with a generic plugin registry. |
| `createStoryApplication` is always instantiated; only launch, start, fork, snapshot and resolution admission traverse StorySeam in distributed mode. Other commands use local story engine operations. | Mixed custody is a real seam to map before any legacy migration; do not copy local mutation fallback into the new app. Existing command/receipt/fence guarantees must survive any cutover. |
| `game-authority-client.ts` defaults to embedded except explicit-mode requirement for S3; internal HTTP with service token, actor ID, version and bounded fetch, successful responses typed unknown. | Investigate explicit per-profile capability admission, typed response contracts, bounded response bodies, sanitized failures and retry uncertainty. Not proof of an actual unauthorized mutation. |
| `main.ts` opens DB, cache, document store, resolves default rules, creates auth and starts hub before serving. | Avoid startup dependencies unrelated to the admitted capability. Retain reverse acquisition cleanup and exact custody. Test startup failure at every real resource boundary, shutdown while starting and bounded drain. |
| `api-providers.ts` adminEnvironmentForOrigin returns local on all paths. | Verify impact on admin access policies before any staff route is migrated; do not assume an observed exploit. |
| `app.ts` trusts socket address, overwrites x-offscreen-client-ip, checks exact Origin on non-auth mutations, JSON limit 64 KiB. | Preserve anti-spoofing and CSRF behavior; inspect gateway/Next hops and trusted-proxy boundary, native CLI client contract and Better Auth pin before changing IP/rate policy. |
| `auth.ts` uses Better Auth official handler, DB-backed session and rate limit; `identity.ts` sanitizes session failures; terminal token reads/store are API-local. | Keep library custody of OAuth/session protocol. Investigate a shared server-side identity/access owner for principal, credential type and capabilities, scoped terminal issuance/revocation and persistence. Never use authentication as domain authorization. |
| `story-update-hub.ts` uses one dedicated pg LISTEN session per API process, in-memory streams, 15s per-stream auth check, local limits 8/story and 16/owner, reconnect and recovery hints. | Fanout can work across replicas, but global quota, total connections, backpressure, slow auth overlap and bounded revocation need design and proof. NOTIFY is a hint, not replay; GET truth on subscribe/reconnect. Investigate heartbeat promise overlap, per-stream full story reads, all-stream scans and close settlement. |
| `packages/db/src/config.ts` defaults pool max 5, managed queue 20, acquisition 5s; database.ts also exposes raw Drizzle pool, used by Better Auth. | DB foundation manages transactions/admission, but direct Drizzle calls do not automatically enter managed gate. Inventory call paths and total connection budget; do not claim all reads bounded. Dedicated LISTEN connection is outside normal pool. |
| `apps/web/next.config.ts` rewrites /api to API_PROXY_ORIGIN; browser SSE uses same-origin EventSource. | Direct same-origin gateway /api routing may remove an unnecessary proxy hop; inspect actual deployment, OAuth/CSRF, SSR credentials and SSE streaming before any routing migration. |
| workloads chart values default one replica, per-role override documented. Health readiness currently DB probe only. | Configure/measure multi-replica, draining, dependency-specific readiness, reconnect, overload and rollout; manifest knobs are not capacity proof. |

No source/runtime edits made. Other app callers, full transitive dependency closure, terminal/admin policy impact, actual chart/gateway rendered manifests, pinned upstream source and full tests have not yet been audited. No defect severity assigned solely from file length. No native checks run.

## Target organization specimen (illustrative only)

```
apps/api/src/
  main.ts                 # signal/start/stop owner
  app.module.ts           # selected profile composition
  config/                 # validated immutable configuration
  http/                   # request context, limits, errors, transport policy
  modules/
    health/               # local lifecycle/readiness
    identity/             # HTTP integration when selected
    developer-missions/   # admitted synthetic submit/observe (E1 candidate)
    stories/              # later domain HTTP adapter, not rule engine
    library/              # later authorized HTTP adapter
    admin/                # later scoped staff adapter
  integrations/           # only actual external client adapters
```

Prefer a feature module only for a real bounded capability; use singleton shared resource providers, explicit imports/exports, pure mapping where appropriate, no request-scope pool or giant generic service. Future names are not empty folders to create. Leave unselected capabilities absent or explicitly unavailable; never return fake successful authentication or game mutations. Existing POC routes remain in their existing profile until preservation and migration are approved.

## Decisions and proof before defense

Current refinement: [architecture candidate](ARCHITECTURE.md) supersedes the initial open options below where it proposes a concrete direction. Both local pin probes returned; see [runtime](RUNTIME.md) and [self-defense](DEFENSE.md). Exact joined Worker/deployment reconciliation remains outstanding; nothing is ratified.

- Select trust/exposure boundary and profile/coexistence (private operator path vs browser-authenticated developer surface); confirm service identity and exact environment admission.
- Inspect current worker branch and pinned SDK client-only start/describe/history/result/close semantics; reuse accepted identity and uncertain-ack rules. Set request, deadline, response and refusal specimens. Evaluate native Nest modules, Express/SSE lifecycle and alternatives with version-matched sources; current public docs are preliminary research, not pinned proof.
- Map actual gateway/Next, dependency graph and image/deployment ownership; keep default/release graph unchanged unless explicitly selected. Quantify process memory and connections instead of setting arbitrary limits. No new DB/Redis/S3 dependency for the synthetic mission without demonstrated necessity.
- Specify focused injected HTTP tests and bounded native joint proof: admitted exact synthetic output; invalid/untrusted/wrong environment refusals before effects; duplicate and ambiguous start, exact Run reconciliation, worker unavailable/timeout, client disconnect, startup failure, clean drain, two or three admitted interchangeable API replicas and one bounded resource sample where meaningful. Preserve legacy behavior and existing routes in unaffected profile. Exact fixtures, commands, predicates and deadlines remain to be settled before defense.
- Record future hypotheses in durable owners (initial package-map entries accompanying this dossier); no Change or placeholder workspace per idea. Revisit when its first real consumer is selected. Formal self-defense then independent SHA-bound committee, owner ratification and canonical promotion precede Change planning.

## Preliminary upstream research

Retrieved 2026-11-29: [Nest lifecycle](https://docs.nestjs.com/fundamentals/lifecycle-events), [Nest SSE](https://docs.nestjs.com/techniques/server-sent-events), [PostgreSQL LISTEN](https://www.postgresql.org/docs/15/sql-listen.html), [Temporal Activity](https://docs.temporal.io/activities), [Temporal retry policy](https://docs.temporal.io/encyclopedia/retry-policies). These support native module/lifecycle, notification-hint and durable effect distinctions; they do not establish installed-pin behavior. Check actual SDK and framework versions against installed source and run discriminating specimens before relying on precise semantics.
