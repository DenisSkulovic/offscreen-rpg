# D08 E1 | Application host and convergence

**Standing:** designer's preferred direction, not frozen or ratified. Source inspected on main `0607e7ddf77cd8c861667281bf9253ad3222a07c`. [Scope](README.md). No runtime or deployment experiment executed. This workshop decides a candidate composition boundary, not the exact identity, network or operational contracts.

## Target: one long-term application API

Keep Nest as the modular application transport and composition host, not a workflow engine or second domain authority. Next presents pages and performs request-bound SSR. Application services own resource authorization and business effects. PostgreSQL-backed Better Auth remains the existing session authority. The isolated operator application is a different runtime profile, not a product endpoint family.

```mermaid
flowchart TD
  B[Browser] --> Edge[Same-origin routing]
  Edge --> W[Next web]
  Edge --> L[Legacy compatible API routes]
  Edge --> N[Renewed application routes]
  W --> L
  W --> N
  L --> A[One session authority and store]
  N --> A
  N --> U[Bounded authorized application use cases]
  O[Private E1 operator process] --> T[Temporal synthetic mission]
  U -. D09/D06 later .-> T2[Durable application execution]
```

This is a logical transitional map, not authority to create a Service, share credentials or deploy. Eventual route-family migration reduces legacy composition; the terminal target is one application backend, not one process per feature. The operator path is never forwarded from the browser.

## Source evidence and implications

| Owner / actual anchor | Observation | Consequence |
| --- | --- | --- |
| [Legacy entry](../../../../apps/api/src/main.ts) `main`; [composition](../../../../apps/api/src/app.ts) `createApp` | Builds DB/auth, cache, documents/default rules, story application/seam and update hub; mounts guarded aliases, native auth before JSON parsing, origin checks and no-store. | Preserve tested compatibility but do not require new feature modules to import all these capabilities. |
| [Controller registry](../../../../apps/api/src/bootstrap/api-controllers.ts) `buildApiControllers`; [providers](../../../../apps/api/src/bootstrap/api-providers.ts) `buildApiProviders` | Registers identity, admin, drafts, stories, terminal and optional lab controllers together; eagerly composes several legacy services. | A new root should select explicit feature modules, not invoke the entire legacy registry. |
| [Legacy startup custody](../../../../apps/api/src/bootstrap/startup-custody.ts) `startApiWithCustody` | Closes acquired app/cache/database on failed startup, preserving original failure. | Retain resource ownership and cleanup semantics; do not assume it solves a different serving/drain lifecycle. |
| [E1 config](../../../../apps/api/src/foundation/config.ts) `parseFoundationConfig`; [E1 composition](../../../../apps/api/src/foundation/app.module.ts) `foundationAppModule` | Closed synthetic profile rejects DB/auth/provider credentials; imports health and developer missions only. | Do not widen this profile to admit player traffic or repurpose its direct-start exception. |
| [E1 lifecycle](../../../../apps/api/src/foundation/lifecycle.ts) `runFoundation`; [transport](../../../../apps/api/src/foundation/http/transport.ts) `createTransportGate`, `attachServerBounds` | Explicit signal latch, acquisition tracking, drain/settlement, Temporal namespace checks, closed route set; rejects Origin/Cookie/Authorization, one request/socket and 18s total socket lifetime. | Preserve reusable ideas and justified leaf primitives, not synthetic constants or unconditional Temporal dependency. Browser keep-alive and later streaming need their own contract. |
| [Auth](../../../../apps/api/src/modules/auth/auth.ts) `authOptions`, `createAuth`; [identity](../../../../apps/api/src/modules/auth/identity.ts) `resolvePlayerProof`, `requireGuardedPlayer` | Native Better Auth with one PostgreSQL session store; guarded proof disables refresh/cache, derives session-incarnation tag and compares before effects. | Reuse the authority and protocol invariants. No frontend-trusted user header or second session registry. |
| [Admin actor](../../../../apps/api/src/modules/admin/admin-actor-service.ts) `requireStaffSession`, `resolveStaffV1` | Separate staff session and capability, guarded tag compare before touch. | A signed-in player and a staff session are not generic developer permission. Preserve existing staff path. |
| [Web binding](../../../../apps/web/src/server/web-profile.ts) `resolveRuntimeBinding`; [Next config](../../../../apps/web/next.config.ts); [SSR reader](../../../../apps/web/src/server/nest-reader.ts) `nestFetch`, `bootstrapNestIdentity` | Local/dev use admitted legacy service origin/rewrites; release has no external rewrites. SSR calls allowlisted guarded paths with cookie/tag, no-store and manual redirect. | A second application destination is a real routing/profile decision, not a request-driven URL or wildcard proxy. |

## Alternatives

