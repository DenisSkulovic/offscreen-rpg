# AUTHZ-D01 | Authorization

**Closed 2026-12-04 (archived):** accepted source-free architecture, promoted to canonical documentation; no AUTHZ workspace or runtime Change exists. Carried obligations G-AUTHZ-01–04 and AUTHZ-M01/M02/L01 are owned by [verification programmes](../../../../docs/technical/platform/verification-programmes.md#authorization-and-eligibility-integration-obligations) and the first real consumer Changes; the text below is the dossier as it stood at closure.

**Standing:** owner-ratified AUTHZ-D01 E1 (2026-12-04) at `d20fd36e0352692ede07593d44452aa7c4908ff6`, [pass-01 DEFENDED](committee/pass-01.md), zero Critical/High. Source-free selected architecture; canonical promotion authorized. No AUTHZ workspace, schema, source construction, grant or funded integration selected. First real consumer obligations remain held. Selection baseline `2745d9dae236a157532f35a4cf4ad45aa0c0c0ce`.

**Accepted scope:** [immutable reviewed E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/d20fd36e0352692ede07593d44452aa7c4908ff6/work/designs/open/authz/E1-DRAFT.md), [shared seam](COUNTERPART-SEAMS.md), [corrected ENT](../entitlements/README.md). Canonical owners: [resource authorization](../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1), [dispatch boundary](../../../../docs/technical/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary), [held proof](../../../../docs/technical/platform/verification-programmes.md#authorization-and-eligibility-integration-obligations). AUTHZ-M01/M02/L01 and G-AUTHZ-01–04 preserved; no runtime Change to construct. Native AuthN/C01/H01/H02 and funded integration held. Draft and committee bytes remain historical evidence. No reciprocal negotiation.

## Wave III assignment

Design a conventional default-deny object-level authorization foundation for actual future Library, Campaign, Storyteller, account/operator and service/Worker access. Start from current AuthN actor/session projection and archived AuthN obligations, actual domain product contracts, security rules, data/schema ownership and native Nest/DB mechanisms. Do not assume the former identity workspaces or retired AuthN design paths are active. Distinguish actor authentication, resource authorization, domain business invariants, commercial entitlement and Usage spend authority. Evaluate explicit scoped queries, ownership/membership and role checks before proposing a generic policy engine. Protect private/cross-tenant objects, fork and reference-library mounts, private Workbench, privileged admin actions, and delegated asynchronous tool effects. Consider grant/revocation timing, durable work authority, deny-by-default, TOCTOU and transactional enforcement where required; a cache hit, authenticated session, model result or entitlement alone is not an object grant. No speculative enterprise IAM, universal RBAC/ABAC language or duplicated permission authority. Current domain features remain unimplemented; do not ratify new product rules.

With ENT-D01, trace representative allowed/denied requests and determine which owner supplies each input, where checks occur and how policy and actual resource state are composed. Coordinate USG and LLM/AI for capability/spend gates; preserve domain-owned effect admission and C01. Deliver bounded target structure, actual dependency and enforcement map, concrete native examples, failure and negative proof, before/after decisions and ordered construction scopes. Use the existing design lifecycle and guarded handoff; no implementation or live operations.

## Target

What an authenticated actor may do: a small, explicit model for ownership and access decisions (campaign/story ownership, Library visibility and reference-mount access, operator/admin roles), enforced at trusted boundaries, default-deny, with auditable decisions.

## Boundaries

AuthN supplies verified identity; the owning domain operation enforces permission and business invariants ([Campaign](../campaign/README.md), [Library](../library-and-workbench/README.md)). No separate AuthZ mechanism or package. ENT capability eligibility and Usage expense authority stay independent.

## Existing material to reconcile (inputs, not blueprints)

- Security: [security and trust boundaries](../../../../docs/technical/platform/security-and-trust-boundaries.md).
- Current identity code: [`platform/identity-interface`](../../../../packages/platform/identity-interface), [`platform/identity-persistence`](../../../../packages/platform/identity-persistence), the Better Auth wiring in `apps/api/src/modules/auth`, and `apps/web/src/server/session.ts`. Better Auth `1.7.5` is the current library; keeping it is an open decision.
- Product authority: [authority and governance](../../../../docs/product/admin/authority-and-governance.md).
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## Remaining consumer-owned decisions

Actual domain schemas, disclosure cutoff, precise owner roots/privileges/writers, real delegation and payer association, sharing/staff product policy and native/paid integration proof are not selected here. Reuse accepted scoped-operation rules; do not manufacture a permission foundation Change.

## Status log

- 2026-12-03 — stub created.
