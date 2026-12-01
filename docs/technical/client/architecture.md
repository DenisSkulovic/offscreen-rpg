# React / Next.js engineering target | DECIDED architecture

**Selected Next.js Foundation E1 (owner-ratified 2026-11-29, independently defended at `20e2d731ad6f34e885cb6983af3d047a672db576`; source accepted at bounded scope 2026-11-30 at `ab4cff1c6093994d655ea2a7e82ad5fa9c7d5ad7`; native qualification NOT complete, [deferred obligations and the open C2 defect](../platform/verification-programmes.md#nextjs-foundation-e1-deferred-native-qualification)).** One existing native Next App Router/Node standalone presentation host, no custom application server, second web deployment, domain Server Actions, direct DB/cache/Temporal/worker/provider or Game Authority client. Retain the installed Next 16.3.5, React/DOM 19.3.0, TanStack Query/Core 5.107.1, Better Auth 1.7.5 and Zod 4.6.5 pins. Server Components by default; public static rendering where safe, private request-bound rendering/no-store, client leaves for interaction. The [deployment contract](../platform/deployment-and-compatibility.md) owns the local-compat/dev-slot/release-edge profiles and coherent release transition. The [identity contract](../platform/identities-and-access.md) owns incarnation identity; [HTTP](../platform/http-api-and-client-contracts.md) owns guarded v1 admission. Use that protocol for new protected browser and SSR calls, not unversioned fallback. Native OAuth remains unchanged.

This E1 refines the older F1–F15 target, not a replacement for it: one QueryClient **per active incarnation and purpose**, constructed inside the keyed owner; existing viewer/resource and staff principal/epoch key semantics remain. Every private page must independently admit its page owner before mounting or hydrating private children, including staff-enter under a player owner; [state and server boundary](state-and-server-boundary.md) owns retirement and recovery. Domain-conflict 409 recovery below does not apply to `web_owner_changed`. No new persistent private cache, generic BFF, broad UI/state/style refoundation, extra runtime dependencies or arbitrary API targets. Direct browser-safe game imports are limited to existing `Pace`/`paceSchema` and calendar `formatWorldDuration`/`projectWorldTime`; test/Storybook offers are fixture-only. Public interface/schema leaves may be used only when the actual client graph is browser-safe. Server adapters are server-only and preserve DTO, authorization, cache, transport and F1–F15 proof boundaries. No inferred whole-package ban or permission to run game execution in the browser.

E1 is not public-production certification: owner-controlled disposable browsers only, close/refresh pre-E1 documents before declaring new E1 active; old unversioned callers/rollback retain legacy guarantees only. Separate public exposure decision, multi-replica certification, E2–E5 and full F1–F15 acceptance remain outside this evolution. The narrow owner-run standalone specimen proved native build/runtime-binding feasibility, not the actual application, gateway, real identity or browser qualification.

**Authority: SELECTED architecture (2026-11-12).** This contract owns the **frontend engineering target** (F1–F15): stack, data ownership, Query operating contract, command and recovery discipline, update transport, forms, security posture and acceptance clauses. TanStack Query is mandatory.

**Two statuses are kept apart.** The sections below the [Implementation status](#implementation-status-w-program) table state the selected target. That table is a *dated realization record* (W-program, reconciled 2026-11-15). A landed W slice is a delivery fact and never the F1–F15 acceptance. Selected does not mean "code not implemented", and implemented does not mean "accepted".

**Reader route.** Start at [Who owns the client guarantee](#who-owns-the-client-guarantee), then the heading that owns the question. F1–F15 stay in [§7](#7-required-f1f15-acceptance-contract). Dated delivery facts stay in [Implementation status](#implementation-status-w-program).

**X1 silhouette.** E3 X1 may change the permanent visual silhouette only. It does not replace F1–F15, TanStack Query, SSR hydration, frozen intent, or privacy. The [Living Book client target](living-book-poc.md) may replace `StoryFrame` visual markup and in-book navigation while those contracts remain.

## Who owns the client guarantee

| Guarantee | Owner |
| --- | --- |
| F1–F15 target | This page, [§7](#7-required-f1f15-acceptance-contract). A landed W slice is a delivery record, not that acceptance. |
| Hydration, Query, and a stale SSE hint | [Commands and hints](state-and-server-boundary.md#commands-and-hints) |
| Frozen command and a retired choice | [Intention](interaction-contracts.md#intention) |
| Keyboard, motion, and client cost | [Interaction acceptance](accessibility-and-performance.md#interaction-acceptance) |
| Saved V1 appearance | [Selected presentation language](presentation-runtime.md#selected-presentation-language-v1) |
| Model-authored direction | [Three links](scene-direction-production.md#three-independently-verifiable-links). Link C stays unproven. This map grants no provider call. |
| System roles and scene tokens | [Tokens](semantic-design-foundation.md#tokens-primitive-scales-and-semantic-roles-not-a-hardcoded-genre-palette) |
| Book shell | [Living Book client target](living-book-poc.md). It does not replace the rows above. |

Two guarantees hold across every row: a stale SSE hint or a hydration race does not re-enable an old choice, and a creative scene style does not change a command or an error state.

**PX-D01 E1 (owner-ratified 2026-11-30):** selected architecture at `202af89fe0efb0678ec48c106405ab8e10bf4ae1`; constructed and owner-accepted 2026-12-01 at `fcf6fb31149c969dc8f67685fffcfcae0ca5c727` (source matrix, disposable SQL and built-browser proof PASS; native C2 and visual refinement remain). One `apps/web` host; authenticated collection/creation and story composition are feature-local consumers of existing guarded owner/Query/transport. Keep public demo, saved drafts/preview, staff and developer routes. Explicit story-keyed `PlayScene` inside existing page-owner/hydration gate; stable story-route controller, separate hidden/inert Now and Journal leaves, URL owns hash mode, no separate cache, new endpoint, global store or private-link prefetch. Actual authority and command lifetimes are in [state boundary](state-and-server-boundary.md#px-d01-e1-resource-read-authority) and [interaction contracts](interaction-contracts.md#px-d01-e1-command-and-launch-lifetimes). Exact selected physical anchors: [frozen PHYSICAL](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/work/designs/archive/player-experience-renewal/PHYSICAL.md). Native C2 remains with Next qualification; any required owner/SSR admission change or C2 regression holds affected cutover. FPC-D07/D08/D09 retain integration/authority/operation ownership.

## Scope and routing

**Scope:** React 19, Next.js 16 App Router, `apps/web`, the browser/SSR boundary, Nest-facing contracts and verification. **Purpose:** senior-engineering portfolio. **Excluded from this target's authority:** inventing new game rules, live model spending, unrelated infrastructure. **Behavioral authority:** this page for the frontend target; [identity and access](../platform/identities-and-access.md) for sessions and membership; [story lifecycle](../engine/lifecycle-and-compatibility.md), [execution](../platform/execution-and-delivery.md) and [player experience](../../product/experience/README.md) for what the client renders.

The selected [Living Book client target](living-book-poc.md) may replace `StoryFrame` visual markup and in-book navigation while retaining **all** Query, SSR, frozen-intent and privacy contracts below. That target accepts no code or final art direction.

**Read by exact question, not full file:** [SSR/provider](#2-tanstack-query-architecture-exact-operating-contract) (W02/W15) · [commands/reload](#3-command-error-and-recovery-contract) (W04/W09/W19) · [SSE/fallback](#4-end-to-end-update-transport-selected-not-future-conjecture) (W16/W17) · [RHF/components](#5-forms-components-and-accessibility) (W06/W08/W11) · [privacy/quality](#6-security-diagnostics-performance-and-proof) (W07/W12/W13/W14). The [15 compact acceptance clauses](#7-required-f1f15-acceptance-contract) are a quick normative index; **current source** lives in [web owner maps](../../../apps/web/README.md). A selected Change should link only its relevant heading.

## 0. Final stack decisions (these are instructions, not a library wishlist)

| Concern | Selected technology/architecture | Binding reason and constraint |
| --- | --- | --- |
| Framework | **Existing Next.js 16 App Router + React 19 + TypeScript 5 strict** | Keep Server Components and SSR, focused Client islands, RSC navigation/streaming, no migration to SPA |
| Remote/server state | **TanStack Query v5, required** | One identity-keyed browser server-state cache, hydration, invalidation, pagination, bounded refetch and observability |
| Server data loading | **Next server-only authenticated Nest readers + request-scoped QueryClient + dehydrate/HydrationBoundary** | Private HTML renders with preloaded cache; no independent Server Component copy of mutable story data |
| HTTP and validation | **Zod 4 contracts + typed endpoint-specific server and browser adapters** | Parse unknown at wire; exhaustively distinguish protocol/auth/conflict/transient errors; no untyped `send(anything)` |
| Forms | **React Hook Form v7 + `@hookform/resolvers/zod`**, with `useFieldArray` where appropriate | Creation draft, campaign settings, preset editing; dirty tracking, field errors, immutable save snapshots, controlled resets |
| Mutations | **TanStack `useMutation` for transport lifecycle + explicit typed intent state machine for business protocol** | Mutation success can mean 202/admission, not final publication; stable UUID/payload, no automatic paid replay |
| Local UI | **React state/reducers for ephemeral view state; URL for navigable identity** | Query is the only client cache for remote server state; no Redux/Zustand/XState or synchronized duplicate stores |
| Ongoing updates | **Authenticated SSE invalidation + Query refetch, with bounded polling/resync fallback** | Source-observed client EventSource and Query invalidation (W16/W17). Events are hints, not authority. Production hosting is a separate proof |
| Tests | **Vitest, React Testing Library, user-event, MSW; existing Playwright/Nest integration; axe-core/Playwright accessibility checks** | Pure -> component -> HTTP -> browser truth, deterministic races and no paid providers |
| Component workbench | **Storybook with Next-compatible builder + MSW-backed deterministic states** | Independent review of normal, blocked, pending, uncertain, conflict and recovery contracts, *not* a visual redesign |
| Static enforcement | **ESLint (React Hooks, Next, TanStack Query rules), TypeScript strict + enforceable import directions, Prettier and existing Turborepo/CI** | Errors and architecture boundaries checked mechanically, not a promise in an agent rule |
| Diagnostics | **Safe structured frontend request/command/error instrumentation + React Profiler and measured build/network traces** | Diagnose wrong view, stale read and failed operation without logging story content, cookies, tokens or prompts |

**Version policy:** keep existing pinned Next 16/React 19/Zod 4. Add the compatible *stable* major versions above, pin exact lockfile versions after installation and confirm compatibility on Node 24 with a successful build. Do not assert a particular future patch version without verification. Avoid experimental TanStack streaming package, React compiler auto-enablement and new client-state libraries. Native controls remain the default; accessible Radix-like primitives are permissible **only** for a genuinely complex control added under the later UI/UX target, not as a blanket rewrite.

**No discretionary technology decisions left to the implementer:** an implementation agent may choose local implementation details, but not substitute SWR/Redux, omit TanStack Query/RHF, invent Server Actions, replace SSE with WebSockets, broaden game authority or silently change retry/security semantics.

## 1. Desired data and rendering topology

```text
Browser navigation / Next route (viewer + entity URL identity)
       |
       v
Next Server Component or authenticated route group
  ├─ server-only requireViewer / Nest owner-aware read
  ├─ request-scoped QueryClient (NEVER process-global)
  ├─ parallel critical prefetch using Zod-validated server adapters
  └─ HydrationBoundary(dehydrate only intended private projection)
       |
       v
React-rendered HTML + interactive Client feature islands
  └─ authenticated QueryClientProvider (memory-only browser cache)
      ├─ useQuery / useSuspenseQuery for resource snapshots and read models
      ├─ useInfiniteQuery for lists and chronology
      ├─ useMutation with frozen intent envelope and explicit domain lifecycle
      ├─ React Hook Form local edit sessions
      ├─ local view control state, derived selectors, pure render components
      └─ SSE invalidation -> invalidate/refetch Query -> validated snapshot
       |
       v
same-origin typed browser HTTP (cookie session; CSRF enforced)
terminal client HTTP (player-story bearer only, no cookie; Origin still required on writes)
       |
       v
Nest API -> application/DB/Temporal authority
  ├─ user/object authorization and public projections
  ├─ idempotency/operation receipt and visible version
  ├─ 200 immediate / 202 admitted / 409 conflicted semantics
  └─ SSE update hints after committed state, without private narrative

Developer Chamber: separate **locally gated by conditional controller registration** API and UI,
no shared privileged browser state, reused only safe Query/transport policies.
```

The existing `app/` URL structure stays unchanged for users. Introduce a route group such as `app/(authenticated)/` for **server-side auth composition and a small client Query provider** while preserving every path (`/stories`, `/play/:id`, `/chamber`). Keep root `app/layout.tsx` a Server Component. The grouped layout may establish auth/provider context, but **every private page/API request still independently enforces access**; shared layouts can survive soft navigation. Public and scripted `/demo` routes do not pay for the authenticated Query provider.

### Data ownership invariants

1. **Nest owns truth.** TanStack Query caches *public/authorized projections*, never mechanics, billing, or invented in-progress results.
2. **Query owns remote data.** Do not store the same story in `useState`, context, Zustand or a parallel custom snapshot store. A single Query key/entry is the client projection owner; use pure structural-sharing/reconciliation and one update API.
3. **RHF owns unsaved edits.** Background Query refreshes must not reset dirty user values. The current server revision and form edit session are separate.
4. **User intent is distinct from request.** Query's mutation status is transport, not a durable operation ledger or substitute for an explicit intent state machine.
5. **Local UI remains local.** Tabs, expanded panels, offer path breadcrumbs and temporary menu state use `useState`/`useReducer` and reset only at their declared entity/offer boundary.
6. **URL owns selection.** Query keys include authenticated viewer and resource identity. A->B transition must never show A as B even while B is loading.

## 2. TanStack Query architecture: exact operating contract

### Provider and SSR hydration

- Server prefetch: instantiate a **new QueryClient per server request or independently scoped private route**, run authenticated Nest `prefetchQuery`/`fetchQuery` for singular resources and `prefetchInfiniteQuery` for first-page infinite lists, in parallel for independent critical reads, and hand only their Zod-validated authorized representations to `HydrationBoundary`. **Never export a module-global server QueryClient.**
- Server prefetch and browser `queryFn` have the **same key and result schema**, but different transports: the server uses request-bound private Nest calls; the browser uses same-origin `/api`. No cookies, server origins or Node-only code may cross into a Client import graph.
- Client provider instantiates one browser QueryClient per authenticated browser session (not each render). Use stable Query client construction compatible with Suspense. Prefetch/await the *primary* snapshot required for useful server HTML; noncritical panels may stream independently under a deliberate Suspense boundary.
- **No duplicated mutable display owners:** do not separately render a long-lived server JSX snapshot next to a client Query view that later diverges. Private Server Components are principally loaders and safe composition; interactive story/list components read the hydrated Query cache. The HTML must contain meaningful scene text before hydration, without a duplicate mount fetch.
- For an already mounted Query entry, blindly passing fresh server `initialData` is **forbidden** because it need not replace older cache data. Use hydration, explicit invalidation and domain-version-aware acceptance. Test soft navigation, RSC refresh and in-flight response ordering.

### Required query keys and cache policies

Every private key begins with `['viewer', viewerId, ...]` and includes stable resource/filter identity. Never put session cookies, tokens, unredacted text or a mutable object identity into a key.

| Query | Key suffix | Default stale policy | Invalidation |
| --- | --- | --- | --- |
| Current story | `['story',storyId,'snapshot']` | `staleTime: 5_000` ms; active pending status refresh separately | Accepted command, SSE hint, focus/resume, explicit refresh |
| Story history | `['story',storyId,'history',filters]` (infinite) | 30_000 ms | Publication/invalidation or user explicit refresh |
| Historical scene | `['story',storyId,'scene',sequence]` | 30_000 ms | Never the live snapshot key. Historic offers are not commands |
| Story list | `['stories','list',filters]` (infinite) | 15_000 ms | Start/fork and relevant publication |
| Draft list | `['drafts','list',filters]` (infinite) | 15_000 ms | Draft save/create |
| Draft detail | `['draft',draftId]` | 15_000 ms | Save/conflict reconciliation |
| Latest opening | `['draft',draftId,'opening']` | 5_000 ms while pending, otherwise 15_000 ms | Generation admission/settlement, Start conflict |
| Catalogues/presets | `['catalogue',kind]` or `['presets']` | 300_000 ms for immutable catalogue; 60_000 ms for private presets | Explicit save or catalogue change |
| Settings/history | `['story',storyId,'settings',kind]` | 30_000 ms | Settings mutation |
| Chamber/QA | `['chamber',...]`, `['qa',runId,...]` | 5_000 ms or explicit refresh by scenario | Own authorized command/run transitions |

**Default browser cache:** memory-only, `gcTime: 300_000` ms. `refetchOnWindowFocus: true` and `refetchOnReconnect: true` *for stale GETs*; no service worker/private cache persister, IndexedDB, `persistQueryClient` or `broadcastQueryClient` for private payloads. GET retry: at most **one** bounded retry with backoff on genuine network/502/503/504, never retry 400/401/403/404/409/429 or malformed contract. **Mutation retry: zero**, `networkMode: 'always'` for irreversible commands so they fail/enter uncertain handling instead of being silently queued for network reconnection. No automatic paused-mutation resume.

### Snapshot and update policy

- One validated story snapshot Query entry is canonical for all Play consumers. Use `queryClient.setQueryData` *only* through a resource-aware, monotonic reconciliation function with viewer/story key and server version. All mutation responses, explicit reads, SSE invalidation reads, SSR hydration conflicts and polling results obey this gate.
- For same story order by `viewVersion`, then validated `resolution.version` when applicable. **Equal logical-version dynamic projections** (e.g. countdown display) may be accepted only from the latest eligible request epoch; older completions cannot roll back a newer request result. If server protocol violates “material state increments visible version”, strengthen the **backend projection contract**, not a client guess.
- Query's `dataUpdatedAt` controls cache freshness **not** domain authority. It is forbidden to treat later arrival time as a newer story revision or to let Query's default replacement semantics defeat domain monotonicity.
- Query `select` derives read-only view information, not another store. No optimistic committed outcomes. Direct command response may seed a snapshot only after runtime validation and matching resource/operation eligibility; otherwise invalidate and fetch.
- Queries use AbortSignal from TanStack queryFn and an entity/viewer guard for callbacks that can outlive cancellation. Every query/command response must be parsed by Zod.

### Pagination

Use `useInfiniteQuery` for stories, drafts and chronology, with typed per-resource cursor and `getNextPageParam`, a finite `maxPages` when justified by UI memory size, stable ordering/dedupe and explicit query-key reset. Story list uses UUID continuation, drafts opaque cursor, history numeric `before`. Preserve current visible buttons and navigation, changing only engineering consistency. One in-flight `fetchNextPage` per resource; wrong-viewer/route responses cannot enter another key.

## 3. Command, error and recovery contract

The separately selected [D07/D09 narrative client](state-and-server-boundary.md#narrative-application-client-e1-d07d09) controls renewed campaign routes, local retry/watch custody, owner/resource identities, polling and projection reconciliation. The legacy command/TTL/SSE realization below remains for its own routes; do not apply it to renewed campaign operations.

**Command transport uses `useMutation` but domain state uses a typed, endpoint-specific intent machine** (discriminated union/reducer, not XState). Freeze each envelope at user interaction: `{viewerId, resourceId, kind, operationId, endpoint, requestVersion, body, createdAt}`. A repeated attempt must carry **the exact ID, endpoint and frozen JSON payload**. Never use an Effect to POST when a component mounts or browser reconnects. For commands where the server returns 202, the result is `accepted/pending`, never `published`. On 409 read authoritative state and preserve local editable input; on 401 reauthenticate without resending; 400/422 actionable; 429 rate-limited; 5xx/timeout ambiguous until GET/receipt reconciliation. Query `invalidateQueries` updates all affected read models *after* a confirmed transition, not as a substitute for resolving an unknown business effect. Shared HTTP meanings for those status codes, including for a client other than this React app, are the [cross-route HTTP contract](../platform/http-api-and-client-contracts.md).

### Reload and durable identity: fully decided

- **Resolution/admitted expensive commands:** add a small, owner-scoped read-only Nest **operation receipt endpoint** (see W19); it reports the persisted operation identity/status and only authorized public fields. This is a frontend-supporting API contract, **not** game mechanic redesign.
- Persist a **minimal nonsecret, versioned operation envelope with a fixed 24-hour TTL in sessionStorage**, keyed by authenticated viewer, story and operation ID, for commands needing same-key reload recovery (Play resolutions and Start). **Do not persist session secrets, private narrative, prompt bodies, arbitrary form prose or the Query cache.** If the original payload cannot safely be stored, store an operation reference and require receipt reconciliation; never invent a replacement intent.
- On reload first GET the authoritative story/operation receipt, never POST automatically. Only an explicit user recovery control can reissue the *identical* frozen envelope after authorization/contract validation. If receipt absent/ambiguous, show a blocked/unknown state, not a new charge.
- **Story launch (dated realization, source-observed, not proof of human UX):** the Stories-home launch form submits one Story Prompt as a `PUT` launch operation. `use-story-launch.ts` freezes the serialized request body and polls launch status at a 2-second cadence while the state is pending, preparing or composing. `story-launch-intent-store.ts` keeps a viewer-keyed, versioned operation pointer (operation ID and request hash, no prompt text) in `sessionStorage` with a 24-hour TTL. A missing server-side launch after reload yields a needs-input state ("Nothing was started") rather than an automatic resend. This follows the same rule as Start: reload reads first, and only an explicit user action may reissue the identical frozen envelope.
- **Start:** keep `?story=UUID` as recovery anchor. Freeze candidate ID, draft revision, locked flag, speed and optional start package when first submitted. On reload GET `/api/stories/:storyId` first; only if not settled and still authorized may the original frozen Start envelope be offered for explicit same-body retry.
- **Draft saves:** expected revision fence + captured submitted form values; GET latest draft on ambiguous response, preserve dirty edits. They are not equivalent to a charged Storyteller command.
- **Generation:** explicit new request vs repeat admitted attempt. Existing `202` generation and provider-uncertain policy respected; no automatic second model dispatch.
- Enforce backend same-operation/different-payload rejection, owner scoping and actual persisted one-effect receipts. Client disablement and TanStack mutation `scope` do not create cross-tab exactly-once guarantees.

## 4. End-to-end update transport (selected, not future conjecture)

**Selected contract:** authenticated SSE carries committed story/version **invalidation hints**, and HTTP GET reconciliation establishes truth.

- **Server side.** The backend sends no private narrative in events. After a committed append or update it emits a compact `{eventId,storyId,viewVersion,kind}`. PostgreSQL transactional `LISTEN/NOTIFY` is the minimal cross-process hint source. It is not a durable replay or an additional business queue. The stream uses same-origin cookie auth with server-side object authorization, a bounded heartbeat, proper proxy streaming and disconnect cleanup. Sessions remain [identity and access](../platform/identities-and-access.md).
- **Client side.** One `EventSource` per actively viewed story. On opening, on reconnect and on a newer hint, invalidate the matching Query key and fetch the authoritative snapshot. Dedupe event/version hints, ignore a wrong story or viewer, and close on session or resource change.
- **Fallback and cadence.** If the stream is unavailable, keep bounded, visibility-aware `2s` pending-status polling. When SSE is healthy, use a slower **30s** reconciliation safety poll while pending, plus immediate focus, reconnect and visibility refresh. Back off on repeated error. No query storm, and no paid mutation from events.
- **Proof required.** The final end-to-end suite must simulate a missed event and recover from GET.
- **Rejected transports.** No WebSockets, Redis Pub/Sub or RabbitMQ. SSE is a frontend transport with one narrowly necessary Nest/DB notification addition, not gameplay implementation.

**Dated realization (source-observed):** the browser half exists in `apps/web/src/features/play/use-story-live-updates.ts` and `src/shared/api/story-update-stream.ts`; do not describe that client path as future or absent. Hosting, missed-event drills and production fan-out remain unclaimed here. The hint channel is narrow (a committed-view invalidation only), not full push, and reaches no device; device delivery is the [notifications](../platform/notifications.md) target.

## 5. Forms, components and accessibility

### React Hook Form rules

- Use RHF for draft creation/edit, campaign settings and private preset forms. Use `zodResolver` with existing Zod schemas/explicit UI schemas, `mode: 'onTouched'`, field-linked errors and accessible focus on invalid submit. Use `useFieldArray` for tags/guidance; stable UI row keys, preserve the domain tag ID separately.
- `defaultValues` are per *editing entity*; a newer Query response must **not** blindly become reactive `values` that erases unsaved edits. On explicit user acceptance of a newer saved revision, use controlled `reset`. On successful save advance the saved baseline (e.g. RHF `resetDefaultValues` if installed version supports it) while retaining any edits made after submit; no silent draft overwrite.
- Keep `expectedRevision`, frozen submit body, local dirty/touched fields, pending/conflict and server revision separate. Type server error shape and represent all validation/conflict outcomes. Navigation warnings cover hard unload and known in-app navigation, never hack router internals.
- No autosave, local private draft persistence or new form visual design without a separate product decision.

### Module boundaries

- `app/(authenticated)/`: route/resource and server-only auth/data prefetch, loading/error/not-found, route-group provider.
- `src/features/<feature>/api`: typed browser endpoints/query and mutation options; `model`: state machines, pure selectors and IDs; `ui`: view components and forms. This is the **preferred folder pattern for migrated features**, not a forced layer for every trivial file.
- `src/shared/api`: small pure HTTP/error parsing and Query key helpers; `src/shared/ui`: only genuinely reusable semantic control primitives; `src/server`: server-only Nest reader and request context. Do not invent a new shared monorepo package for a single importer.
- Pure components receive props derived from Query/React local form state. One feature container coordinates resource/commands; children never write canonical Query story directly. A large cohesive file can remain large; an extracted module must have a distinct reason-to-change and narrow test.
- Import direction: feature UI -> feature model/API + shared; server modules never imported by client; domain/backend packages never into web client. No cross-feature import for constants. Prefer `import type` where possible; preserve strict optional and unchecked indexed flags.
- Keep existing visual markup/classes except necessary semantic/focus/error corrections; no broad Tailwind/shadcn/Radix adoption during this engineering campaign.

### React and user-state mechanics

- Follow React 19 rules of hooks and effects, stable list keys, no derived state in Effects, intentional keyed remounts by *entity* rather than settings revision, correct cleanup/Strict Mode. No heavy `useMemo`/`useCallback`/`memo` unless identity or profiling shows reason.
- Accessibility is engineering acceptance: usable native labels/fields, keyboard operations, aria-live for genuine state transitions (not every 2s poll), focus restoration after error, valid dialogs/status semantics, adequate target/screen-reader operation, reduced motion when applicable. Use Playwright + axe and human keyboard review; don't claim WCAG from a static linter.
- Error paths: App Router `loading/error/not-found` for expected scope; Query `QueryErrorResetBoundary` and React Suspense only where controlled and tested. Preserve authentication/forbidden/transient distinction and never render another user's cached content on browser back.

## 6. Security, diagnostics, performance and proof

### Authentication/developer policy

- Nest + Better Auth session is authority. Next route groups authenticate at server boundary, but every endpoint reauthorizes access. Cookie sessions `HttpOnly/SameSite` under one origin, CSRF protections at Nest, explicit proxy trust and no session token in localStorage/query key/logs. Private Next reads use `cache: 'no-store'`, no shared RSC/HTTP/proxy caching and authenticated `Cache-Control: private, no-store` where appropriate. Verify all layers in a production-like build, not only source.
- **Chamber is developer-only by deployment mode, not necessarily by a new hosted role system.** Source inspection of `apps/api/src/app.ts:createApp` shows `ChamberStoriesController`, `ChamberToolsController` and `QaJourneysController` are registered only when `options.developerTools === true`; ordinary `apps/api/src/main.ts` does **not** enable it. The loopback-only `tools/chamber/src/main.ts` intentionally enables developer tools for local authored fixtures, using its local identity. **Selected policy:** keep controller registration **off in normal/hosted API**, preserve the loopback harness and its explicit local identity, and add tests rejecting hosted attempts to call developer endpoints. Do not add redundant `DEVELOPER_USER_IDS`/RBAC just for these local endpoints. If exposing the laboratory in a hosted setting is later approved, that is a separate auth/allowlist Change, not part of this frontend renewal.
- QueryClient is scoped to the authenticated browser session and clears on logout/account switch. Use full navigation to flush Next Router Cache; send cross-tab logout signal via `BroadcastChannel` and force revalidation on visibility/return. Private Query cache is memory-only; QA run ID is an untrusted viewer-scoped hint, never a credential. Tests cover anonymous/owner/other owner in ordinary APIs and separate local-Chamber enabled vs ordinary-API disabled boot paths.

### Quality proof

- Vitest + RTL/user-event + MSW for deterministic pure/React/HTTP failures and controlled race interleavings. Preserve existing real Nest/DB/Playwright suites; tests that reset `offscreen_auth_test` require explicit safe setup. Use Playwright/axe-core for keyboard, focus, route recovery and browser privacy. Storybook state stories are **deterministic and provider-free**, for human review of the new architecture's representative states.
- ESLint: React Hooks/exhaustive deps, Next recommended rules, TanStack Query's plugin, import boundaries, type hygiene; fix existing debt within scoped Changes, don't globally disable useful checks.
- Profiler and bundle/request waterfall metrics precede performance claims. Avoid blanket caching/virtualization. Record baseline, improvement/unchanged cost, environment, negative cases and limits. Log only safe route category, operation correlation, state/version and error taxonomy, not user story text/PII or raw secrets.
- Existing GitHub Actions are retained. Add cheap provider-free web tests/lint/build to current pipeline; no separate paid runner, destructive DB operations or automatic provider-backed end-to-end testing.

## 7. Required F1–F15 acceptance contract

The anchors deliberately preserve historical audit/Change references. Each is a concrete gate, not a qualitative grade.

### F1. Server/client rendering boundary
Private routes render real authorized HTML before hydration using server prefetch + `HydrationBoundary`, public routes stay server/static, provider is scoped, and no duplicate fetch occurs on initial mount. Production route bundle/client graph and RSC/soft-navigation pass.

### F2. Authentication, privacy and API ownership
Nest reauthorizes every resource; private SSR/RSC/Query caches are viewer-isolated and no-store at required layers; logout/back/other-owner cannot surface prior content; developer endpoints reject ordinary users. Browser+proxy negative tests.

### F3. Identity and state ownership
URL/resource viewer key, TanStack Query remote state, RHF unsaved edits, intent state and local view controls each have one owner and explicit lifetime. A->B before B loads and after late A response never misattributes data.

### F4. Versioned snapshot reconciliation
Snapshot Query accepts only same viewer/story and monotonic `viewVersion`/`resolution.version`; equal-version updates respect request-epoch tie rule; all hydration, GET, mutation receipts and SSE paths use it. Reversed-order tests required.

### F5. One recoverable mutation model
Each distinct intent creates one immutable envelope; `useMutation` does not auto retry or auto resume; admitted 202 vs published truth is explicit; typed receipt GET and session-scoped recovery survive reload without duplicate effects. Lost-ACK and changed-body retry tests.

### F6. Revalidation and live-update strategy
SSE invalidates Query and GET establishes truth; visible/hidden/reconnect/fallback/timer lifetimes bounded, no request storm, missed-event resync. Neither SSE nor polling dispatches game mutations.

### F7. Screen and component responsibility
Feature/local model/api/ui boundaries are cohesive and testable, pure selectors separated, limited sharing; no hidden second story state, arbitrary file splintering or browser import of server code.

### F8. Creation/forms and editing consistency
RHF/Zod form errors and dirty data, expected revision conflict and frozen submit, intentional reset; preview/Start use immutable intent; late replies do not erase newer local edits. Two-tab, reload and 409 tests.

### F9. Accessible, resilient interaction
Keyboard/focus/status across normal, loading, empty, conflict, 401/404/503, pending, blocked, uncertain and recovered; meaningful route boundaries, Playwright+axe+human check; preserve appearance.

### F10. Evidence and maintainability
Web-local unit/component/API tests, real provider-free integration, CI type/lint/build, Storybook state stories and honest before/after evidence; negative/reversed-order tests, no fabricated pass/production claim.

### F11. Typed network contract and error discipline
Explicit Zod inputs/outputs and domain error union; no `Response` or `body: unknown` leaks past transport adapters; 200/202/400/401/404/409/429/5xx and malformed body handled individually; no unsafe auto mutation retry.

### F12. List, history and navigation consistency
`useInfiniteQuery` with typed viewer-scoped key/cursor/nextPage, append/dedupe/order, race isolation, correct back/forward and manual refresh; no stale/duplicate/cross-user pages.

### F13. Developer-only Chamber/QA isolation
Chamber/QA controllers are absent from normal Nest API startup by default and only present in the explicit loopback Chamber harness; Query/QA run references remain viewer-partitioned. Test both boot modes, owner scope and no privileged player-state leak. Do not implement a redundant hosted role system.

### F14. Type, module and dependency hygiene
Strict TS, React/Next/TanStack hooks lint, server-only and import direction checks, compatibility-locked dependencies and no accidental server/backend code in client chunks. Deliberately bad import fails.

### F15. Performance, diagnostics and delivery fitness
Measure initial HTML, client JS, hydration, request waterfalls, polling/SSE traffic and rerender hotspots; safe diagnostics and production-like no-store/proxy proof; representative workbench state stories; no unmeasured “fast” claim.

## 8. Alternatives rejected, no open architect-level menu

- **SWR, custom fetch + useEffect, global React context cache, Redux/Zustand:** rejected as the remote-data architecture; **TanStack Query v5 is the approved selection**.
- **Form-only useState or another form library for major editors:** replaced by RHF + Zod resolver. Simple one-button controls still use plain React state.
- **Query mutations as full business machine, generic `send(anything)`, optimistic gameplay outcomes:** rejected; explicit protocol and idempotency controls are mandatory.
- **Client-only Next rewrite, global server QueryClient, public/private shared cache, persisting all Query results:** rejected.
- **WebSockets/new broker for one-way invalidation:** rejected; SSE + PostgreSQL hints + authoritative GET selected.
- **Experimental Query SSR integration:** rejected; stable request-scoped `prefetchQuery`/`dehydrate`/`HydrationBoundary` selected.
- **Native CSS framework/theme swap or gameplay redesign:** not part of this campaign, regardless of their potential future merits.
- **No tests until after refactor:** rejected; test foundation comes first.
- **“No change if source proves safe”** remains a legitimate execution outcome for an individual packet. That is not an undecided architecture.

## 9. Convergence, status and handoff

**Selected handoff.** Owner direction resolved: adopt TanStack Query, the professional support stack, end-to-end quality and correctness rather than optimizing for the smallest source diff or the minimal dependency count. The architect chose the remaining decisions above, and the [Nov 12 audit](../../../research/legacy-audits/react-next-gap-2026-11-12.md) records the unchanged code baseline from which they were chosen. The November 11 and early-November-12 cautious proposal is **superseded as an architecture recommendation**, not deleted as historical evidence. This contract does not authorize a new code pass. An implementation agent follows only a selected Change from the [Change queue](../../../work/changes/README.md), never the whole area program in one uncontrolled diff. The "no change if source proves safe" outcome remains legitimate for an individual packet.

**Exit rule:** for each F1–F15, attach a revision-specific evidence receipt (demonstrated, accepted design-only, or deliberately out-of-scope). An installed library, a green mock, a Storybook screenshot or a completed folder is not proof of engineering quality.

### Implementation status (W-program)

**Dated realization, reconciled 2026-11-15; not target authority.** Current source maps are the [web package](../../../apps/web/README.md). Demonstrated tiers for SSE and the presentation language are in [capability coverage](../../../STATUS.md#capability-coverage). The table is a delivery pointer, not the F1–F15 acceptance contract.

| Layer | Status | Where |
| --- | --- | --- |
| F1–F15 acceptance clauses | **Target** (normative) | [§7 below](#7-required-f1f15-acceptance-contract) |
| W01–W11, W13–W22 | **Done** | [changes queue](../../../work/changes/README.md); source [apps/web/README.md](../../../apps/web/README.md) |
| UX01–UX12 / PX / PF | **Done** (portfolio UI; human UX not fully validated) | [STATUS](../../../STATUS.md#capability-coverage); product [play](../../product/experience/play-and-decisions.md) |
| Admin `/control` | **Done** (AD04+) | [admin](../../product/admin/README.md) |
| New frontend Changes | Only via [work/changes/README.md](../../../work/changes/README.md) | Not authorized by this target alone |

## 10. Professional references

Repository manuals actually applied: [frontend state and async](../../../.agents/knowledge/frontend-state-and-async.md), [architecture decision space](../../../.agents/knowledge/architecture-decision-space.md), [API/network](../../../.agents/knowledge/api-and-network-contracts.md), [security/trust](../../../.agents/knowledge/security-and-trust.md), [testing evidence](../../../.agents/knowledge/testing-and-quality-evidence.md), [caching/performance](../../../.agents/knowledge/caching-and-performance.md), [observability](../../../.agents/knowledge/observability-and-production-diagnostics.md), [release delivery](../../../.agents/knowledge/release-and-delivery-engineering.md). The [frontend engineering skill](../../../.agents/skills/frontend-engineering/SKILL.md), [independent design review](../../../.agents/skills/independent-design-review/SKILL.md) and [target-first rule](../../../.agents/rules/target-driven-renewal.md) govern how Changes are challenged and implemented.

Official guidance: [TanStack Query advanced SSR](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr), [Query important defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults), [Query mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations), [Query infinite lists](https://tanstack.com/query/latest/docs/framework/react/guides/infinite-queries), [React Hook Form useForm](https://react-hook-form.com/docs/useform), [RHF reset](https://react-hook-form.com/docs/useform/reset), [Next Server/Client](https://nextjs.org/docs/app/getting-started/server-and-client-components), [Next data security](https://nextjs.org/docs/app/guides/data-security), [React Effects](https://react.dev/learn/you-might-not-need-an-effect), [Playwright](https://playwright.dev/docs/best-practices), [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/). Framework behavior is version-specific: implementation must verify the installed Next 16 configuration and actual build before asserting runtime success.
