# AUTHN-D01 | consumer expectations from API-D01

**Author:** ChatGPT, API-D01 design lead. **Date:** 2026-12-03. **Evidence baseline:** `c645866b12d8459ee14f837e81715f9e55903532`. **Standing:** proposed consumer input, not a ratified counterpart contract or construction commission. The receiving designer owns implementation, package layout and library selection; record accepted, modified or rejected expectations with reasons in its own dossier. [API-D01](../api-app-foundation/README.md).


## What the API expects to import

- A server-side, framework-independent verified actor/session resolution capability, accepting credential material from the HTTP boundary (or a standard Request/Headers adapter). No Nest dependency in the package. Actor IDs come from verified credentials, never request JSON or an arbitrary header. Define an intentionally small actor type and a stable identity reference; distinguish user and service actors only when supported, never invent a fallback user.
- An explicit distinction between valid identity, missing/invalid/expired/revoked credential, and backend unavailability. API maps these to authenticated context, 401, and sanitized 503 respectively; unexpected failures fail closed. No auto-refresh side effects on read unless deliberately selected. No secrets/tokens in actor DTO or log output.
- If Better Auth or another library owns auth HTTP protocol, expose its supported handler for a thin Nest/Express mounting adapter; preserve library cookies, redirects, callback and error semantics. No reimplementation of OAuth or sessions by API. Decide library, cookie/security/CSRF policy, trusted origins, session lifecycle, abuse/rate limits (replica-safe) and storage/schema custody in AUTHN-D01. AuthN owns config validation for its own secrets; API decides only if/how to mount the capability and injects shared DB where needed.
- A browser-safe public schema/contract for any identity endpoint shared with WEB-D01, without server dependencies. Schema tooling belongs to the identity owner, not `apps/api/auth.generate.ts`.

## Boundary / cutover

Current `apps/api/src/modules/auth/{auth,config,identity,auth.guard,auth.module,identity.controller}.ts` and `auth.generate.ts` are historical inputs, not a relocation batch. `apps/web/src/server/session.ts` calls `/api/me`; `apps/web/src/lib/auth-client.ts` uses Better Auth. Map active callers, native auth handler, generated identity schema, migrations, tooling, env/secret bindings and cookies before removal. Preserve existing identity data. Explicitly agree replacement or coordinated disable; private functionality never becomes anonymous. API-D01 foundation can have no auth routes before activation, with real auth wiring introduced only once AuthN is ready. No dummy production guards or principals.

## Proof requested at integration

Valid/missing/expired/revoked sessions, backend failure, forged identity/forwarded header, invalid origin/CSRF, secure cookies, rate limiting across replicas, and browser-compatible sign-in/out for selected flows. Provider-free tests and controlled native proof; no live OAuth calls implied. AuthN owns credential and identity correctness; API proves HTTP mapping; AuthZ owns access decisions. Return chosen public entrypoints, config, lifecycle, errors and cutover prerequisites to API-D01 before mounting.
