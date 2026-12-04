# AUTHZ-D01 | Authorization

**Standing:** owner-selected Wave III Design investigation, 2026-12-04; not ratified, Ready or commissioned. Selection baseline `2745d9dae236a157532f35a4cf4ad45aa0c0c0ce`. One coordinated designer owns AUTHZ-D01 and [ENT-D01](../entitlements/README.md) investigation; keep their dossiers distinct and determine final package/interface boundaries from evidence. `packages/platform/authz` is a candidate, not an existing workspace (manifest absent at selection). No source, schema, migration or permission grant authorized.

**Coordinator-converged E1 author candidate (2026-12-04):** [E1-DRAFT](E1-DRAFT.md) and [converged counterpart contract](COUNTERPART-SEAMS.md), coordinated with [ENT-D01](../entitlements/E1-DRAFT.md). Independent review and owner ratification remain; actual account, current authority/lock/nonmoney proof and legacy source census are integration/retirement gates. No additional negotiation. No AUTHZ workspace activation selected.

## Wave III assignment

Design a conventional default-deny object-level authorization foundation for actual future Library, Campaign, Storyteller, account/operator and service/Worker access. Start from current AuthN actor/session projection and archived AuthN obligations, actual domain product contracts, security rules, data/schema ownership and native Nest/DB mechanisms. Do not assume the former identity workspaces or retired AuthN design paths are active. Distinguish actor authentication, resource authorization, domain business invariants, commercial entitlement and Usage spend authority. Evaluate explicit scoped queries, ownership/membership and role checks before proposing a generic policy engine. Protect private/cross-tenant objects, fork and reference-library mounts, private Workbench, privileged admin actions, and delegated asynchronous tool effects. Consider grant/revocation timing, durable work authority, deny-by-default, TOCTOU and transactional enforcement where required; a cache hit, authenticated session, model result or entitlement alone is not an object grant. No speculative enterprise IAM, universal RBAC/ABAC language or duplicated permission authority. Current domain features remain unimplemented; do not ratify new product rules.

With ENT-D01, trace representative allowed/denied requests and determine which owner supplies each input, where checks occur and how policy and actual resource state are composed. Coordinate USG and LLM/AI for capability/spend gates; preserve domain-owned effect admission and C01. Deliver bounded target structure, actual dependency and enforcement map, concrete native examples, failure and negative proof, before/after decisions and ordered construction scopes. Use the existing design lifecycle and guarded handoff; no implementation or live operations.

## Target

What an authenticated actor may do: a small, explicit model for ownership and access decisions (campaign/story ownership, Library visibility and reference-mount access, operator/admin roles), enforced at trusted boundaries, default-deny, with auditable decisions.

## Boundaries

Authz consumes the actor from [AUTHN-D01](../../archive/authn/README.md) and answers *may*. Domain rules about what a resource means stay in the domain packages ([Campaign](../campaign/README.md), [Library](../library-and-workbench/README.md)); authz supplies the mechanism. Commerce entitlements (spend/plan limits) are a separate concern unless this design decides otherwise.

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
