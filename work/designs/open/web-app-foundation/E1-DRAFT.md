# WEB-D01 | E1 operational web host — design candidate

**Standing:** Proposed for review, not ratified, ready or commissioned. 2026-12-03.  
**Inspected baseline:** `main` at `9b6cb23716b5ed74459ee5fa469cdee5eb4362ea` (H1 source and counterpart refresh; H1 original inspection `7a82601c97f3bc381980ddfc29fe5078456c08a5`; earlier host investigation `811a757af9a96dd31d7e787436a4ad3643c728b4`). Published source only; local dirty state unobserved, all native proof NOT RUN.  
**Owners:** WEB-D01 owns the web host; API-D01 owns API transport; AUTHN-D01 owns authentication and its browser contract. Binding architecture: `.agents/rules/architecture-boundaries.md`.

## Target and exclusions

E1 leaves a conventional, independently usable Next.js server pod, with a neutral public root, framework error/not-found behavior, bounded configuration, HTTP routing, operational probes, structured server diagnostics, secure response defaults, reproducible standalone image and an explicit Kubernetes contract. No gameplay, library, editor, billing, AI, database, product state or custom UI framework. No production-hosted-service claim. No new runtime or health abstraction. Existing authentication remains a compatibility bridge until an atomic extraction; do not activate a half-designed identity system.

A literal pageless app would remove useful HTTP rendering and auth compatibility proof. Proposed exception: `/` is a neutral smoke page; `/sign-in` and `/account` may remain only as real authentication surfaces, not product placeholders. Final web-app closure requires the auth UI placement correction described below, but independently complete operational host scope can qualify first. This exception is not an owner decision yet.

## Decisions and source map

### D1. Native lifecycle

Keep root `app/`, App Router, `next.config.ts`, native `next dev` and generated standalone `node server.js`. No custom server or manual signal handler. Dockerfile remains `infra/images/release/Dockerfile.web`, using existing pruned workspace build, nonroot user and runtime env injection. No app-local process supervisor. Use `instrumentation.ts` only for real Node-runtime diagnostics and safe configuration initialization; release build must not need the deployment namespace. If the framework invokes the instrumentation hook during build, keep runtime-dependent validation on runtime request paths rather than requiring runtime values at build. Native lifecycle proof, not an assumption about the framework, establishes SIGTERM behavior.

### D2. Preserve topology; simplify configuration

`apps/web/src/server/web-profile.ts` currently owns build-phase selection and runtime origin binding. Move the existing module to `src/config/web-profile.ts`. Keep its existing typed pure parser and finite refusal codes, rather than introduce another schema/parser layer. H1 fixes an overlong derived dev namespace and consolidates the admission tuple. See [the bounded H1 proposal](../../../changes/open/web-d01-h1-config-admission/CHANGE.md). Preserve these meanings and the existing public environment names:

| Profile | Supported phase | API binding | Browser forwarding |
| --- | --- | --- | --- |
| local-compat | dev/build/start | fixed `http://127.0.0.1:3001` | admitted paths via Next |
| dev-slot | dev only | `game-api.offscreen-dev-N.svc.cluster.local:3001`; canonical `dev-N` must match namespace | admitted paths via Next |
| release-edge | build/start | `game-api.<validated release namespace>.svc.cluster.local:3001` at runtime | no Next API rewrites; Gateway owns traffic |

Retain nonsecret compiled artifact profile marker; require runtime profile agreement. Release build requires no namespace; invalid runtime configuration must be unready and refuse upstream/session work. Root public smoke and liveness may remain available; do not claim invalid runtime config is a fatal process exit unless implemented and proven. Use fixed protocol, service, port and strict DNS-label validation. Never accept arbitrary origins, trust inbound host/forwarded headers for upstream choice, default into another profile, or leak env values in errors. Preserve refusal of dev namespaces in release. Keep local/dev rewrite generation and release zero-rewrite artifact guard (`infra/images/release/verify-production-rewrite.mjs`).

### D3. Request admission and release edge parity

Current `next.config.ts` and `proxy.ts` duplicate `me`, `auth`, `health`. Export `LOCAL_API_FAMILIES = ['me', 'auth', 'health'] as const` from `src/config/web-profile.ts`; import in both. The independent artifact verifier retains its expected literal family list as a witness, not a second runtime owner. Keep segment-boundary matching and existing defensive path checks until actual framework-level adversarial requests demonstrate equivalent behavior; a normalized URL is not raw-byte proof. No wildcard `/api/:path*` forwarding. Preserve direct release-web refusal of `/api` and descendants. Match the current API surface: Nest global prefix `api`, guarded `GET /api/me`, Better Auth `/api/auth/{*path}`, and health controller `/api/health/{live,ready}`. Preserve same-origin browser requests, cookies, methods, bodies, query parameters, and backend status; do not add retries or trust arbitrary client-IP headers. API owns auth, origin checks and authorization. Dev slots remain isolated with existing cookie prefixes and trusted origins.

