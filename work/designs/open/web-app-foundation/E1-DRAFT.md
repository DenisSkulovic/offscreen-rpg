# WEB-D01 | E1 native Web host

**Standing:** owner-approved routing simplification conveyed by the coordinator, 2026-12-03. Reconciled proposal at `3de72c87d5312699ae25bd9a6799cc6fd96bd8b0`; no blanket ratification, independent packet readiness, commission or construction. Earlier exact-path/profile design is superseded; [recover it at the inspected revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3de72c87d5312699ae25bd9a6799cc6fd96bd8b0/work/designs/open/web-app-foundation/E1-DRAFT.md). Current source remains unchanged. Local dirty state unobserved.

## Target and exclusions

A small conventional Next.js host: neutral homepage, real sign-in/account, native App Router/error boundaries, standalone output, fixed internal API binding, native rewrites for local/dev only, process health, ordinary Kubernetes deployment and optional shared observability. All product logic and feature UI live in owning packages. No game pages, DB access, fake actors, custom server, router, lifecycle engine, global session store, generic API client or speculative UI/design-system package.

## Decisions and source map

### D1. Native lifecycle

Keep pinned Next 16.3.5 / React 19.3.0, existing `output: 'standalone'`, tracing root, native `next dev` / `next start` locally and release `node server.js` as nonroot PID 1 (Dockerfile.web). No app bootstrap, supervisor, signal hook or drain flag. Kubernetes withdraws terminating endpoints asynchronously; native process handles shutdown. Release build no runtime secrets or API binding. Native termination is proven, not inferred from documentation. Existing auth bridge remains unchanged until one coherent A1 cutover.

### D2. Preserve topology; simplify configuration

Replace `src/server/web-profile.ts` (4794 bytes, `348bd76b`), phase/profile types/codes and three `OFFSCREEN_WEB_*` env names with one `src/config/api-internal-url.ts` small pure validator/resolver. No second env schema or generic config wrapper. `API_INTERNAL_URL` is an ordinary trusted deployment input, not a browser input. Select exactly these existing-topology origins:

| Invocation | API_INTERNAL_URL | WEB_API_REWRITES (config/build only) | Baked marker WEB_REWRITE_ORIGIN |
| --- | --- | --- | --- |
| Host dev / local build / local start | `http://127.0.0.1:3001` | `1` | `http://127.0.0.1:3001` |
| Slot `next dev` | `http://game-api:3001` | `1` | `http://game-api:3001` |
| Release build | absent | `0` | `none` |
| Release standalone runtime | `http://game-api:3001` | not consumed | `none` (compiled) |

Use native same-namespace Service DNS `game-api` (Web and API share their authorized dev namespace or lab-edge). DEV/INFRA must render these exact inputs, prove same-namespace resolution, workload and port-forward custody, foreign Service/network isolation, and no externally supplied override. Do not rely on cookie prefixes or DNS alone as an adversarial security boundary. No fully qualified foreign namespace, arbitrary host, path, userinfo, query, fragment, custom port, HTTPS downgrade, caller header or fallback. Validate by literal equality with the two allowed origins; no URL parsing layer needed for these two constants. If future topology needs another origin, design it then. Keep `OFFSCREEN_DEV_SLOT` only where shared dev tooling genuinely needs it, not in Web configuration.

Config-time selection: use Next's native phase constants. Dev accepts only switch `1` with either allowed origin. Production build with `1` accepts only loopback; with `0` requires no `API_INTERNAL_URL`; reject missing/other switch or invalid combination with sanitized fixed error. Supported local `next start` requires switch `1` and loopback; local start command runs independent local artifact guard before native start and binds loopback. `next typegen` uses same local env as current typegen (verify native phase). Release uses generated standalone, never `next start`; no runtime reevaluation of rewrites. Preserve `agentRules:false`, `allowedDevOrigins:['127.0.0.1']`, `poweredByHeader:false`, native standalone/tracing settings. Do not include API_INTERNAL_URL or secrets in Next `env`; embed only `WEB_REWRITE_ORIGIN` as nonsecret build witness (`none` or exact fixed local/dev origin). The ordinary server binding resolver returns the runtime origin if valid and equal to compiled rewrite origin, or for marker `none` exactly `http://game-api:3001`; otherwise null. Missing/invalid runtime binding -> readiness 503 and no SSR upstream. No dynamic rewrite selection or per-request config admission.

