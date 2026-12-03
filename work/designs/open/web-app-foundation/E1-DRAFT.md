# WEB-D01 | E1 native Web host

**Standing:** owner-approved routing simplification conveyed by the coordinator, 2026-12-03. Reconciled proposal at `3de72c87d5312699ae25bd9a6799cc6fd96bd8b0`; no blanket ratification, independent packet readiness, commission or construction. Earlier exact-path/profile design is superseded; [recover it at the inspected revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3de72c87d5312699ae25bd9a6799cc6fd96bd8b0/work/designs/open/web-app-foundation/E1-DRAFT.md). Current source remains unchanged. Local dirty state unobserved.

## Target and exclusions

A small conventional Next.js host: neutral homepage, real sign-in/account, native App Router/error boundaries, standalone output, fixed internal API binding, native rewrites for local/dev only, process health, ordinary Kubernetes deployment and optional shared observability. All product logic and feature UI live in owning packages. No game pages, DB access, fake actors, custom server, router, lifecycle engine, global session store, generic API client or speculative UI/design-system package.

## Decisions and source map

### D1. Native lifecycle

Keep pinned Next 16.3.5 / React 19.3.0, existing `output: 'standalone'`, tracing root, native `next dev` locally and release `node server.js` as nonroot PID 1 (Dockerfile.web). No app bootstrap, supervisor, signal hook or drain flag. Kubernetes withdraws terminating endpoints asynchronously; native process handles shutdown. Release build no runtime secrets or API binding. Native termination is proven, not inferred from documentation. Existing auth bridge remains unchanged until one coherent A1 cutover.

### D2. Preserve topology; simplify configuration

Replace `src/server/web-profile.ts` (4794 bytes, `348bd76b`), profile types/codes and three `OFFSCREEN_WEB_*` env names with one small `src/config/api-internal-url.ts` validator. The owner-approved final simplification (second committee reviewed `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`) removes the proposed rewrite switch, compiled marker, compatibility matrix and local production rewrite artifact. This maintainability correction is nonblocking for independent H2. DEV now uses native `next dev`/HMR; no real consumer requiring a production-like local rewrite artifact was identified in the inspected launch contracts. Existing profile build/start scripts and legacy proof consumers are migration obligations, not requirements to perpetuate the mode. Do not restore it without a demonstrated surviving requirement.

| Invocation | API_INTERNAL_URL | Browser API forwarding |
| --- | --- | --- |
| Host `next dev` (loopback bind) | `http://127.0.0.1:3001` | One native rewrite |
| Slot `next dev` | `http://game-api:3001` | One native rewrite |
| `next build` / `next typegen` | Not required; release builder does not supply it | None |
| Release standalone `node server.js` | `http://game-api:3001` | None; Gateway forwards `/api` |

Only `phase === PHASE_DEVELOPMENT_SERVER` (import from `next/constants`) installs rewrites. Resolve the configured origin once when creating the native dev config; reject missing/invalid with a fixed sanitized error. Other phases return ordinary config with no rewrites, independent of API_INTERNAL_URL. No `WEB_API_REWRITES`, `WEB_REWRITE_ORIGIN`, build marker, Next `env` injection, namespace parser, local artifact check or production phase matrix. Keep native standalone/tracing, H2 headers, `agentRules:false`, `allowedDevOrigins:['127.0.0.1']`, `poweredByHeader:false`. Host `dev` script sets fixed loopback; slot uses native `pnpm exec next dev` with service URL injected by DEV/INFRA. Build and typegen use plain native commands. Retire the local production proxy/start workflow; if an active `next start` caller is found, migrate to native development or release standalone with Gateway, not a new rewrite mode. Production build remains available for source/CI qualification.

Runtime readiness and SSR share the literal validator: permit exactly `http://game-api:3001`, or exactly `http://127.0.0.1:3001` only under native `NODE_ENV=development`. Invalid/missing -> null, readiness 503, no SSR upstream. Same fixed deployment input for dev rewrite and runtime lookup, no header/path/namespace-derived destination, no fallback, no caller override, no URL parsing framework. Environment is trusted and fixed for the process; binding changes require restarting native dev, not live mutation. Release build no binding or secrets; runtime URL does not enable rewrites. Dynamic health/account request handling must not fetch at build time. DEV/INFRA own actual same-namespace Service DNS, network/slot/workload/port-forward custody and runtime injection; cookie names and DNS are not sufficient security boundaries. Foreign namespaces, arbitrary hosts, credentials, query, fragment, path and alternate ports are refused by exact equality. Keep `OFFSCREEN_DEV_SLOT` only for real shared tooling. No custom server or per-request router.

### D3. Request admission and release edge parity