`infra/environments/release/game-edge-route.yaml` still admits stories, drafts, storytellers, chamber-tools, admin, terminal-auth and Web V1. Proposed active release route admits only `/api/me`, `/api/auth`, `/api/health` to game-api; `/` fallback goes to web, where other API requests refuse. Do not retain retired marker routes merely for old tests. `edge-probe.mjs`, `edge-transition.mjs`, `web-e1-qualification.mjs`, their tests and artifact fixtures contain old synthetic route/marker assumptions: classify actual live callers before replacing/retiring those assertions. A competing synthetic HTTPRoute can capture unknown `/api`; verify the actual route set and absent/refused retired paths, not just YAML. Never delete or overwrite another owner's route or fixtures blindly. If this seam cannot be changed safely during concurrent infra work, hold release acceptance, not independent source work. No new shared routing generator; parity tests compare app and rendered edge contracts.

### D4. Probes and termination

Keep `/healthz/live` and `/healthz/ready` dynamic and no-store. Liveness is process response only, never checks database or API. Readiness is this host's ability to serve its bounded scope with valid runtime config; no downstream call (public root remains available during API outage). API independently checks its dependencies; dev aggregate readiness should distinguish host readiness from API readiness. Invalid binding => 503; valid binding => 200. No secret values in response.

`infra/workloads/chart/templates/_helpers.tpl` currently sets only readiness in both web deployments. Proposed initial parameters, configurable by existing infra owners: startup `/healthz/live` period 5s timeout 2s failure threshold 24 dev / 12 release; liveness `/healthz/live` period 10s timeout 2s threshold 3; readiness `/healthz/ready` period 5s timeout 2s threshold 2 after startup; termination grace 30s. Startup shields cold development compilation; liveness failure must not be caused by API downtime. Avoid a `preStop` sleep or custom draining state unless native tests prove a real need. Validate rendered dev/release objects and native image behavior; adjust these provisional thresholds only on measured cold start/shutdown evidence. Preserve current CPU/memory settings unless measured need.

### D5. Residual route disposition and authentication compatibility

Keep `app/layout.tsx`, `page.tsx`, `error.tsx`, `not-found.tsx`, `globals.css`, health routes, app metadata and minimal navigation as appropriate. Remove obsolete Morrowind-only metadata/copy; the project is a general story medium. Remove fake `/stories`, `/stories/new`, `/stories/[storyId]`, `/play/[storyId]`, `/library`, `/storytellers` pages and dead navigation in the same cutover that changes the existing GitHub OAuth callback from `/stories` to the real protected `/account` route (or the explicit successor AUTHN-D01 route). No broken links. Until cutover, leave the existing bridge untouched except independent safe host work. `/sign-in` is a real sign-in screen; `/account` shows the verified user and must retain sign-out affordance. The old `app/(authenticated)/layout.tsx` calls requireUser and navigation; every protected page still independently calls the server boundary, never trusts layout or client state alone.

The current `tools/dev-environments/src/application/dev-status.mjs` probes `/sign-in` on host and in-pod. Replace these readiness/smoke checks with neutral `/` plus existing `/healthz/ready` at the coordinated cutover; retain selected-pod/image checks. Update directly affected tests and chart comments. Auth tests are separate from host readiness. Do not remove real authentication or change provider choice in a cleanup.

`src/server/session.ts`: API owns identity; pass only cookie to fixed internal `/api/me`, `cache: 'no-store'`, redirect forbidden on fetch, finite timeout covering response parsing; keep 10s ceiling initially. Response 200 must validate shape; 401 returns unauthenticated result and page boundary calls Next `redirect('/sign-in')` OUTSIDE the transport catch. Network, timeout, non-200 other than 401, malformed JSON/schema => sanitized backend-unavailable error; no redirect or fabricated user. Use native `AbortSignal.timeout` where runtime proof confirms it covers body reads. React request memoization may remain; no persistent shared identity cache. Private route response must not be shared by browser/proxy/Next caches. Never import server-only code in client entrypoints. Current local schema is temporary, not a new identity owner; AUTHN-D01 owns final browser-safe schema, verified actor, OAuth provider, cookie and CSRF contract.

