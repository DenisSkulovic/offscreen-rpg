# AUTHZ-D01 | Authorization

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema, migration or deletion is authorized. **Package direction:** `packages/platform/authz` (new, from scratch; family `platform` per the [package map](../../../../packages/README.md), final placement to be decided here). To be designed later today or tomorrow.

## Target

What an authenticated actor may do: a small, explicit model for ownership and access decisions (campaign/story ownership, Library visibility and reference-mount access, operator/admin roles), enforced at trusted boundaries, default-deny, with auditable decisions.

## Boundaries

Authz consumes the actor from [AUTHN-D01](../authn/README.md) and answers *may*. Domain rules about what a resource means stay in the domain packages ([Campaign](../campaign/README.md), [Library](../library-and-workbench/README.md)); authz supplies the mechanism. Commerce entitlements (spend/plan limits) are a separate concern unless this design decides otherwise.

## Existing material to reconcile (inputs, not blueprints)

- Security: [security and trust boundaries](../../../../docs/technical/platform/security-and-trust-boundaries.md).
- Current identity code: [`platform/identity-interface`](../../../../packages/platform/identity-interface), [`platform/identity-persistence`](../../../../packages/platform/identity-persistence), the Better Auth wiring in `apps/api/src/modules/auth`, and `apps/web/src/server/session.ts`. Better Auth `1.7.5` is the current library; keeping it is an open decision.
- Product authority: [authority and governance](../../../../docs/product/admin/authority-and-governance.md).
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Model: ownership checks vs roles vs policy engine (smallest that suffices). 2. Where decisions are enforced (API guards, worker, packages). 3. How domain packages declare permissions. 4. Tenant/ownership isolation guarantees. 5. Service-to-service and worker authority. 6. Audit and test strategy. 7. Boundary with commerce entitlements.

## Status log

- 2026-12-03 — stub created.
