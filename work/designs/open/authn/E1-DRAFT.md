# AUTHN-D01 | E1 authentication capability

**Standing:** working design proposal, 2026-12-03. Not frozen, ratified, ready or commissioned. No source, schema, migrations, secrets, live OAuth or deployment changes authorized. Inspected `main`: `9b6cb23716b5ed74459ee5fa469cdee5eb4362ea` in `DenisSkulovic/offscreen-rpg`. Binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md); legacy source is compatibility evidence, never the design blueprint.

## 1. Outcome and non-goals

Build the smallest complete, conventional authentication capability: a person signs in with GitHub, receives a cookie-backed local session, visits a protected account page, can call authenticated API routes as their verified identity, and signs out. An invalid, expired or revoked session cannot authenticate. Better Auth implements authentication; Offscreen composes it and exposes a narrow verified identity to its own operations. The game has no authentication-specific runtime of its own.

E1 includes native OAuth endpoints, server-side session verification, native sign-out/revocation, a minimal current-user endpoint, real sign-in/account UI via WEB-D01, schema ownership and a coordinated removal of legacy authentication packages. No passwords, other providers, account linking, invitations, MFA, passkeys, service-token/terminal login, OAuth authorization server, JWT issuance, Redis session cache, custom crypto, generic provider abstraction, user-role system, new deployable, or account management UI beyond viewing the authenticated identity/sign-out. Future product profile and permissions are separate concerns. Ordinary native library routes must be reviewed, not assumed absent merely because no screen uses them.

## 2. Standard architecture

```text
Browser -- same public origin --> Next.js page host
        -- /api/auth/* --------> NestJS + Better Auth handler
        -- /api/me ------------> NestJS guard + projection
Next.js server -- fixed internal API URL + session cookie --> /api/me
                                      |
                         @offscreen/authn (server)
                              |             |
                         @offscreen/db    GitHub OAuth
                              |
                           PostgreSQL

Worker: no user authentication server, credentials or session replay.
```

One authority, one configured Better Auth instance per API process; all API replicas share the same logical database, compatible configuration and deployment secret. The library owns OAuth callback/state handling, provider exchange, cookie signing and session creation/validation/revocation. Use its native GitHub provider, Drizzle adapter and Node handler; Nest owns the mounting and guard, not OAuth. Next uses native Better Auth React client over HTTP; no second auth instance, database access or GitHub secret in web. A separate service, custom adapter, identity microframework or SDK wrapper beyond our concrete integration seam has no justification.

The API and web foundation designs can deliver independent host milestones without authentication redesign. Existing authentication is a compatibility bridge until an atomic cutover or coordinated disable; a private route must never become public. This proposal agrees with the [API consumer note](FROM-API-D01-CHATGPT.md) and [WEB-D01 E1 draft](../web-app-foundation/E1-DRAFT.md), with the exact error, edge and package activation seams still subject to convergence. Retain `/api/auth/*` and `GET /api/me`, rather than designing a second wire protocol.

## 3. Package anatomy (proposed, create only real files)

```text
packages/platform/authn/              @offscreen/authn
  package.json, tsconfig.json, README.md
  src/
    index.ts                         explicit server exports
    auth.ts                          createAuth, native Better Auth config
    config.ts                        validated auth config; no process-owned DB
    session.ts                       native verification -> verified actor/user or failure
    actor.ts                         minimal actor type (inline in session.ts if clearer)
    schemas.ts                       browser-safe current-user schema, inferred type
    db/tables.ts                     one authoritative Drizzle auth schema
  scripts/                           offline Better Auth schema generation
  test/                              focused behavior + PostgreSQL integration

packages/web/authn/                  @offscreen/authn-web (WEB-D01 owns UI)
  src/index.ts
  src/auth-client.ts                 better-auth/react
  src/components/                    real sign-in/account/sign-out UI as needed
```

Seven named server production files proposed, not a file quota. No unused folder, interface or generic layers. Public root exports `createAuth`, config parser/type, the session resolver and actor type; `./schemas` is browser-safe (Zod only), `./db` exposes tables to migration tooling and legitimate schema consumers. No client import of server root, no React/Nest/Next dependency inside server authn. Follow existing package build/export conventions. Exact names may be collapsed at freeze if doing so improves readability. `packages/web/authn` is the correct physical path under the binding web-family law, not `packages/web/authn-web`.

## 4. Identity and HTTP seam

Conceptual contracts, not frozen signatures:

```ts
type AuthenticatedUser = { userId: string };
// Current-user HTTP projection, validated by one shared Zod schema.
type CurrentUser = { id: string; name: string; email: string };
```

