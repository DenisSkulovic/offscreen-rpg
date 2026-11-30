# E1 | Next.js runtime and presentation boundary candidate

**Revised candidate; designer-defended, independent re-review and ratification pending.** See [entrypoint](README.md). This describes a target and freeze boundary, not current implementation. The native specimen is bounded feasibility evidence; actual pinned application behavior remains qualification.

## Purpose and authority

```
Browser -- same public origin --> ingress/access owner
                                    |-- page/assets --> Next Node host
                                    |-- admitted API paths --> legacy Nest
Next RSC -- request-bound server-only typed read ---------> legacy Nest
                                                              |-- domain authority
```

The web host is horizontally replaceable within its selected profile. It has no durable player state, domain workflows, database credentials, provider clients, worker identity, game truth or per-replica session authority. Browser URLs are relative to the web origin. RSC reads call the admitted API directly, never a self-HTTP loop via a Next Route Handler. A future web-specific BFF endpoint is allowed only by a separate contract for genuine presentation composition, not a pass-through server for all business operations. No Server Actions for domain commands in E1; existing HTTP semantics and operation identities remain authoritative. All callable entrypoints remain untrusted, including server-render navigation and later Route Handlers.

## Candidate decisions and alternatives

| Question | Preferred E1 direction | Alternative and reason not to choose now |
| --- | --- | --- |
| Application model | One Next App Router workspace, native Node runtime/standalone; preserve existing public URLs while converging host boundaries. | Permanent web-v2 duplicates auth, routing, build and migration; SPA discards useful native SSR; custom Express wrapper duplicates Nest and Next lifecycle. Isolated fixture app/build is evidence only. |
| Rendering | Server Components/layouts/pages by default; public content statically rendered when safe; authenticated request-bound reads, explicit dynamic behavior and no shared private cache. Client leaves/providers only for interaction or browser APIs. | Client-only app loses direct authorized initial HTML; blanket dynamic or blanket caching is inappropriate. No new Cache Components/ISR/private cache in E1. |
| API ingress | Prefer explicit deployment-owned same-origin edge mapping for release, with a closed admitted API surface, runtime internal API binding for SSR and no environment-specific release rewrite baked into the image. For dev, preserve direct slot access using an explicit compatibility path until a joined routing specimen proves equivalent; prefer native scoped rewrites rather than custom streaming proxy if required. | Universal Next BFF/Route Handler proxy repeats edge routing, introduces cookie/header/stream semantics and a hop; blanket wildcard forwarding exposes future APIs accidentally. A release artifact tied to one cluster DNS name is transitional only. |
| Identity | Nest owns authentication/authorization and checks the initiating session incarnation on the same protected request, through the closed versioned web transport in [RUNTIME](RUNTIME.md#5-identity-and-package-guard-refinement). Next projects safe DTOs and accepts a private page/hydration payload only into the matching incarnation owner. Player/staff purposes are separate; mount QueryClient construction inside that owner. | A second Next session, layout-only gate, preflight-only check or global cache fails to bind the initiating UI to the actual authenticated request. |
| Configuration | Explicit profile and validated internal origin supplied by deployment owner; no hostname heuristic or silent loopback fallback outside explicit local profile. No caller-controlled target, URL userinfo/query/fragment, unexpected protocol or redirect-following credential egress. Build has no live API dependency, secrets or target-specific baked addresses in the preferred release design. | Implicit `HOSTNAME`/regex and independent env values are brittle; a generic runtime config service is unnecessary. |
| Package boundaries | Keep Next conventions, composition, UI and browser-specific adapters in `apps/web`; import explicit browser-safe public contracts. Extract stable environment-neutral capabilities only for real cross-consumer ownership. | One package per folder, generic `shared` dumping ground, app-to-app imports and importing backend implementation into browser all confuse ownership. |
| Health and diagnostics | Small native liveness/readiness surface, safe status only, configuration/admission failures refuse readiness; backend outages are represented separately without liveness restart storms. Bound request work and cancellation; diagnostics carry correlation/status/duration but not payloads, cookies or secrets. | Health via root page or a full dependency walk conflates rendering, process and backend health. No telemetry platform rebuild. |

Ingress choice remains contingent on exact caller/route closure and current dev access evidence. Do not remove the release fallback before that proof, or widen exposure to obtain parity. If exact safe parity requires out-of-scope infrastructure redesign, retain the verified existing compatibility route as an explicit temporary exception and narrow the E1 portability claim; return that decision to the designer/owner before freeze. No broad fallback in the new target by default. The API E1 private operator host is expressly excluded from all browser/SSR mappings.

## Target module ownership specimen (illustrative, not an edit list)

```
apps/web/
  app/                         # native layouts, pages, loading/error/not-found, metadata
    (public)/                  # public shell; URL names remain compatible
    (authenticated)/           # player identity shell
    (control)/                 # staff-purpose shell; not a permission grant
    healthz/{live,ready}/route.ts # native health paths (see RUNTIME)
  src/
    server/                    # server-only config, request context, typed API readers
    features/                  # product-facing feature composition; legacy consumers retained
    shared/                    # deliberately small pure/browser-safe contracts and UI
    lib/                       # transitional browser transport; later ownership refinement
    test/                      # isolated fixtures and negative boundary checks
  proxy.ts                     # only necessary request adaptation; never authorization
  next.config.ts               # native framework/build configuration, no domain logic
```

Dependency direction: app composition -> server adapters and feature entrypoints; features -> own model/UI and narrow shared contracts; server -> server-safe public contracts and admitted HTTP; shared -> no feature, app, backend implementation, or server-only imports. Client-reachable graph must exclude server modules and Node-only transitive imports. Do not interpret `use client` as meaning no server prerender; it marks a client module boundary. Cookie/auth context is never a client prop or serialized hydration field. The direct `@offscreen/game` compatibility uses are inventoried in [RUNTIME](RUNTIME.md); verify the transitive client closure before implementation acceptance; public projections can depend on narrowly exposed safe contracts, not game execution.

## E1 safety floor and migration

- Authoritative API access at each protected read/command; signed-out, staff-purpose denial, owner-scoped missing, unavailable and malformed responses distinguishable; do not leak existence where the existing contract conceals it. Preserve Next redirect/not-found control flow. No generic catch that masks it.
- Explicit request-bound no-store for sensitive reads; fresh server QueryClient where hydration is used; minimal DTOs, no shared/persistent private cache or stale identity reuse. Bind each private request to the initiating incarnation before any effect, bind each private RSC/hydration subtree to the same owner before acceptance, and fence dispatch and every late completion on retirement. Prove actual browser/RSC/HTTP behavior, including back navigation and changed cookies between preparation and dispatch. See the exact [runtime contract](RUNTIME.md#5-identity-and-package-guard-refinement). E2 owns deeper state refoundation, not permission to leave E1 identity isolation broken.
- Bind origins from validated trusted deployment config, reject unexpected input and cross-origin credential redirects; compose timeout and caller cancellation. Response consumption must also be bounded on non-streaming reads. Do not apply an ordinary short JSON deadline to SSE. Preserve native streaming, cookie forwarding/Set-Cookie, methods, query, status and CSRF/Origin expectations on compatibility routes.
- Preserve read/command boundaries and frozen operation identity. No new retry policy, automatic command replay, paid calls, fake completion, optimistic durable outcomes, hidden retries or live-provider requirement. Existing SSE hints remain invalidation, not truth. E1 does not redesign all forms, state machines, product routes, art, reusable controls, CSS or component libraries.
- Preserve intentional existing route access, gated Chamber and staff policy; exact current route table and caller inventory must be reconciled before a routing cutover. Unknown/unsupported routes never fall through to private operator authority. Preserve legacy API compatibility without granting maturity. No data migration, new durable authority or destructive retirement.

## Freeze and acceptance

Design evidence and current freeze boundary: installed metadata and the native standalone/profile specimen remain bounded feasibility evidence. [Committee pass 01](committee/pass-01.md) identified H01/H02; the revised [runtime](RUNTIME.md) and [defense](DEFENSE.md) settle request admission and generation-safe cutover and assign discriminating qualification. Actual API adapter, session-provider, transport, native gateway and browser negatives remain NOT RUN. Targeted independent re-review and owner ratification precede promotion or packets; reconcile prior canonical client claims and concurrent owners then.

Joint qualification (commands and deadlines to be made exact before commission): production-mode Next build without live backend/provider, isolated fixture-backed native server, authorized read with initial HTML and hydration, two principals and two staff epochs, denied/other-owner/unavailable/malformed read, logout/account switch and back navigation, cancellation and delayed body, forbidden client import and secret canary scan, safe ingress path and stream behavior, malformed/mismatched binding refusal, standalone process health and resource baseline. Qualify real compatible API + browser paths in an owned environment where authorized, not just a mock. Capture exact artifact, config profile, relevant SHAs and proof limits. No paid provider operation, no protected data writes, no general game certification. See [inventory](INVENTORY.md) for the immediate evidence gaps.
