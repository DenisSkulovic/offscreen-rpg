# ENT-D01 | Entitlements renewal

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**Standing:** owner-ratified ENT-D01 corrected E1 (2026-12-04) at `26e18f5764376b597cae81880ed93b6fa8cc02ed`, [pass-02 DEFENDED](reviews/design-review-02.md), ENT-H01 resolved. Additive provider-free pure account eligibility in existing workspace. Promoted to the [Entitlements requirements](../../../../../packages/commerce/entitlements/CONTRACT.md); the pure evaluator is built on main (ENT-D01-01) without a production composer. ENT-SIMP-01 retired the legacy exports and tests (source only, owner-authorized 2026-12-09); historical data, restrictions, cutover and liability stay gated. No task-bound grant, real grants, schema, provider or funded integration.

**Accepted scope and construction:** [canonical requirements](../../../../../packages/commerce/entitlements/CONTRACT.md), [ENT-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/changes/archive/2026-12/other/2026-12-04--ent-d01-01-pure-eligibility/CHANGE.md) Done at source scope (`implementation/entitlements`), no native proof assigned. One Change, three serial tasks, target `implementation/entitlements`, branch `change/ent-d01-01-pure-eligibility`; no branch creation before commission. [Pass 01](reviews/design-review-01.md) and [pass 02](reviews/design-review-02.md) preserved; [AUTHZ](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/authz/README.md) independently ratified. ENT-M01/M02, G-ENT-01/02, G-AUTHZ-01–04 and native/funded C01/H01/H02 remain assigned. Exact operation-bound grants held. No additional negotiation.

## Wave III assignment

Design the small capability-eligibility and restriction boundary in concert with AUTHZ-D01 and USG-D01. Establish the ordinary mainstream baseline and actual product need for account/plan grants, policy restrictions, operator versus customer authority, future feature availability and policy change/revocation. Preserve default-deny and restriction intersection where required; do not treat capability eligibility as a resource-access grant or budget reservation. Determine if existing dispatch-authority vocabulary duplicates Usage one-use physical-send authorization or domain permission checks, and resolve ownership explicitly with those designers. Model future text/image/video eligibility without assuming tiers, prices, Stripe, feature flag service or a universal policy registry. No second financial ledger or entitlement bypass, no arbitrary grants or fictional account policy. Identify what state is authoritative, what is a derived policy decision, and how denied/stale/unavailable data is treated. Coordinate stable boundaries with AI/LLM and future UI without putting permissions in browser presentation. Deliver exact interface and dependency map, representative allow/refuse cases, source/caller disposition and staged evidence/construction scope alongside AUTHZ. Existing design lifecycle, independent review and owner ratification remain; no implementation or live operations.

## Target

A small package answering which capabilities an account's plan or grant permits, with restrictions and future account grants; no spending (that is Usage).

## Boundaries and known coupling

The package depends only on Zod and holds the pure E1 evaluator. ENT-SIMP-01 retired the legacy subpaths and moved the sponsored-allowance check to Usage. Pure E1 eligibility has no runtime consumer ([source map](../../../../../packages/commerce/entitlements/README.md#consumers)). [AUTHZ-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/authz/README.md), Usage and ENT have distinct ownership. Pricing/billing and actual persistence remain out of scope.

## Method

1. Read the actual source and tests; list the *ideas and guarantees* it tries to provide (keep / drop / unsure), with evidence.
2. Check which of them are required by product or safety (financial, privacy, idempotency) versus accidental.
3. Redesign small and readable (see [package architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md)); decide the migration of consumers and data; then retire the old source in a separately authorized step.

## Existing material (inputs, not blueprints)

- [`packages/commerce/entitlements/README.md`](../../../../../packages/commerce/entitlements/README.md) and `CONTRACT.md`.
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## Remaining consumer-owned decisions

Actual entitlement persistence, approved account associations, operation-bound grant support, shared nonmoney quota enforcement and historical cutover require separately selected real consumers and proof. No source construction beyond the proposed pure component.

## Status log

- 2026-12-03 — stub created.