Actor identity comes exclusively from the verified library session/user ID; no trust in email, OAuth login name, JSON-supplied actor or forwarded identity headers. The application's stable local user ID is the subject; GitHub provider/account ID identifies the linked external account. Email is display/contact data, never ownership or permissions. Resolve once per HTTP request where possible and pass minimal actor to downstream operations. TypeScript type alone is not proof of authenticity: only the trusted entry boundary establishes it. No fabricated worker actor or service principal; actual service authentication is a future design only when there is a consumer. Temporal activities operate on admitted operation identity, trusted infrastructure credentials and domain-owned authority; do not carry cookies/provider tokens or imply a user session remains valid forever.

Use native `auth.api.getSession` with standard Headers; framework adapter converts incoming credentials without trusting arbitrary headers. Resolve to verified session/user, unauthenticated (missing/invalid/expired/revoked), or unavailable (storage/dependency failure). API maps to admission/401/503, unexpected failures fail closed and sanitized. Do not equate any exception with missing session. Exact library return/throw semantics and expired-session cleanup behavior must be confirmed against chosen version, including a real failing database. Do not add a generic result framework. `/api/me`: 200 exact `{id,name,email}` from verified identity, 401 unauthenticated, 503 known operational unavailability, private/no-store on all responses; no session token, provider token, or extra session fields. A native handler response preserves library status, redirects, cookies and protocol errors. API must mount the documented Express 5 catch-all before JSON/body parsing; verify exact path and native Node adapter, no second body reader, no double handler and no unreviewed route collision.

Web forwards only cookies to a fixed trusted internal API origin, with finite deadline covering parsing, no automatic retry, no redirect following and no shared cache. Only 401 causes sign-in redirect (outside transport catch); 503, timeout, malformed body or unexpected status shows operational failure, not fake logout. Use request-scoped memoization if multiple checks occur, no cross-request identity caching. `proxy.ts` may do optimistic navigation only; each protected page/data request verifies authority at its actual trusted boundary. Proposed `/sign-in`, `/account`, neutral `/`; successful OAuth returns to `/account` (not demolished `/stories`). WEB-D01 owns routing/metadata and UI package; authn owns the browser-safe schema, cookie and protocol policy. AUTHZ-D01 owns permission decisions; domain operations must enforce ownership, not rely on presentation or the fact that a user signed in.

## 5. Initial policy proposal

| Concern | E1 recommendation |
| --- | --- |
| Provider | GitHub only, native social provider, documented minimum `user:email`/required identity scopes; no repo access |
| Registration | first successful permitted GitHub login creates a local user; no invite/allowlist unless owner selects it before public exposure |
| Session | opaque cookie-backed PostgreSQL session, 7-day absolute expiration; no rolling refresh (`disableSessionRefresh` if verified in selected version) |
| Cookies | HttpOnly, SameSite=Lax, Secure on HTTPS, host-only; no domain-wide cookie; no session cookie cache |
| Origin | exact configured public origin per environment; fixed `/api/auth` callback, same-origin browser, no wildcard trusted origins/CORS; native OAuth state/CSRF checks enabled |
| Account linking | disabled; duplicate email must not silently authenticate or merge distinct external accounts |
| Provider credentials | request no extra scopes; minimize retained credentials and encrypt retained OAuth tokens with native option; no exposure through app DTO, logs or unauthorized native endpoints |
| Abuse | native database-backed auth rate limit, provisional 60/60s with library route-specific protection retained where supported; verify concurrency and trusted client IP; not an internet-scale DDoS solution |
| Secrets | high-entropy Better Auth secret and GitHub credentials validated once, injected API-only by existing env/secret mechanism; never build, log or return them |

Fixed expiry is a deliberate simplification of the first conversation's rolling-session suggestion: guards and SSR reads do not need to forward refreshed cookies, and read-time renewal is not accidentally inconsistent between API and browser. A user signs in again after seven days. Native expiry cleanup may still write; do not claim all session verification is SQL read-only without evidence. A future rolling policy may use native refresh with a coherent cookie-delivery path if justified. Preserve dev-slot origin/cookie isolation; no shared browser identity between slots. No invented custom secret/token format. Native endpoints beyond chosen UI must be inventoried; unsupported credential/account modifications, token exposure, or other sign-in paths must be disabled using supported configuration or an explicit narrow HTTP admission rule if needed. Avoid a homemade auth router.

## 6. Database and runtime ownership

Use existing `@offscreen/db` instance injected by API; never create a second pool. Current `packages/foundation/db/src/database.ts` exposes `database.db` (Drizzle over the same pg Pool) plus managed admission/transaction APIs. The native Drizzle adapter naturally consumes `database.db`; this bypasses the managed admission wrapper, so verify bounded pool acquisition, query deadlines, request admission and drain under saturation. Do not solve this speculatively with a custom adapter or pool. If essential bounds are missing, resolve at DB/API owner before public activation.