One native Next rewrite in the development server phase only (no separate `/api` root rule: `:path*` is zero or more segments):

```ts
rewrites: async () => ({
  beforeFiles: [],
  afterFiles: [{ source: '/api/:path*', destination: `${origin}/api/:path*` }],
  fallback: [],
})
```

Release config omits rewrites entirely. INFRA owns one native `PathPrefix: /api` route to game-api:3001 and `/` to game-web:3000. No method/endpoint list in Next or Gateway, no custom forwarding, no strip-prefix, no release API rewrite. `/api` and unknown paths may reach API and be refused there; `/apix` is not API. Reserve the `/api` tree in Web (no route/public asset there); direct release-Web API requests get native 404, no upstream. API exclusively owns actual operations and full method, Origin, body, identity, authorization, rate and canonicalization policy. AUTHN owns OAuth state, sessions and revocation. Same-operation native canonicalization is acceptable with identical effective security enforcement; a redirect itself executes no operation, follow-up separately admitted. Ambiguous/split-view/encoded delimiter inputs must not cause a different operation or evade API enforcement. No raw-wire equality promise, trusted original-path header, duplicate method checks or giant normalization matrix. Preserve native status/body/cookies/Location/query/method/Origin; no mutation retry or caller-selected destination. Wrong methods/unknown/forbidden SDK operations may reach API but must execute no operation. First real product route under `/api/v1` is admitted by API alone; no Web route-list edits.

API HTTP.md at the reviewed main selects `/healthz/live`, `/healthz/ready` with native global-prefix exclusion. Direct API probes use internal Service/Pod; no API health via browser rewrite or Gateway, no Web denylist to compensate. API owns exact route and direct reachability; actual dev/status/probe caller migration remains a coordinated activation obligation. Do not broaden while legacy Better Auth wildcard/health/retired routes remain active. Final A1 only, no H3E transitional stage or new legacy release. API/WEB/AUTHN/INFRA/DEV agree one compatible source and activation candidate before changing prefix. Legacy bridge remains on existing topology until fenced/cutover; no mixed deployments.

Delete `apps/web/proxy.ts` (2165 bytes), `src/server/proxy-admission.test.ts`, rawPathname/safeSegment/admittedApiPath, duplicate Sets/family tuple, `src/server/web-profile.ts` and `src/server/web-profile.test.ts`. Replace with focused config/URL tests and native development HTTP witness. Reduce existing `infra/images/release/verify-production-rewrite.mjs` (+ tests) to one release-only assertion on `routes-manifest.json`: native array must be empty, or native phase object must contain exactly three empty arrays (`beforeFiles`, `afterFiles`, `fallback`); missing/malformed/unrecognized shapes fail, any rewrite fails. Confirm the installed manifest shape on the pinned build; no local artifact mode, marker, family inventory, required-server-files identity protocol or runtime checker. CLI `node infra/images/release/verify-production-rewrite.mjs apps/web/.next`; reject extra mode arguments, update imports/callers together. No baked URL or secret in Next `env`; inspect config and use existing native canary/HTTP witness rather than new artifact identity machinery. A1 owns guard source/tests and Web config/scripts, INFRA owns Dockerfile/build invocation and actual deployment, DEV owns development launch/tooling. Current Dockerfile.web explicitly uses release-edge build env and verifier mode; its invocation must become plain native build and release-only guard. H4 legacy runner imports verifyArtifactDir and passes profile/namespace env; replace it in coordination, not a duplicate guard. H2 keeps current guard only if it lands before A1. Exact remaining source/CI/doc caller census is a bounded pre-readiness mapping obligation; code search returned no matches and is not exhaustive. Do not delete active callers blindly or use historical references as live consumers.