After AUTHN-D01 confirms the existing-compatible HTTP seam (or a precise successor), extract real sign-in/out and account screens, Better Auth browser client if retained, their feature tests into `packages/web/authn` (`@offscreen/authn-web`) following the ratified naming and exports law. This is the first actual `web` family activation: workspace glob, affected-check, wiki classifier, image-closure classification, dependency-direction lint/graph, lockfile, app manifest, Next package transpilation/build, dev sync, pruned release closure and browser bundle checks. No empty design-system or other capability packages. No server identity package importing React. This source cutover is dependency-gated until the counterpart contract and exact tool anchors are reviewed. WEB-D01 host qualification does not certify auth migration; no claim of final dossier closure until residual placement is resolved.

### D6. Security defaults and diagnostics

Keep `poweredByHeader: false`. Use native Next headers for page responses: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'; base-uri 'self'; object-src 'none'` as a deliberately partial baseline, not script-XSS protection. No broad CORS allowlist, wildcard origin or permissive global cache policy. TLS/HSTS belong at the actual HTTPS edge; no HSTS for HTTP loopback. Full nonce/script CSP, general public-edge abuse policy and production TLS qualification belong to the first real public feature/release; do not label this an internet-hardened hosted service. Confirm OAuth navigation and Next assets unaffected.

OBS-D01 now owns shared diagnostics, context and flush. Reuse its selected contract when available; the existing `@offscreen/runtime-logging` (Pino-backed server-only foundation) is transitional, not a new permanent API. For host-only work retain existing native diagnostics until a concrete adapter is justified. Candidate small finite `web` event catalog: runtime config refusal (sanitized code only, bounded emission not every probe), initialization and unexpected request error (finite error kind, no raw error or URL). Use Next instrumentation `register` / `onRequestError` where appropriate; avoid new telemetry SDK and bespoke lifecycle framework. No cookies, tokens, user identifiers, request bodies, story content or full errors in app logs. Generic UI errors; no raw details. Existing centralized log collector is not an ordinary app lane; E1 proves structured container diagnostics, not centralized tracing. Defer OTLP pipeline changes to its owner.

## Target shape (after authentication compatibility cutover)

```
apps/web/
  app/
    layout.tsx, page.tsx, error.tsx, not-found.tsx, globals.css
    healthz/{live,ready}/route.ts
    sign-in/page.tsx                  # thin mount, conditional auth seam
    (authenticated)/account/page.tsx # thin guard + mount, conditional auth seam
  src/
    config/                          # actual validated configuration + admission list
    server/session.ts                # Next-specific request boundary
    runtime-logging.ts               # finite server event catalog
    test/ and focused colocated tests
  instrumentation.ts, proxy.ts, next.config.ts
  package.json, tsconfig.json, vitest.config.ts, README.md, public/
packages/web/authn/                   # only at real auth extraction
infra/images/release/Dockerfile.web  # retained owner
infra/workloads/chart/               # probes and deployment settings
infra/environments/release/          # Gateway route and bounded proof
```

No mass relocation or empty scaffolding. File names inside the config module remain subject to exact implementation packet; do not add both a schema and a config resolver if one coherent module suffices.

## Workstreams and release boundary

| Workstream | Scope and predecessors | Discriminating proof |
| --- | --- | --- |
| H1 host config/admission | current app configuration and proxy; no external route mutation | current profile negatives, artifact marker mismatch, encoded/near-prefix negatives at Proxy unit boundary, local artifact manifest, no arbitrary origin; native forwarding owned by H4 |
| H2 lifecycle/diagnostics/security | host app + existing runtime-logging; H1 final config surface | invalid runtime no ready or forwarding, headers on page/error, bounded sanitized log, no browser logger imports, native SIGTERM |
| H3 infra parity/probes | H1/H2 contract; coordinated edge and Helm ownership | rendered dev/release probes, admitted paths only, no retired-route backend reachability or synthetic catch-all, two-slot isolation |
| H4 host acceptance | H1-H3 joined; no AUTHN redesign prerequisite | local and release artifact guards, actual native local HTTP forwarding and adversarial normalization proof, standalone image as nonroot, owned native smoke and shutdown, runtime invalid config and API-down behavior |
| A1 real auth bridge/extraction | AUTHN-D01 counterpart confirmation; coordinated web-family activation; independent of H4 host-only proof where safe | no fake routes, callback valid, sign-in/out and protected account; 401 vs backend failure; two identities/cookie isolation; browser closure and dev readiness regression |

