# AUTHN-D01 | Authentication

> **Terminal disposition (2026-12-04) — AUTHN-D01: source-complete, archived.** `@offscreen/authn` and `@offscreen/authn-web` on Better Auth 1.7.5 with native routes and `/api/me`. Residual SOURCE CORRECTION: `packages/platform/authn/src/auth.ts` does not configure the selected `transaction: true`. Also outstanding: 1.7.29 upgrade, provider deadline, `onAPIError.throw`; native transaction, authoritative revocation, provider settlement and real OAuth proof. External activation must not be certified before these safety guarantees are established. Integrated into `main` at `c2ba99442c0bff7461635fa89c694f10bfb2f6a3` and accepted by the owner as the baseline for continued pre-POC engineering (2026-12-04). Proof level: source construction; offline build, typecheck and targeted unit/static tests PASS; native proof NOT RUN (Docker, Compose, PostgreSQL, Kind/CNPG, migration Job, Helm, browser, OAuth, repeatable N→N+1). Not operationally qualified or production-ready. Cross-design residuals are owned by the [foundation closure obligations](../../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).

**Standing:** E1 author candidate, converged 2026-12-03; independent committee pass 02 graded the core Ratify (Medium items recorded in its Section C), owner ratification of AuthN not yet recorded. Not frozen, ready or commissioned; no source, schema, migration or deletion is authorized. **Package direction:** `packages/platform/authn` (new, from scratch). Current proposal: [E1-DRAFT](E1-DRAFT.md). The draft supersedes the stub’s open-ended target only as a proposal, not an accepted contract.

## Target

Who is calling: sign-in methods, sessions, credentials and account identity, producing one trusted, verified actor identity for API, web and worker. Shared by the API and web foundations without either owning auth logic.

## Boundaries

Authn answers *who*; it grants nothing (that is authz). Owns no product concepts. Storage via the database foundation. Session handling must fit the API/web pod foundations ([API-D01](../api-app-foundation/README.md), [WEB-D01](../web-app-foundation/README.md)).

## Existing material to reconcile (inputs, not blueprints)

- Security: [security and trust boundaries](../../../../docs/technical/platform/security-and-trust-boundaries.md).
- Current identity code: [`platform/identity-interface`](https://github.com/DenisSkulovic/offscreen-rpg/tree/c2ba99442c0bff7461635fa89c694f10bfb2f6a3~1/packages/platform/identity-interface), [`platform/identity-persistence`](../../../../packages/platform/identity-persistence), the Better Auth wiring in `apps/api/src/modules/auth`, and `apps/web/src/server/session.ts`. Better Auth `1.7.5` is the current library; keeping it is an open decision.
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Library choice (keep Better Auth or not) and what is wrapped vs used directly. 2. Methods and providers in scope. 3. Session model and web/API split. 4. Actor identity shape handed downstream, including service/worker identities. 5. Data model and migration of existing identity tables. 6. Threat model, abuse limits, privacy. 7. Disposition of identity-interface and identity-persistence.

## Status log

- 2026-12-03 — stub created.
- 2026-12-03 — [E1 working draft](E1-DRAFT.md) and proposed counterpart seams prepared; native SDK/security and integration decisions remain open.