Important boundary: native rewrites are baked, so readiness failure does not disable a mislaunched local artifact's existing rewrite. Only supported local commands and release image are admitted; local artifact's baked upstream is loopback, dev config and origin fixed at startup, release manifest has zero rewrites. DEV/INFRA prohibit exposing local builds as release, validate the artifact and runtime injection; invalid release binding remains unready and SSR fails closed. Do not claim per-request refusal for an unsupported mislaunch; no Proxy added to compensate. Recheck real pinned Next `next start`, typegen, serialized standalone marker and invalid-input behavior; if supported launch paths cannot enforce selected contract, return exact witness to planner before source join. No custom boot process.

### D3. Request admission and release edge parity

One native Next rewrite for switch `1` (no separate `/api` root rule: `:path*` is zero or more segments):

```ts
rewrites: async () => ({
  beforeFiles: [],
  afterFiles: [{ source: '/api/:path*', destination: `${origin}/api/:path*` }],
  fallback: [],
})
```

Release config omits rewrites entirely. INFRA owns one native `PathPrefix: /api` route to game-api:3001 and `/` to game-web:3000. No method/endpoint list in Next or Gateway, no custom forwarding, no strip-prefix, no release API rewrite. `/api` and unknown paths may reach API and be refused there; `/apix` is not API. Reserve the `/api` tree in Web (no route/public asset there); direct release-Web API requests get native 404, no upstream. API exclusively owns actual operations and full method, Origin, body, identity, authorization, rate and canonicalization policy. AUTHN owns OAuth state, sessions and revocation. Same-operation native canonicalization is acceptable with identical effective security enforcement; a redirect itself executes no operation, follow-up separately admitted. Ambiguous/split-view/encoded delimiter inputs must not cause a different operation or evade API enforcement. No raw-wire equality promise, trusted original-path header, duplicate method checks or giant normalization matrix. Preserve native status/body/cookies/Location/query/method/Origin; no mutation retry or caller-selected destination. Wrong methods/unknown/forbidden SDK operations may reach API but must execute no operation. First real product route under `/api/v1` is admitted by API alone; no Web route-list edits.

API/INFRA must move operational health outside `/api` (proposed native `/healthz/live`, `/healthz/ready`, API global prefix exclusion) or supply an equally simple real internal-only boundary. Direct API probes use internal Service/Pod; no public health via native rewrite or Gateway, no Web denylist to compensate. API owns exact route and direct reachability; coordinate actual dev/status/probe callers. Current API draft still uses `/api/health/*` and exact forwarding; this owner direction supersedes that transport proposal, not API's security policy. Do not broaden while legacy Better Auth wildcard/health/retired routes remain active. Final A1 only, no H3E transitional stage or new legacy release. API/WEB/AUTHN/INFRA/DEV agree one compatible source and activation candidate before changing prefix. Legacy bridge remains on existing topology until fenced/cutover; no mixed deployments.

Delete `apps/web/proxy.ts` (2165 bytes), `src/server/proxy-admission.test.ts`, rawPathname/safeSegment/admittedApiPath, duplicate Sets/family tuple, old web-profile.ts and its obsolete tests. Replace with focused config tests, native rewrite/HTTP witnesses, and tiny artifact guard in existing `infra/images/release/verify-production-rewrite.mjs` (+ tests): verify parsed `routes-manifest.json` and `required-server-files.json` contain exact marker, local one literal loopback afterFiles rule with no before/fallback, release marker `none`, zero rewrites all phases and no baked internal URL/env. Retain safe malformed manifest refusal, reject extra rewrite, arbitrary origin or wrong mode. Keep existing guard CLI names `local-compat`/`release-edge` for existing callers until coordinated edit; they describe artifact checks only, no app profiles. Normalize actual native array/phase manifest shape only. No API family inventory, decoder, route generator, duplicate witness registry. INFRA owns Dockerfile/build invocation and consumes guard; DEV owns local/development launch and shared tooling. A1 owns Web config/scripts and guard contract/tests; one writer for shared infra paths. Retire active old marker checks/callers with owning designs, never silently weaken artifact validation.