Workstreams are proposed scope, not execution authority. H1 alone is offered as a focused standalone existing-contract Change against main; its proposed packet is linked above. It does not activate or ratify the larger design. Before dispatch map exact affected files, tests, current branch and cross-owner conflicts. Do not hold H1/H2 for A1. H3 release proof may be dependency-gated if current release topology is occupied or retired fixtures unresolved. Existing dev migration failure is an external qualification constraint, not a reason to waive real proof. No paid calls, real OAuth provider activity, shared-cluster mutation, migration, or deployment authorized here.

## Acceptance matrix

- Offline: scoped Vitest, typecheck, lint, dependency direction, config/rewrite artifact tests and rendered Helm/edge contract; negative tests must distinguish invalid configuration, malformed/unknown route and release direct refusal, not only happy paths. Preserve existing baseline failures as explicit, never hide new failures.
- Native host: actual standalone image built without runtime namespace, starts with allowed injected release config, runs as nonroot, health and neutral root return expected status, invalid binding returns 503 and does not forward, upstream outage leaves web alive/ready for its bounded scope, graceful SIGTERM within configured 30s. No external API rewrite baked in. Test in-flight bounded request with an owned provider-free fixture, observe completion/exit; do not infer from Dockerfile or signal alone.
- Dev/release parity: real request through port-forward/Next and owned Gateway, backend witness for admitted and denied paths, no old route markers as substitute for actual backend observation; verify existing cookies/method/query semantics. Two distinct dev slots prove no cross-slot requests. All use authorized disposable resources; release-lab proof is separate from public production operation.
- Auth seam: before closure confirm exact API auth contract and UI extraction; test valid user, missing/expired session, malformed response, backend unavailable, timeout, backend redirect refusal, two independent identities and no cache leak. Provider-free fixture only unless owner separately permits real OAuth.

## Remaining decisions / review gate

1. Owner accepts the neutral root and real auth-only route exception to literal pageless target, with host-only acceptance independent from the auth cutover.
2. API-D01/AUTHN-D01 confirm current compatibility seam or exact successor. API counterpart notes ([initial](FROM-API-D01-CHATGPT.md), [runtime](FROM-API-D01-RUNTIME-CHATGPT.md), [HTTP refinement](FROM-API-D01-HTTP-CHATGPT.md)) offer future `/api/v1/*`, version-neutral operational paths, verified auth or coordinated disable, and OBS-D01-owned signals. The HTTP refinement also preserves same-origin cookies and forbids automatic mutation retries after timeout; feature-specific error and idempotency contracts remain with their owners. Accept these as proposed seam expectations; H1 does not admit `/api/v1`, change auth, or add public health paths. No permanent Better Auth ratification is inferred. If API removes auth before the successor is ready, atomically disable private/sign-in flows, preserve data, and retain neutral `/` readiness. No fake actor.
3. Infra owner confirms safe edge fixture retirement and probe contract. API runtime counterpart requests immediate unready on drain and one signal path; accept common semantics, not an API-specific process engine or its deadlines. H2 must prove the native Next server stops new admission and completes bounded in-flight work during actual termination; until evidence exists do not claim a drain-ready transition, install another signal handler, or copy API shutdown budgets. Resolve the specific drain/readiness seam with the counterpart before H2 implementation. A native release route census and actual lifecycle checks are not yet run. The current dev environment migration failure may prevent full stack proof; use provider-free owned host fixture for independent proof, leave full integration NOT RUN until prerequisites are fixed.
4. H1 uses existing settled contracts and can be reviewed and commissioned independently. Material host changes remain proposed pending self-defense, applicable independent review and owner ratification; do not extend H1 to H2/H3/A1. No source changes have been performed.

References: current `apps/web` tree, `apps/api/src/bootstrap/configure-http.ts`, `apps/api/src/modules/auth/identity.controller.ts`, `apps/api/src/health/health.controller.ts`, `infra/workloads/chart/templates/_helpers.tpl`, `infra/environments/release/game-edge-route.yaml`, `infra/images/release/Dockerfile.web`, `tools/dev-environments/src/application/dev-status.mjs`, `packages/foundation/runtime-logging/README.md`, WEB-D01 and AUTHN-D01 dossiers, [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting), [instrumentation](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation), [redirect](https://nextjs.org/docs/app/api-reference/functions/redirect). Source baseline above applies to repository paths.
