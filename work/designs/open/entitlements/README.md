# ENT-D01 | Entitlements renewal

**Standing:** owner-selected Wave III Design investigation, 2026-12-04; not ratified, Ready or commissioned. Selection baseline `2745d9dae236a157532f35a4cf4ad45aa0c0c0ce`. One coordinated designer owns ENT-D01 and [AUTHZ-D01](../authz/README.md) investigation; separate authority records and final package split determined by evidence. Existing `@offscreen/entitlements` workspace manifest and `./policy`, `./resolution`, `./dispatch-authority` exports are present at selection. Inspect actual implementations, consumers and tests before selecting keep/replace. No source, schema, migration, deletion, product grant or spend permission.

**E1 author correction (2026-12-04):** [E1-DRAFT](E1-DRAFT.md), [independent pass-01](committee/pass-01.md), [combined permission model](../authz/E1-DRAFT.md) and [converged counterpart contract](../authz/COUNTERPART-SEAMS.md). ENT-H01 correction selects account-level pure eligibility only and refuses all required/present/unknown operation-bound grants; focused independent re-defense and owner ratification remain. AUTHZ pass-01 DEFENDED is unaffected. ENT-M01/M02, G-ENT-01, actual account, current authority/lock/nonmoney proof, historical custody and C01/H01/H02 remain with their assigned owners and gates. Preserve existing source and exports. No additional negotiation or source commission.

## Wave III assignment

Design the small capability-eligibility and restriction boundary in concert with AUTHZ-D01 and USG-D01. Establish the ordinary mainstream baseline and actual product need for account/plan grants, policy restrictions, operator versus customer authority, future feature availability and policy change/revocation. Preserve default-deny and restriction intersection where required; do not treat capability eligibility as a resource-access grant or budget reservation. Determine if existing dispatch-authority vocabulary duplicates Usage one-use physical-send authorization or domain permission checks, and resolve ownership explicitly with those designers. Model future text/image/video eligibility without assuming tiers, prices, Stripe, feature flag service or a universal policy registry. No second financial ledger or entitlement bypass, no arbitrary grants or fictional account policy. Identify what state is authoritative, what is a derived policy decision, and how denied/stale/unavailable data is treated. Coordinate stable boundaries with AI/LLM and future UI without putting permissions in browser presentation. Deliver exact interface and dependency map, representative allow/refuse cases, source/caller disposition and staged evidence/construction scope alongside AUTHZ. Existing design lifecycle, independent review and owner ratification remain; no implementation or live operations.

## Target

A small package answering which capabilities an account's plan or grant permits, with restrictions and future account grants; no spending (that is Usage).

## Boundaries and known coupling

Depends on `@offscreen/config`; consumed by Usage and Models. Overlaps conceptually with [AUTHZ-D01](../authz/README.md): decide whether entitlements are a plan-derived input to authz or stay separate. Pricing/billing candidates are out of scope.

## Method

1. Read the actual source and tests; list the *ideas and guarantees* it tries to provide (keep / drop / unsure), with evidence.
2. Check which of them are required by product or safety (financial, privacy, idempotency) versus accidental.
3. Redesign small and readable (see [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md)); decide the migration of consumers and data; then retire the old source in a separately authorized step.

## Existing material (inputs, not blueprints)

- [`packages/commerce/entitlements/README.md`](../../../../packages/commerce/entitlements/README.md) and `CONTRACT.md`.
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. What an entitlement is in this product (plan limits vs capability flags vs grants). 2. Boundary with authz and usage. 3. Where grants are stored. 4. Whether the package stays separate or merges.

## Status log

- 2026-12-03 — stub created.
