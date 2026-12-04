# USG-D01 | Usage renewal

**Standing:** owner-selected Wave III Design investigation, 2026-12-04; not ratified, Ready or commissioned. Selection baseline `2745d9dae236a157532f35a4cf4ad45aa0c0c0ce`. Dedicated designer assigned 2026-12-04. The former Usage workspace is retired from active source (its manifest is absent at selection); historical inventory and contracts are evidence, not an active implementation blueprint. No schema, source, migration, deletion or provider-spend authority.

## Current evolution | E1 candidate

[Transactional provider expense custody](E1-DRAFT.md) proposes a small, native PostgreSQL financial boundary with modality-neutral task/attempt reservations, exact known supplier expense, one-use dispatch authority and protected reconciliation. The proposed E1 component is provider-free; no funded composition, media runtime, customer billing or legacy cutover is selected. Investigation baseline `fc0786b159b7e45f8b3ebc26267586e34cfd2a6a`. Author self-defense and coordinator convergence are recorded in the candidate (initial publication `73ec30c6dc0cdfab96706ae4818104967cd3a3d4`, convergence inspection `9d75260ed6309f198ef9f029f2bad38b7882bafc`). Independent review must bind the amended publication SHA after coordinated freeze, followed by separate owner ratification; no source or migration commission. Coordinated peer E1 contracts verified at `d20fd36e0352692ede07593d44452aa7c4908ff6`; [pass 01](committee/pass-01.md) defends architecture direction and requires USG-R01-H01/H02. The amended E1 addresses both in one batch; focused independent rereview and owner ratification pending. Actual authority/quantitative composition proof, legacy custody and C01 remain held.

## Wave III assignment

Design the smallest conventional, transactional provider-expense custody foundation that can be used by authorized AI execution. Preserve historical recoverable obligations; inspect actual DB schemas, migrations, current commerce and model exports, retired source at immutable revisions and provider pricing/receipt evidence. Separate provider expense, customer payments, service credits, commercial eligibility and product publication. Do not build Stripe billing or subscriptions here. Use native PostgreSQL/Drizzle transactions, constraints and explicit state owners; no lock held over external I/O or generic financial framework without a demonstrated requirement.

Resolve modality-neutral logical operation, reservation, cumulative allowance, per-physical-send one-use authority, trusted price/version/upper bound, exact money representation, idempotent settlement, charge despite invalid result, timeout/abort/uncertain effect, missing receipt/provider ID, concurrent admission, crash/unknown-commit recovery and authoritative result/receipt boundary. Trace text tokens, one image and a plausible async media job as credible future pressures; no media runtime selected. Financial authority cannot depend on `LanguageModel` middleware or a text-specific billing schema. Provider-specific pricing and receipt interpretation may vary while custody stays shared. Compare ordinary production approaches using version-matched evidence. Coordinate with AI/LLM and AUTHZ/ENT; do not own their result semantics, tool permissions or eligibility rules. No permissive permit, unguarded provider call, live test or actual funds movement. Preserve C01 and recovery constraints.

Deliver an exact responsibility/data/transaction map, proposed API and state transitions with concurrency and recovery examples, minimal target tree, acceptance and construction sequencing. Challenge inherited machinery; keep only requirements and useful evidence. Follow the active design-cycle method and guarded handoff, with independent review and owner ratification before implementation planning/commission. [Portfolio review](../../committee/foundation-wave-ii/portfolio-review-01.md) PR-03, PR-05 and PR-07 are investigation inputs, not blanket accepted remedies.

**Foundation retirement disposition (2026-12-03):** `packages/commerce/usage` and its legacy contracts/tests are retired by the DB-led closure ([join order](../../archive/database-foundation-renewal/CONSUMERS.md#3a-converged-retirement-join-order-corrected-2026-12-03-tracked-census-at-aee84903a)); its tables are not in the migration registry and that retirement drops or migrates no table. Existing durable records, unresolved effects and financial-recovery authority are preserved; source inspection does not show absence of live obligations, and a real obligation holds only the affected step. A future spend design (reserve before dispatch, single-use authorization, bounded budget, idempotent settlement, honest unknown recovery) must exist before any paid activity; the renewal below is otherwise unchanged.

## Target

Provider-expense control: budgets, reserve-before-spend, dispatch, settlement and recovery, with transactional correctness and idempotency. Probably the largest and most safety-critical of the four; redesign so the money-safety invariants are few, explicit and tested.

## Boundaries and known coupling

Depends on `@offscreen/db`, `@offscreen/entitlements`, `@offscreen/config` and — suspiciously — `@offscreen/story-persistence` (domain); that last edge should likely disappear. Consumed by [Models](../models/README.md). Billing and pricing exist only as README-only candidates.

## Method

1. Read the actual source and tests; list the *ideas and guarantees* it tries to provide (keep / drop / unsure), with evidence.
2. Check which of them are required by product or safety (financial, privacy, idempotency) versus accidental.
3. Redesign small and readable (see [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md)); decide the migration of consumers and data; then retire the old source in a separately authorized step.

## Existing material (inputs, not blueprints)

- [`packages/commerce/usage/README.md`](../../../../packages/commerce/usage/README.md) and `CONTRACT.md`; [commerce family](../../../../packages/commerce/README.md). Suggested reviewers: transactional-correctness and security skills.
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Invariants to keep (no overspend, exactly-once settlement, recovery of ambiguous calls). 2. Data model and schema ownership. 3. Reserve/settle protocol. 4. Removing the domain coupling. 5. Surface for Models. 6. Proof plan; safety gates stay mandatory throughout.

## Status log

- 2026-12-03 — stub created.
