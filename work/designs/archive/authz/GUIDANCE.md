# AUTHZ-D01 | Guidance carried over from the app notes

**Standing:** advisory input distilled from the four notes in [docs/Denis_stuff_dont_delete](../../../../docs/Denis_stuff_dont_delete/); not ratified. Full cross-cutting set: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

- **Enforce business authorization in the owning domain operation, not only at the transport.** The API establishes who is making the request; the domain operation enforces whether that identity may perform the action. Otherwise a worker, CLI or another API calling the same operation could bypass the rule. Resource-level checks (campaign ownership, Library document visibility) are domain concerns; this package provides the mechanism.
- **Guards are the API's coarse gate** (authentication, basic access) in the Nest request path; they are not a substitute for domain checks.
- **Worker authority:** worker roles are selected by environment variables, which is not a security boundary; give each deployment only the credentials and permissions it needs, and design how a background job carries or derives the actor on whose behalf it runs.
- **Customer spending limits belong to commerce/business logic**, not to the worker or transport (see [USG-D01](../usage/README.md), [ENT-D01](../entitlements/README.md)).
- Keep it free of Next.js, Nest, Express and Kubernetes dependencies; `packages/platform` family, thin Nest/Next integrations separate.
