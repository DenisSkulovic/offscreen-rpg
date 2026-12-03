# AUTHN-D01 | E1 authentication capability

**Standing:** consolidated simplicity-review proposal, 2026-12-03. Not frozen, ratified, Ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, inspected `main` `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`. Binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md). No source, dependency, DB, secret, live provider or deployment change authorized. Primary qualification target is an owned fresh disposable dev/release-shaped lab, not a public release or occupied migration.

This revision replaces the accumulated working text, retaining section anchors for counterpart links. Earlier rationale is recoverable from [iteration 05](https://github.com/DenisSkulovic/offscreen-rpg/blob/9d0ef372dd8932da86b7cc40b14de5ba806c38b9/work/designs/open/authn/E1-DRAFT.md). Coordinator supports the fundamental architecture and clean replacement; requested a targeted simplicity review, not another design or construction. The decisions below are author proposals, not owner approval.

## 1. Outcome and non-goals

Sign in with GitHub, create or find one local identity, receive a database-backed cookie session, access `/account` and authenticated API operations, sign out with authoritative current-session revocation. Invalid/expired/revoked sessions cannot authenticate. Better Auth implements credential lifecycle. No passwords, invites, extra providers, account linking, MFA, passkeys, service/terminal login, token issuance, account management, role/permission system, Redis session cache, custom crypto, or separate authentication service. Product profile and permissions are separate capabilities.

## 2. Standard architecture

```text
Browser -> same-origin Next pages; native auth client -> /api/auth/{selected routes}
        -> /api/me (or actual future protected API operation)
Next SSR -> fixed internal API URL + cookie only -> /api/me
Nest API -> @offscreen/authn -> native Better Auth + Drizzle -> PostgreSQL
         -> one bootstrap-owned @offscreen/db pool
         -> native GitHub OAuth via Better Auth
Worker   -> no user-auth instance, OAuth credentials or session replay
```

One configured auth instance per API process; compatible configuration, secret and database shared by replicas of the same deployment. Apps compose; AuthN owns authentication; AuthZ and domain operations own permissions. API/Web host milestones may progress independently with current bridge unchanged; the actual A1 replacement is one coherent integration, never a permanent dual stack. No extra DB pool or auth service.

## 3. Package anatomy (proposed, create only real files)

```text
packages/platform/authn/           @offscreen/authn
  package.json, tsconfig.json, README.md
  src/
    index.ts                       explicit server exports
    auth.ts                        native factory and narrow policy hook
    config.ts                      Zod env reader, AuthConfig
    session.ts                     verified actor/result, native session call
    schemas.ts                     browser-safe current-user DTO
    db/tables.ts                   native generated/reviewed schema
  scripts/auth.generate.ts         offline CLI config
  test/                            focused SDK and PostgreSQL evidence

packages/web/authn/                @offscreen/authn-web (WEB-D01 owns)
  package.json, tsconfig.json, README.md
  src/index.ts
  src/auth-client.ts               native better-auth/react, same-origin
  src/components/                  sign-in, account and sign-out UI only
  test/                            actual UI behavior
```

No `actor.ts`, `queries.ts`, repository/interface/implementation pair, adapters folder or auth framework without real need. Six server source files. A separate policy file only if actual code becomes difficult to read; no preselected helper layers. `packages/web/authn` is the physical path, not `packages/web/authn-web`. WEB owns exact UI leaf names/placement and first web-family activation. App retains thin page mounts and Next-specific trusted SSR access, not an auth state store.

### Public surface

```ts
// @offscreen/authn (server)
createAuth(db: NodePgDatabase, config: AuthConfig): Auth
readAuthConfig(env: Record<string, string | undefined>): AuthConfig
resolveSession(auth: Auth, headers: Headers): Promise<SessionResolution>
// Auth is inferred from createAuth; AuthConfig from validation.
type AuthenticatedUser = { userId: string };
type SessionResolution =
  | { status: 'authenticated'; actor: AuthenticatedUser; user: CurrentUser }
  | { status: 'unauthenticated' }
  | { status: 'unavailable' };
// @offscreen/authn/schemas (Zod only)
// currentUserSchema, type CurrentUser = { id: string; name: string; email: string }
// @offscreen/authn/db: five named tables + three native relations.
```

Signatures are selected proposals, not compiled. `NodePgDatabase` is the native Drizzle PostgreSQL handle type (confirm exact generic at installed 0.45.2), not a new interface or `Database` wrapper. Root named exports: `createAuth`, `readAuthConfig`, `resolveSession`, types `Auth`, `AuthConfig`, `AuthenticatedUser`, `SessionResolution`. `./schemas` exports strict `currentUserSchema` and inferred `CurrentUser` (nonempty id; name/email strings); `./db` directly exposes `user`, `account`, `session`, `verification`, `rateLimit`, `userRelations`, `accountRelations`, `sessionRelations`. No new public auth-options, hook, query, token or low-level credential operation exports. Only schema entry is browser-safe; DB entry imports schema declarations only, no runtime auth or pool creation. Web package exports real `SignInScreen`, `AccountScreen` and `SignOutButton` if used by the app shell; its native client is private.

Dependencies: server `better-auth@1.7.29`, `@better-auth/drizzle-adapter@1.7.29`, `drizzle-orm@0.45.2`, existing `zod@4.6.5`; `auth@1.7.29` CLI dev-only and ordinary repo config/TypeScript/types. API depends on `@offscreen/authn`, existing `@offscreen/db`, matching `better-auth` for native Node mount. No direct API `better-call` dependency or AuthN dependency on inherited managed DB APIs. Web UI uses matching Better Auth browser entry, React and the browser-safe schema, existing shared styling only as needed. API/Web remove old direct SDK/Drizzle/pg/CLI edges only where no actual caller remains. Exact installed version closure and compatible Drizzle types are proof gates, not assumed resolved.

## 4. Identity and HTTP seam

| Method and path | Behavior |
| --- | --- |
| POST `/api/auth/sign-in/social` | Native GitHub authorization initiation; exact same-origin JSON POST, no caller-chosen extra scopes/credentials. Native redirect URL/status/cookies. |
| GET `/api/auth/callback/github` | Native GitHub callback/state/PKCE; no required Origin on cross-site navigation, no body. |
| POST `/api/auth/sign-out` | Native sign-out response and cookie removal only after confirmed current-session revocation or no valid session. Exact Origin. |
| GET `/api/me` | Nest guard, one verified read, 200 exact `{id,name,email}`; 401 missing/invalid/expired/revoked; 503 known native storage/unavailability failure; unexpected sanitized 500. |

No public native `get-session`, provider-token, account mutation, password, session-management or generic wildcard routes. Native get-session output includes a session token; do not expose it to JS to simplify client integration. Refuse wrong methods (including HEAD callback), unknown paths, alias/encoded variants; exact route admission is separate from authentication/authorization. Sensitive auth and `/api/me` responses, including errors and redirects, no-store; no permissive credentialed CORS.

Use `auth.api.getSession({headers, query:{disableCookieCache:true, disableRefresh:true}})` once per trusted boundary; API builds Headers from cookie only. Map native null to unauthenticated, typed APIError INTERNAL_SERVER_ERROR / FAILED_TO_GET_SESSION to unavailable; no blanket exception-to-null or exact driver-cause claim. Unexpected outer exceptions/invalid DTO fail closed, sanitized 500. Stable local user.id is authority, not email, GitHub handle, caller headers or JSON. AuthZ gets minimal verified `{userId}`; domain still enforces permissions. Workers receive admitted durable operation identity and trusted infrastructure authority, never cookies or provider tokens. No fabricated actor or current-session assertion in a workflow.

Web native client performs only `signIn.social` and `signOut`, no mounted `useSession`/`getSession` or polling. Explicit same-origin `/api/auth` configuration, avoid environment-derived foreign base. Native client has session-atom mount/refresh machinery; verify no hidden get-session request with selected use (source: [client config](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/client/config.ts), [session atom](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/client/session-atom.ts)). Client sets callback `/account`, error `/sign-in?error=signin`; native default error URL fixed to configured `/sign-in`. Successful sign-out navigates to `/sign-in`; failure is operational/retryable, not fake logout. Never pass raw provider error to UI.

Next SSR uses fixed internal API binding, cookie-only, 10s current proposed deadline including parse, no retries, redirects or cache, exact shared schema. Only 401 redirects outside transport catch; malformed/non-200/outage/timeout surface unavailable. Request-scoped React cache may coalesce page/layout checks; no cross-user cache or authorization via Proxy. `/` neutral; `/sign-in` and `/account` real; no placeholder story callback. Web owns page/rendering decisions, not credential verification.

## 5. Initial policy proposal

| Concern | Proposal |
| --- | --- |
| Provider | GitHub only, native default `read:user`, `user:email`; no extra scopes. |
| Registration | Ordinary first successful permitted GitHub login provisions local user; no invite/allowlist or separate signup service. Owner confirms before live exposure; private fixtures first. Native provider `disableSignUp` if policy later requires closed registration, not a custom policy engine. |
| Session | Fixed 7 days, `disableSessionRefresh: true`, no cookie cache or secondary storage; re-login rather than SSR renewal machinery. |
| Cookie | Native signed opaque session cookie, HttpOnly, SameSite=Lax, Path=/, host-only, Secure on HTTPS; no account cookie. |
| Identity | Local text user ID; GitHub provider/account ID uniquely identifies external subject; native email uniqueness, no automatic linking. Unverified contact email not an authorization or recovery credential. |
| Secrets | High-entropy secret, API-only GitHub credentials, provisioned outside code; preserve env names `APP_ORIGIN`, `BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, optional `BETTER_AUTH_COOKIE_PREFIX` (required exact slot binding in slots). No provider/duration/limiter env knobs without a real need. |
| Rate limit | Native shared PostgreSQL, 60 requests/60s default, native sign-in 3/10s rule. No other limiter in AuthN. |

Validate canonical configured origin once (HTTPS except explicitly owned loopback/HTTP lab), no paths/credentials/wildcards; finite sanitized errors, never echo env values. Secret min32 characters is validation not entropy proof. `basePath:'/api/auth'`, explicit `baseURL`, `trustedOrigins:[origin]`, password disabled, `account.accountLinking.enabled:false`, `account.encryptOAuthTokens:true`, `session.expiresIn:604800`, refresh/cache disabled, no plugins. Preserve native state/CSRF, SDK default cookie construction with explicit secure policy; no domain-wide cookies or dynamic trusted origin. Never expose retained provider tokens. Same secret/prefix across replicas, distinct independently scoped secrets/prefixes per dev slot. Cookies ignore ports: slot prefix isolates names, not confidentiality; private loopback workloads trusted, hostile deployments need distinct hostnames.

## 5a. Native SDK contract and exposed surface (iteration 02)

### Two narrow policy checks, not a custom auth subsystem

The selected SDK version is still 1.7.29 (official Express docs identify this version; tagged source inspected). Earlier security advisory rationale remains in iteration 05 history; this is not a complete dependency-security audit. GitHub provider uses profile ID, adds caller `scopes` to native defaults, accepts additional authorization parameters. Configure only GitHub; keep one native `hooks.before` (`createAuthMiddleware`) in `auth.ts` for `/sign-in/social`: refuse extra scopes, `additionalParams`, `idToken`, `additionalData` and unnecessary caller-selected provider/redirect variants; accept ordinary SDK call with provider github and fixed callback/error destinations, no distinct new-user destination. Native validates OAuth state, PKCE and trusted callbacks. GitHub profile may have missing/unverified email; rely on native missing-email failure and do not claim verified email when native flag is false. Distinct GitHub identity with the same email must never silently log in as/link existing user.

### Sign-out correctness: one real SDK shortfall

Native `signOut` at the tag catches both DB session-read and delete errors, deletes cookies and can report success. It cannot alone satisfy authoritative revocation. A cookie-only logout, post-response check, database delete hook (error still swallowed), all-device revoke or raw SQL would either weaken the guarantee or add the wrong mechanism. Use the same native before hook for `/sign-out`: after ordinary exact-Origin admission and native origin middleware, call private native getSession with strict no-cache/no-refresh options; if session exists, call `auth.api.revokeSession({headers,body:{token:session.session.token}})` using verified server-side token, not request-body token. Native revoke checks ownership, attempts delete, rereads row, returns status:false if remaining, can clear current cookie. Only confirmed status:true or no valid session permits native signOut to run and perform its standard browser response/cookie clearing. No extra custom route, no direct adapter/SQL calls, no duplicate session repository or all-session logout. `getSession` and `revokeSession` paths do not match sign-out hook. The native sensitive-session middleware can collapse lookup failure to unauthorized; any such rejection/false/throw fails closed and is an operational retryable logout failure, not success. Do not copy nested cookie headers on failed revoke. Concurrent deletion can produce a refusal; retry resolves absent session. Already admitted domain work is not cancelled by logout.

This is the smallest source-supported *candidate* found, not executed or frozen. Prove real hook context, nested direct API error/header behavior, no premature cookie clearing or recursion, exact Origin before mutation, actual PostgreSQL deletion/failure and replay across replicas, no effect on a different session. If the selected SDK's plain signOut is fixed in a supported stable upgrade with this guarantee, remove the hook rather than retain it. If this candidate fails, return with evidence to choose a supported minimal native operation; do not silently implement custom revocation. Actual GitHub logout is not promised.

Source witnesses: [native signOut](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/routes/sign-out.ts), [session/revoke](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/routes/session.ts), [dispatch](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/dispatch.ts), [origin middleware](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/middlewares/origin-check.ts), [router](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/index.ts), [GitHub](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/core/src/social-providers/github.ts), [sign-in](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/routes/sign-in.ts). Native getSession calls the authoritative adapter and maps failed lookup to typed SDK failure; do not substitute `getSessionFromCtx` which catches failures as null.

## 6. Database and runtime ownership (iteration 03)

AuthN needs **only** the native Drizzle PostgreSQL handle and ordinary native transactions. `createAuth(db,config)` calls `drizzleAdapter(db,{provider:'pg',schema,transaction:true})`. Existing DB foundation exposes `database.db = drizzle(pool)`; API passes that handle. Foundation renewal may remove/change all managed admission, retry, telemetry or transaction APIs without changing AuthN's contract. No dependency on `withClient`, foundation transaction policy or telemetry snapshot. No separate pool, SQL outside SDK, wrapper adapter or holding a checked-out connection across OAuth calls. Native `transaction:true` is important: default false; tagged `createOAuthUser` groups user/account creation using adapter transaction. Do not claim provider exchange and session creation share that transaction. Native direct Drizzle query path (no experimental relational joins requirement) uses explicit schema. Prove rollback after second write failure and duplicate/concurrent provider uniqueness.

Package owns `db/tables.ts`, the SDK owns all queries. Ordinary other package queries live in `db/queries.ts` or alongside transaction-owning feature, not generic repositories. AuthN creates no query file now. Shared DB foundation owns pool/config/connectivity/lifecycle and ordered migrations; static `tools/db-migrations` registry imports schema owners (no runtime auth). Cross-package FK references may import legitimate schema through `./db`, not write another owner's tables. No cycle.

| Existing table | Invariants to retain |
| --- | --- |
| `user` | Text PK, unique required email |
| `account` | User FK/index; unique `(provider_id,account_id)` |
| `session` | User FK/index; unique token; expiry |
| `verification` | Identifier index; expiry |
| `rate_limit` | Unique key, bigint last-request |

Use native Better Auth CLI package-local offline schema config sharing schema-affecting runtime options. Tagged CLI supports `--adapter drizzle --dialect postgresql` mock adapter; generate scratch, review output incl provider/account unique index even if absent, no real pool/provider. Drizzle Kit alone produces reviewed SQL. Retain `0000_initial.sql`, journal/snapshot and existing physical schema where compatible, compare generated declarations and run registry `check:history`, `check:schema`, `test`; expected no DDL for ownership move. If an SDK-required difference exists, review minimal forward migration under DB owner; never rewrite applied history or reset data to conceal it. Fresh disposable qualification first; no occupied DB required. Runtime/migration roles remain distinct; public release role/capacity qualification is separate.

Current DB defaults (observed, not design dependency): 5 pool connections, 5s connection timeout, 10s SQL/idle transaction timeouts; raw Drizzle bypasses managed queue. API/DB owner selects finite shared pool, acquisition/statement bounds, readiness and actual drain/close. Managed mechanisms are not assumed or prescribed by AuthN. Neither pool size nor statement timeout alone bounds requests. No retry loop on unknown outcomes.

References: [Drizzle adapter](https://better-auth.com/docs/adapters/drizzle), [tagged adapter](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/drizzle-adapter/src/drizzle-adapter.ts), [native OAuth transaction](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/db/internal-adapter.ts), [native table definitions](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/core/src/db/get-tables.ts), [CLI generate](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/cli/src/commands/generate.ts), [Drizzle migrations](https://orm.drizzle.team/docs/migrations).

## 6a. HTTP security, ingress and abuse admission (iteration 04)

### 6a.1 Native Express integration, simplified in iteration 06

**Replace iteration 04's direct `better-call/node` adaptation and route-scoped text parser.** Official [Better Auth Express guide](https://better-auth.com/docs/integrations/express) uses `toNodeHandler(auth)` before ordinary parsers; it warns about consumed streams. At pinned Better Auth 1.7.29, its [Node integration](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/integrations/node.ts) delegates to better-call 1.4.6 (tag workspace pin). [Exact adapter source](https://github.com/better-auth/better-call/blob/v1.4.6/packages/better-call/src/adapters/node/request.ts) handles an already-consumed parsed Express body by serializing it; upstream [Express tests](https://github.com/better-auth/better-call/blob/v1.4.6/packages/better-call/src/adapters/node/express.integration.test.ts) exercise `bodyParser.json()` before `toNodeHandler`. Selected auth POSTs are JSON, GET callback has no body; no signature over raw JSON bytes. Thus ordinary Express JSON is a smaller candidate for these exact routes, not a general rule for every Better Auth route.

API uses its existing native bounded JSON middleware (`express.json({limit:'64kb',inflate:false})` or equivalent Nest/Express host setup) once, before the two admitted auth POST routes. Reuse the same configuration/instance as ordinary JSON handling where safe; no auth-specific text parser or second stream reader. Before parser, require allowed method/exact raw path and exact Origin, reject unsupported media/encoding on body-bearing POST (JSON UTF-8 only; allow bodyless sign-out), reject callback GET/HEAD bodies and HEAD method. Do not let unsupported content type skip parser and fall through to unbounded SDK raw stream. Reject over-limit declared and chunked input with sanitized 413 before SDK, malformed JSON 400, unsupported media/encoding 415. Standard Express error boundary, never log parser body/errors. Use native `toNodeHandler(auth)` on the three exact routes; Express default case/trailing slash/HEAD behavior must not broaden them. No public catch-all, custom router or new dependency. Native HTTP SDK retains its own response/redirect/cookie semantics, not wrapped in app DTO.

`toNodeHandler` [underlying implementation](https://github.com/better-auth/better-call/blob/v1.4.6/packages/better-call/src/adapters/node/index.ts) derives Request base from `Host`/`:authority` and `x-forwarded-proto`, and passes no bodySizeLimit. Before invocation API normalizes only the native auth request's transport URL inputs to the already validated `APP_ORIGIN` (set host to configured URL.host, forwarded proto to configured protocol without colon; remove inbound :authority alternative, no caller forwarded-host/base selection). Preserve actual Origin/cookie/body/query, exact path/method, and independent authoritative IP. This small existing-middleware operation avoids custom request conversion. Fixed Better Auth `baseURL` remains explicit. Do not change global request host semantics or trust arbitrary forwarded values. Validate installed behavior including parser consumed stream, serialized-body Content-Length mismatch, empty sign-out, native cookies/errors and abort. `setResponse` underlying code can emit raw header-set failure text: test real admitted SDK responses/error paths and privacy before activation; no blind claim that native integration sanitizes every failure. If actual native path cannot satisfy bounded body/origin/response requirements, return with exact failed specimen; iteration 04 low-level adapter is an evaluated fallback, not an additional dependency to install speculatively.

### 6a.2 Origin, edge and IP trust

Exact browser POST Origin, even first login with no cookie; refuse missing/null/foreign/duplicate/malformed origin before SDK. Native origin/CSRF/state/PKCE remains enabled. GET GitHub callback intentional cross-site exception. No permissive CORS; no raw callback URL/query logging, no-referrer on callback where compatible. Native secure cookie and slot policy in section 5.

API overwrites/removes inbound `x-offscreen-client-ip`; SDK reads only that source (tracking enabled; native IPv6 /64). Private local/dev and HTTP lab use validated socket peer (shared proxy bucket acceptable), ignore forwarded client IP; no fabricated loopback fallback. If missing, native shared per-path bucket (dev/test may normalize loopback). Public HTTPS requires verified Traefik ingress peer/network custody, sanitized single-value XFF with current no-trusted-upstream topology or Express scoped proxy trust for an explicitly proven chain. No trust-all, guessed hop count, entire pod CIDR or arbitrary header. Direct/unknown peers cannot supply attribution. ClusterIP alone is not isolation. API/infra own effective enforcement and real address preservation; public activation blocked until proven. Existing Gateway is disposable HTTP lab; Traefik disables insecure forwarded-header trust. WEB owns local/dev Next rewrites and exact method/path admission, release zero rewrites and Gateway route parity. No new listener or CRD provider selected here. Direct Next release `/api` refuses. SSR calls `/api/me` from trusted Web, not a public proxy.

### 6a.3 Rate limits and capacity

Native `{enabled:true,storage:'database',window:60,max:60}` shared across replicas. Native special sign-in 3/10s; callback/sign-out use general 60/60s, per normalized IP + path (native last-request/window semantics, not a fixed-window promise). Tagged [rate limiter](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/better-auth/src/api/rate-limiter/index.ts) uses unique-key create and guarded atomic increments/rollover; missing IP fallback bucket; storage errors surface; best-effort cleanup is not arbitrary-cardinality bound. Prove cold key, concurrent replica contention, rollover, Retry-After/429, distinct IPs, missing/spoofed IP and DB failure. Direct server `/api/me` is not covered by SDK router limiter. No Redis, custom limiter, auth semaphore, queue, retry or per-auth pool.

API-D01 owns general bounded non-operational in-flight request admission, receive/body/headers limits and shutdown (current proposal 16 KiB headers, 10s header / 15s receive). Previous 10-active-per-pod suggestion is illustrative only, not a selected AuthN setting. API/DB select real cap/overload 503 policy and preserve health capacity, track work until actual handler/guard/DB/provider settlement, not response disconnect; reconcile rollout overlap. Native provider uses network calls without an explicit per-GitHub-request timeout in the inspected source; do not invent SDK config or claim receive timeouts cancel provider I/O. Prove slow provider behavior, supported host/network deadlines and actual drain before affected activation. If no supported bounded solution, report blocked with evidence; no global fetch monkeypatch or custom provider implementation by reflex. Public DDoS/ingress capacity stays API/infra, not AuthN.

### 6a.4 Observability

Accept [OBS counterpart](FROM-OBS-D01-CHATGPT.md): no auth-specific SDK/logger, normal bounded operation/outcome diagnostics only. Disable raw native logger (`logger.disabled:true`) or proven safe native sink; global core logger resolves current endpoint context where present ([source](https://github.com/better-auth/better-auth/blob/v1.7.29/packages/core/src/env/logger.ts)), so verify provider failure paths rather than assuming instance option covers all stdout. No cookie/token/Authorization/code/state/raw callback URL/query/provider payload/user/email/IP/body in logs, traces or metric labels. OBS owns instrumentation and pre-fan-out privacy; API owns route mapping. Prove sentinel absence in local output and decoded pre-collector telemetry. No collector-only redaction claim.

## 7. Physical transition and proof

### 7a. Clean replacement and dependency closure (iteration 05)

One coordinated A1 candidate after API/Web host dependency release, no competing app changes:

| Owner | Disposition |
| --- | --- |
| AUTHN | Create one server leaf; retire `packages/platform/identity-interface` and `identity-persistence` including obsolete terminal-auth code/tests after zero active references. |
| API | Replace `modules/auth/{auth,config,identity}.ts` and `auth.generate.ts`; remove old `./auth`, `./auth-config` exports/script after callers rebound. Keep thin `auth.module.ts`, guard, controller and host mount; bind native handle/instance in composition. |
| WEB | Replace `src/lib/auth-client.ts`, app-local sign-in/out buttons, real screens. Preserve only Next access, fixed server binding, shell and page mounts; remove dead gameplay nav/callback by Web owner. |
| DB tooling | `tools/db-migrations/src/registry/auth.ts`, manifest, schema-identity tests and README import `@offscreen/authn/db` directly; five tables/three relations; no terminal schema or duplicate registration. |
| Other consumers | Observed `domain/story-persistence` six schema imports (`campaign,drafts,generations,launch,stories,storyteller/policy`) and `platform/lab-support/src/persistence/schema.ts` reference old user table. If surviving owners have not retired them, rebind only manifest and schema imports to new `./db`; never register/reactivate demolished tables or seize another owner's redesign. |

Iteration 05 inspected 26 workspace manifests and full tree; indexed GitHub code search incomplete. Construction must use exact target `git grep`/tracked dependency and closure census (including lockfile, app exports, scripts, docs, test fixtures). `tools/api-integration` imports old app auth/config and identity schema; rebind focused tests, retire obsolete active runner entries (`focused-integration.mjs`, old d08/edge/qualification tests) only with owning designers and actual caller census. Preserve useful negatives (`auth-me-http`, forged actor, retired paths, outage, no fake identity); replace obsolete `IdentityService` mocks, don't claim mocks prove PostgreSQL. WEB owns first web-family activation `pnpm-workspace`, affected classifier, wiki, lint, image/dev sync and closure proofs; don't duplicate shared edits. Update active package/technical/DB docs; preserve historical receipts. Fresh candidate must build and preserve dependency direction, browser/worker safety, image and migration closure.

Fresh owned disposable DB and provider-free qualification is primary. Preserve user/account IDs, native provider identity uniqueness, existing compatible physical schema and encryption secret in source design. No compatibility shim, mixed old/new live policy, or occupied migration machinery in E1. If an occupied deployment later needs cutover, recommend separate authorized maintenance with deliberate re-login/in-progress OAuth invalidation, keep account data/secret (rotating secret may break encrypted credentials). No session/account deletion, migration or occupied qualification implied; exact custody, quiescence and compatibility review at that actual operation. No reset merely to prove this post-demolition design.

### Focused proof, not another framework

First small provider-free specimen on installed pinned dependencies: exact native `toNodeHandler` after ordinary bounded JSON with actual SDK `signIn.social` client, fixed origin headers, real callback path, malformed/oversize/chunked/unsupported/aborted body, wrong method/path, spoofed Host/proto/Origin and native cookies. Verify normal sign-out (including bodyless), native hook ordering, no hidden client get-session and no provider/DB call after rejected input. No external GitHub calls. Use existing disposable fixture/test location or isolated temporary workspace; no fake implementation or new generalized harness. If any transport edge fails, resolve before choosing fallback. Second focused specimen: real PostgreSQL, seeded valid/tampered/expired/revoked session and typed failure, current-session revoke/readback under forced deletion failure and replay at another instance; another session unaffected; native OAuth fixture verifies first-login atomicity and provider identity; scope/extra param refusal. Test exact generated schema and shared limiter, then real Next `/sign-in`/`/account`/logout and 401 vs 503, no shared cache, dev slot separation, actual bounded admission/drain and pre-fan-out secret sentinel. Existing role/route/closure checks as appropriate. Actual GitHub OAuth and public HTTPS exposure are separately authorized and not implied by provider-free simulation.

Evidence limit: tagged sources and upstream Express JSON integration tests were read, not executed. This environment has no express/better-auth/better-call/drizzle-orm installed; isolated npm registry probe failed EAI_AGAIN. No executable SDK/DB/browser specimen run; do not claim installed-version compatibility or qualification. Source/adapter tests establish a concrete smaller candidate; exact installed behavior remains a gate. Source-only design, no construction authorized.

## 8. Before freeze (remaining material decisions)

1. Owner confirms fixed seven-day expiry, ordinary first-login registration and scope of private vs later public exposure. No future invitation/role/config framework selected. Occupied invalidation separately authorized later, not a prerequisite for fresh proof.
2. API-D01 accepts smaller native handler + bounded ordinary JSON seam, fixed origin normalization, shared admission and actual provider deadline/drain/settlement. DB renewal provides native Drizzle handle and generic bounded pool/lifecycle only. Resolve installed specimen findings; no speculative direct adapter fallback.
3. WEB-D01 accepts exact path/method, `/api/me`, cookie/origin, fixed destinations, no hidden get-session, error semantics and one coordinated activation; OBS accepts native safe diagnostics/privacy proof. Public peer custody/role isolation separately gates public release, not private host milestone.
4. Independent design committee follows coherent self-defense and focused material evidence; owner ratification follows actual verdict. No construction/planning commission, no claim of formal review in author context. Keep exact target revalidation for evolving counterparts, not HEAD-equality locks on unrelated parallel work.

## References (conventions, not proof of pinned implementation)

[API expectations](FROM-API-D01-CHATGPT.md), [API HTTP seam](FROM-API-D01-HTTP-CHATGPT.md), [API design](../api-app-foundation/README.md), [Web design](../web-app-foundation/E1-DRAFT.md), [OBS response](FROM-OBS-D01-CHATGPT.md), [AuthZ](../authz/README.md). [Better Auth Express](https://better-auth.com/docs/integrations/express), [GitHub](https://better-auth.com/docs/authentication/github), [session management](https://better-auth.com/docs/concepts/session-management), [rate limit](https://better-auth.com/docs/concepts/rate-limit), [Express JSON](https://expressjs.com/en/5x/api/express/), [Express proxy trust](https://expressjs.com/guide/behind-proxies/). Historical design/source and technical docs are inputs, not evidence that demolished features still run.
