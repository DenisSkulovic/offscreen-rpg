# AUTHN-D01 | Guidance carried over from the app notes

**Standing:** advisory input distilled from the four notes in [docs/Denis_stuff_dont_delete](../../../../docs/Denis_stuff_dont_delete/); not ratified. Full cross-cutting set: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

- **Authentication is a platform capability**, shared by API and web; apps assemble it (an `AuthenticationModule` in the API composition root, a protected `(authenticated)` route group and `proxy.ts` in web) but do not own its logic. Listed in the notes under platform: "Authentication" (possible package `packages/platform/authentication`).
- **Request path (API):** guards run authentication and access checks after middleware (request id, logging context) and before pipes and the controller; `@CurrentUser()` hands the controller an `AuthenticatedUser`. The API establishes *who*; business operations decide *whether* (see [AUTHZ-D01](../../open/authz/README.md)).
- **Identity must reach non-HTTP entry points too.** A worker handler or CLI invoking the same domain operation needs an actor/identity contract from this package, not an HTTP-specific user object.
- **Environment-selected roles are not a security boundary.** Each deployment (web, API, each worker role) gets only the credentials, permissions and network access it needs; service/worker identities are part of this design.
- Domain packages must not depend on Nest/Express; keep framework glue (guards, decorators) in a thin Nest integration, not in the core.