| Alternative | Benefit | Cost / reason |
| --- | --- | --- |
| A: add a feature module to legacy root and refactor it gradually | One listener, one auth instance, no new deployment/binding initially | Lowest operational cost but new features inherit existing eager dependencies unless the composition is first separated. A valid fallback if isolation is achievable without dragging the old graph into the selected evolution. |
| B: widen `synthetic-e1` in place | Apparent reuse of foundation | Contradicts its accepted credential, loopback, route and socket constraints; risks exposing synthetic operator semantics. Reject. |
| C: explicit renewed application root in existing `apps/api` workspace | Independently bounded loaded runtime, honest dependencies, straightforward feature migration | Transitional deployment/route/credential compatibility cost; avoid a permanent second application backend and repeated session authority. Preferred pending physical evidence. |

C is an evolutionary source boundary, not a claim that the existing workspace/image closure is pruned. Do not copy entire E1 lifecycle/config or legacy auth stack. Candidate placement `apps/api/src/application/` (name provisional); common reusable modules may remain in their current owner paths or be extracted when an actual second consumer proves the seam. No new workspace, generic plugin registry or generic dependency manager selected.

## First composition and migration proposal

- New explicit product application root selects only health, identity admission and the bounded fixture capability. Open no Temporal, Redis, S3, Story Engine, worker or provider connection merely to serve a session-bound read/computation. Need-dependent resources can join in later evolutions. Legacy remains unchanged until individual route-family cutover.
- Prefer independent composition plus disjoint route family in an explicitly owned local topology. Compare a separate transitional listener/Service with an evolved common process shell before selecting deployment. A separate service is not free: it may duplicate DB pools and credentials, require another admitted route and consume slot RAM. Do not presume it is supported by current environment automation.
- Preserve a single authoritative Better Auth session store, cookie namespace and lifecycle. Legacy `/api/auth` and guarded session/staff transitions remain the sole existing public lifecycle routes until an explicit cutover. Renewed read-side validation must use the same current authority or a separately justified narrowly delegated credential; validate actual Better Auth initialization dependencies, DB pool/role, schema, secret/cookie/origin and replica behavior first. Existing `createAuth` requires GitHub config even for a potential read-only consumer; do not claim a read-only factory or duplicate secret grant already exists.
- D08 fixture should demonstrate ordinary owner-scoped admission and separately admitted developer capability with real native session checks. Deterministic bounded computation/read suffices. No new durable state, generic mission launch, workflow start, provider calls, account writes or fixture bypass in a production graph. An absent or unauthorized developer binding refuses; exact grant source remains for the identity workshop.
- Stage and prove disjoint route ownership before enabling the new path. No default fallback to legacy on renewed-route failure; a disabled or unavailable selected capability fails truthfully. Rollback disables the new path or restores its prior owned route state without altering auth lifecycle or legacy routes. A future route retirement must verify consumer migration and exact compatibility; no retirement is authorized here.

## Design for change

| Credible change | Stable boundary | Desired local change |
| --- | --- | --- |
| Library or campaign feature arrives | Request actor, use-case ownership, versioned projection | Add one explicit module and its actual dependencies, not broad global providers. |
| D09 adds durable commands and progress | HTTP is not admission or execution authority | Add bounded operation transport and owning adapters, with per-route timing; no reuse of synthetic direct-start. |
| More replicas or session replacement | Single current session authority and non-authorizing incarnation | Validate same identity/cookie config, fresh lookup and no cross-owner caches across replicas. |
| Longer-lived streams | Authoritative GET, revocation and route-specific lifetimes | Select explicit streaming transport; do not impose synthetic socket deadline globally. |
| Additional clients or service identities | Distinct actor kind, credential audience and domain owner | Add a separate authenticated binding when justified, not a universal trusted header. |
| Retire POC | One route owner and one authority | Move exact families after compatibility proof, retire transitional host/config only after its consumers are gone. |

## Next decisions and evidence gates

1. Identity workshop: trace Better Auth DB/pool/schema, guarded bootstrap/tag/session transitions, native handler ownership, staff/developer grant semantics and safe actor ABI for D09. Compare same-host native validation, separate native validation and narrow delegation; choose only after credential and authority implications are settled. No claimed counterpart acceptance.
2. Network workshop: inspect actual `dev-slot-app-graph`, API profile/Service wiring, Next binding/rewrites, Gateway and NetworkPolicy owners; select one affordable supported topology with explicit route inventory, target selection, origin/CSRF/header trust and rollback. Reconcile runtime requirements and inherited C2/API E1 obligations at their affected adoption boundaries.
3. Specimen: demonstrate actual composition closure (unneeded dependency absence), legitimate and rejected actor/resource cases, no forbidden operator routes, request/response bounds and restart/unavailability. Existing focused tests include `foundation-closure`, `foundation-http`, `foundation-lifecycle`, `web-v1-composition`, `web-v1-player-admission`, `web-v1-staff-admission`, and `web-v1-protocol`; inspected filenames, not re-executed. Select exact discriminating tests and native prerequisites after embodiment. API E1 remains native NOT RUN; Next C2 incomplete; no inference spend or live permission.

**Stopping rule:** do not freeze host realization before identity and route topology evidence resolves the trade-off; no new canonical contracts, implementation packets or runtime activation at this workshop.