References: [Next rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites), [standalone](https://nextjs.org/docs/app/api-reference/config/next-config-js/output), [Gateway HTTPRoute](https://gateway-api.sigs.k8s.io/api-types/httproute/). Docs support native mechanisms, not installed behavior.

### D4. Probes and termination

Keep existing dynamic no-store `/healthz/live` 200 `{status:'live'}` independent of config and dependencies, `/healthz/ready` 200 `{status:'ready'}` or 503 `{status:'unready'}` based only on D2 binding. No third startup endpoint, DB/API/Temporal/telemetry check or mutable drain state. API outage keeps public Web healthy and private lookup unavailable. INFRA owns Helm: initial proposed startup live 5s/2s, threshold 24 dev/12 release; liveness live 10s/2s/3; readiness ready 5s/2s/2, 30s grace, no default preStop delay; no resource increases. These are proposed budgets, not measured durations; DEV/INFRA prove cold compile, HMR and actual pod termination; tune only from evidence. DEV-D01 retires `dev:status`/`dev-status.mjs` (the Tilt UI is the status surface); DEV's surviving slot verification and the activation proof assert `/` exact 200 without redirects + `/healthz/ready` exact 200 through the selected slot, preserving selected-pod/image/slot and separate API readiness (pass-03 X-12). No Web edits to Helm, dev tooling or shared tooling except coordinated first package activation interface work in A1. Native endpoint withdrawal, in-flight completion and exit within 30s without forced kill; Web need not synthesize 503 while closing. H4 owns component artifact witness, INFRA/DEV own their actual topology proofs.

### D5. Residual route disposition and authentication compatibility

Keep `/`, `/sign-in`, `/account`, root layout, styles, native error/404, health. H2 neutral root with `Offscreen RPG`, `Interactive stories and role-playing adventures.` and `Sign in to your account.`; no Morrowind or obsolete product navigation. At A1 delete six placeholder pages under `(authenticated)/{library,play/[storyId],stories,stories/new,stories/[storyId],storytellers}`, old `src/components/app-nav.tsx`, authenticated layout when account only; keep page-level `requireUser`. Move native auth client/buttons/tests to real `packages/web/authn` (`@offscreen/authn-web`). Export `SignInScreen({failed:boolean})` and `AccountScreen({user:CurrentUser})`; native Better Auth React 1.7.29, explicit same-origin `/api/auth`, fixed GitHub callback `/account`, error `/sign-in?error=signin`, no extra scopes, one in-flight click, sign-out navigate `/sign-in` only after authoritative revocation; retryable error otherwise. No useSession/getSession/polling, fake user or duplicated UI. App mounts thin pages; account gets real verified SSR user. Keep existing bridge until compatible candidate, no orphaned `/stories` callback or hidden auth route.

`src/server/session.ts`: server-only React request-scoped cache; fixed D2 URL + `/api/me`, GET, cookie only, no-store, redirect error, no retry, 10s AbortSignal.timeout through body parse. `currentUserSchema` / `CurrentUser` from `@offscreen/authn/schemas` exact `{id,name,email}`, nonempty id. Exact 401 -> null -> redirect outside transport catch; invalid binding, other status, malformed data, redirect/network/timeout -> sanitized unavailable. No digest-string catch, cross-request cache, client actor or private shared HTML/RSC. Fixed 7-day expiry/no refresh as latest AuthN; no SSR renewal propagation. Cookie host-only/HttpOnly/SameSite=Lax/Path=/, Secure public HTTPS, distinct slot secrets/prefix, ports not isolation. API/AuthN own exact native endpoint admission, bounded JSON/toNodeHandler seam, fixed APP_ORIGIN, CSRF/Origin, DB settlement, rate limit and authoritative revoke. Private lab immediate peer only; no trusted IP assertion from Web; real public ingress proof separate. Do not create get-session just for UI. No real OAuth or occupied re-login/reset/secret rotation authorized.

First real web package: private manifest root source export `./src/index.ts`, Next `transpilePackages:['@offscreen/authn-web']`, strict bundler TS noEmit, React/Next-compatible peers/dev versions, matching SDK, type-only schema import; no empty build script or custom bundle. App direct schema and UI deps, retire direct Better Auth/Zod if zero remaining refs. A1 owns real activation; coordinate one shared writer for `pnpm-workspace.yaml`, `affected-check.mjs`, `wiki-core/model.mjs`, `infra/images/common/workspace-graph.mjs`, lint/module graph/negative tests, `packages/README.md`, lockfile; DEV owns actual sync/classifier callers, INFRA owns image closure/release build. Prove frozen install, actual Next RSC/client directive, Turbo prune, native dev sync and browser/standalone closure. No server-root/DB imports in UI, no UI toolchain in API/Worker. If source export incompatible stop for planner, not custom compiler.

### D6. Security defaults and diagnostics

H2 native page headers (exclude API prefix; preserve API response semantics): nosniff, strict-origin-when-cross-origin, DENY, CSP `frame-ancestors 'none'; base-uri 'self'; object-src 'none'`. Native `headers()` rule, prove installed pattern; no full script CSP claim, wildcard CORS/cache or loopback HSTS. TLS/HSTS actual HTTPS edge. Retain sanitized native errors; no raw request/error/credential logging.

O1 native Node-only `instrumentation.ts` register dynamic shared `@offscreen/observability/startup`, fixed `game-web`, traces:false, no tracer provider or automatic Next spans. E1 Pino logs/process metrics only. Shared startup owns standard OTLP/gRPC and approved CA/native TLS; collection disabled until qualified; no build-time deployment config/network, browser/Edge provider, second exporter or Web-local TLS/SDK. Root logger only after startup if real need; safe optional native onRequestError only with fixed message/finite class, no raw request/error. Native termination best effort loss, not awaited flush; owner acceptance. Current [OBS offer](FROM-OBS-D01-CHATGPT.md) governs actual exports and installed proof. No app-local telemetry framework or invented shutdown hook. Host-only work independent.

## Target shape (after authentication compatibility cutover)

```text
apps/web/
  app/
    layout.tsx, page.tsx, error.tsx, not-found.tsx, globals.css
    healthz/{live,ready}/route.ts
    sign-in/page.tsx
    (authenticated)/account/page.tsx
  src/
    config/api-internal-url.ts
    server/session.ts
    test/ and focused tests
  next.config.ts                     # one native dev rewrite, production none
  instrumentation.ts                 # O1 only
  package.json, tsconfig.json, vitest.config.ts, README.md, public/
packages/web/authn/
  package.json, tsconfig.json, vitest.config.ts, README.md
  src/index.ts
  src/{sign-in-screen,account-screen}.tsx
  src/components/{sign-in-button,sign-out-button}.tsx
  src/auth-client.ts
  test/
```

No proxy.ts or web-profile.ts. Native standalone image unchanged in principle; INFRA owns its build/deploy inputs.

## Workstreams and release boundary

[Construction register](../../../changes/open/web-app-foundation/README.md) is sole execution graph. H2 independent neutral host; A1 atomic binding/rewrite + real AuthN UI; H4 focused artifact/fixture source and proof; O1 native OBS adapter. H1 absorbed by A1, H3E removed, H3D transferred to DEV/INFRA. No obsolete transitional build, no duplicate proof. H2 may land independently on current bridge. H4 may prepare a test-only identity fixture against shared me contract, final native proof on exact new artifact. INFRA owns repeatable native Helm release (N then N+1, same owned DB), route exclusivity, rollout and obsolete edge-transition/marker retirement; DEV owns status and tooling. No construction until revised scoped review/readiness and commission. No queue/branch/resource mutations.

## Acceptance matrix

- Source: focused Web tests/typecheck/lint; actual native dev config one rewrite for each allowed origin, invalid/missing/foreign dev config rejects; every non-dev phase has no rewrite even with runtime URL present. Plain native build, release-only manifest zero-rewrite check, no baked URL/secrets, invalid runtime binding unready/no SSR fetch. Verify actual typegen/build and native dev launch. No local production proxy artifact, per-request router or giant raw path matrix.
- Native H4 component (provider-free): exact actual standalone image/nonroot, root/live/ready and headers, valid vs invalid binding, upstream outage, two synthetic cookie identities and no shared cache, 401 vs dependency failure including malformed/redirect/timeout, no credential canary leakage. Release direct `/api/me` 404 and zero upstream, held SSR request completes after SIGTERM to actual PID1, new connections cease, exit within grace without forced kill. Small fixture only; no synthetic game/owner markers or new orchestration framework.
- Joint A1 (API/AuthN with Web/DEV/INFRA): actual local/dev rewrite and Gateway single prefix, two distinct slot backends; `/api` vs `/apix`, ordinary me and OAuth/sign-out protocol, forbidden get-session/retired/unknown/wrong method/unauthenticated/wrong Origin rejected by backend without mutation, representative canonical alias and ambiguous encoded delimiter, forged Host/forwarded/query target cannot select foreign upstream, no retry/hidden get-session. Real backend counters/side-effect witnesses, no auto-follow when evaluating redirects. Internal API health reachable direct, never via browser transports. Actual API body/DB/revocation/privacy negatives owned by API/AuthN, not duplicated in Web. DEV proves real sync and two slots; INFRA real network/route/endpoint withdrawal and image/DB custody. H4 fixture not real OAuth or API proof.
- O1 actual Node-only build/runtime/disabled/approved TLS lane, logs/process metrics and no traces, privacy and bounded shutdown; no unqualified export. No OAuth, Docker/K8s/DB live mutations or provider spend without separate applicable permission. All runtime proof NOT RUN.

## Remaining decisions / review gate

Owner-approved prefix direction and final native dev-phase simplification are settled for author closure. API/INFRA already select direct internal health in reviewed main; DEV/INFRA must reconcile the final no-switch binding offer and coordinated source/activation custody. No extra general design round; targeted independent impact check on the revised candidate. H2 independent of those seams. AuthN/API exact native admission and revocation specimen; actual schema and fixed expiry, no half cutover. Review current callers/manifest and real native config/guard/fixture before readiness. H4 exact retirement caller mapping and safe test runner decision remain planner-held; no duplicated edge harness. OBS accepted package/TLS/runtime exports and explicit termination loss. Independent impact review at exact revised candidate, owner ratification of remaining material contracts, named commission and live permission separate. No new construction begun.