References: [Next rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites), [standalone](https://nextjs.org/docs/app/api-reference/config/next-config-js/output), [Gateway HTTPRoute](https://gateway-api.sigs.k8s.io/api-types/httproute/). Docs support native mechanisms, not installed behavior.

### D4. Probes and termination

Keep existing dynamic no-store `/healthz/live` 200 `{status:'live'}` independent of config and dependencies, `/healthz/ready` 200 `{status:'ready'}` or 503 `{status:'unready'}` based only on D2 binding. No third startup endpoint, DB/API/Temporal/telemetry check or mutable drain state. API outage keeps public Web healthy and private lookup unavailable. INFRA owns Helm: initial proposed startup live 5s/2s, threshold 24 dev/12 release; liveness live 10s/2s/3; readiness ready 5s/2s/2, 30s grace, no default preStop delay; no resource increases. These are proposed budgets, not measured durations; DEV/INFRA prove cold compile, HMR and actual pod termination; tune only from evidence. DEV owns `dev-status.mjs` host and pod smoke `/` exact 200 without redirects + `/healthz/ready` exact 200, preserve selected-pod/image/slot and separate API readiness. No Web edits to Helm, dev-status or shared tooling except coordinated first package activation interface work in A1. Native endpoint withdrawal, in-flight completion and exit within 30s without forced kill; Web need not synthesize 503 while closing. H4 owns component artifact witness, INFRA/DEV own their actual topology proofs.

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
  next.config.ts                     # one local/dev rewrite, release none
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

[Construction register](../../../changes/open/web-app-foundation/README.md) is sole execution graph. H2 independent neutral host; A1 atomic binding/rewrite + real AuthN UI; H4 focused artifact/fixture source and proof; O1 native OBS adapter. H1 absorbed by A1, H3E removed, H3D transferred to DEV/INFRA. No obsolete transitional build, no duplicate proof. H2 may land independently on current bridge. H4 may prepare a test-only identity fixture against shared me contract, final native proof on exact new artifact. INFRA owns fresh create-only release, route exclusivity, rollout and obsolete edge-transition/marker retirement; DEV owns status and tooling. No construction until revised scoped review/readiness and commission. No queue/branch/resource mutations.

## Acceptance matrix

- Source: focused Web tests/typecheck/lint, native local build and one-rewrite manifest guard, release build no baked URL and zero rewrites; invalid/missing/foreign config rejects, marker mismatch unready/no SSR fetch; test actual supported launch path, not unsupported local artifact mislaunch. No per-request router or giant raw path matrix.
- Native H4 component (provider-free): exact actual standalone image/nonroot, root/live/ready and headers, valid vs invalid binding, upstream outage, two synthetic cookie identities and no shared cache, 401 vs dependency failure including malformed/redirect/timeout, no credential canary leakage. Release direct `/api/me` 404 and zero upstream, held SSR request completes after SIGTERM to actual PID1, new connections cease, exit within grace without forced kill. Small fixture only; no synthetic game/owner markers or new orchestration framework.
- Joint A1 (API/AuthN with Web/DEV/INFRA): actual local/dev rewrite and Gateway single prefix, two distinct slot backends; `/api` vs `/apix`, ordinary me and OAuth/sign-out protocol, forbidden get-session/retired/unknown/wrong method/unauthenticated/wrong Origin rejected by backend without mutation, representative canonical alias and ambiguous encoded delimiter, forged Host/forwarded/query target cannot select foreign upstream, no retry/hidden get-session. Real backend counters/side-effect witnesses, no auto-follow when evaluating redirects. Internal API health reachable direct, never via browser transports. Actual API body/DB/revocation/privacy negatives owned by API/AuthN, not duplicated in Web. DEV proves real sync and two slots; INFRA real network/route/endpoint withdrawal and image/DB custody. H4 fixture not real OAuth or API proof.
- O1 actual Node-only build/runtime/disabled/approved TLS lane, logs/process metrics and no traces, privacy and bounded shutdown; no unqualified export. No OAuth, Docker/K8s/DB live mutations or provider spend without separate applicable permission. All runtime proof NOT RUN.

## Remaining decisions / review gate

Owner-approved prefix direction is settled. API/INFRA/DEV must acknowledge health move, same-namespace binding, deployment and source join custody. AuthN/API exact native admission and revocation specimen; actual schema and fixed expiry, no half cutover. Review current callers/manifest and real native config/guard/fixture before readiness. H4 exact retirement caller mapping and safe test runner decision remain planner-held; no duplicated edge harness. OBS accepted package/TLS/runtime exports and explicit termination loss. Independent impact review at exact revised candidate, owner ratification of remaining material contracts, named commission and live permission separate. No new construction begun.