Authn owns one Drizzle schema for native `user`, `account`, `session`, `verification`, and `rate_limit`. Existing `0000_initial.sql` already defines these tables with provider/account identity uniqueness. `tools/db-migrations/src/registry/auth.ts` imports the current identity-persistence schema. Transfer registry ownership/import and generation tooling, compare regenerated schema to baseline, preserve compatible physical tables and constraints. Use the existing migration tooling for SQL generation/apply; no startup schema mutation, no new migration runner, no duplicate schema. Preserve user IDs and data unless owner explicitly authorizes reset; current demolition does not grant data deletion. Version/schema difference, token encryption/cookie format changes or invalidation policy require an explicit compatibility disposition, not an unexplained destructive migration.

Native auth instance has no separate process lifecycle; API owns startup readiness, drain, database close. Observability uses existing shared logging/telemetry (no auth logger framework); no cookie, token, secrets, authorization header, raw provider payload, email/user ID in normal logs. Record bounded event/error classes only. Verify native logger/error hooks don't leak protected material.

## 7. Physical transition and proof

Current paths at inspected baseline are compatibility anchors: `apps/api/src/modules/auth/{auth,config,identity,auth.guard,auth.module,identity.controller}.ts`, `apps/api/auth.generate.ts`, `apps/web/src/{server/session.ts,lib/auth-client.ts}`, `packages/platform/identity-interface`, `packages/platform/identity-persistence`, `tools/db-migrations/src/registry/auth.ts`, and `packages/foundation/db/migrations/0000_initial.sql`. Do not wholesale relocate old behavior. Retire both old identity packages after exact consumer/build/tool census; move only the schema responsibility, generate/verify the actual schema. Rebuild API glue thinly and coordinate UI extraction with WEB-D01. First web-family activation also requires the existing architecture law's workspace/tool/lint/build/image closure changes; WEB-D01 coordinates those, not an AuthN-side parallel edit. No speculative design-system dependency. No new application or database runtime resource.

Acceptance (not yet run): provider-free tests for valid/missing/tampered/expired/revoked session and backend failure; two distinct users, stable provider identity and no automatic account linking; native OAuth initiation/redirect/state/callback handling using controlled provider fixture where supported; actual PostgreSQL schema equality, sign-out revocation across replicas, concurrent rate-limit behavior and spoofed forwarding/invalid origin negatives; cookie attributes, two slot isolation, native mount/body handling, no token/secret leakage; real Next protected account/sign-in/out, 401 versus backend outage, no public/shared identity cache and legacy route refusal; module graph, browser bundle, package and release/dev closure. Actual GitHub OAuth acceptance is separate, owner-authorized live operation; simulated provider proof must never be reported as actual GitHub login. No deployment, external paid activity or reset implied.

## 8. Before freeze (remaining material decisions)

1. Select supported patched Better Auth version from actual release/advisory/source evidence (repo presently pins 1.7.5); align server/client/adapter/CLI, validate APIs, schema and known security fixes. Do not choose an upgrade only from latest docs.
2. Confirm exact native resolver failure/refresh behavior, GitHub verified-email and account identity/linking behavior, route surface and credential retention. Verify intended policy, not our own OAuth implementation.
3. Inspect ingress and local rewrite topology and agree authoritative IP extraction with API/WEB/infra. Strip/overwrite untrusted forwarded IP, prohibit direct bypass, verify real addresses and shared database limiter atomicity with selected SDK; no custom limiter unless a concrete deficiency makes one necessary. Agree database deadline/admission and drain.
4. Confirm public registration and fixed session duration with owner before exposure; agree schema/tooling cutover, old session compatibility and exact app seam with counterpart designers. Establish discriminating proof and independent review, then request bounded owner ratification. No implementation packet before that gate.

## References (conventions, not proof of pinned implementation)

- [Better Auth installation](https://better-auth.com/docs/installation), [GitHub](https://better-auth.com/docs/authentication/github), [Express](https://better-auth.com/docs/integrations/express), [Next.js](https://better-auth.com/docs/integrations/next).
- [Session management](https://better-auth.com/docs/concepts/session-management), [cookies](https://better-auth.com/docs/concepts/cookies), [rate limit](https://better-auth.com/docs/concepts/rate-limit), [security](https://better-auth.com/docs/reference/security), [Drizzle adapter](https://better-auth.com/docs/adapters/drizzle).
- [create-t3-turbo](https://github.com/t3-oss/create-t3-turbo): public monorepo reference for shared Better Auth package/CLI. Starter reference, not a universal industry layout or proof of its production security.
- [API expectations](FROM-API-D01-CHATGPT.md), [Web E1](../web-app-foundation/E1-DRAFT.md), [AuthZ](../authz/README.md), [Worker](../worker-pod/README.md). Historical technical security docs are reconciliation inputs, not evidence that demolished features still run.
