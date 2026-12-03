# USG-D01 | Usage renewal

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema, migration or deletion is authorized. **Existing package:** `packages/commerce/usage` (~61 TS/MJS files incl. tests; counted 2026-12-03). **Kind:** renewal. The current implementation is suspect generated code: extract the ideas and guarantees worth keeping, then redesign. Do not treat the current source or its CONTRACT as the default blueprint, and do not copy it forward by default.

**Foundation retirement disposition (2026-12-03):** `packages/commerce/usage` and its legacy contracts/tests are retired by the DB-led closure ([join order](../database-foundation/CONSUMERS.md#3a-converged-retirement-join-order-2026-12-03-convergence-tracked-census-at-0bd05d4e3)); its tables are not in the migration registry and that retirement drops or migrates no table. Existing durable records, unresolved effects and financial-recovery authority are preserved; source inspection does not show absence of live obligations, and a real obligation holds only the affected step. A future spend design (reserve before dispatch, single-use authorization, bounded budget, idempotent settlement, honest unknown recovery) must exist before any paid activity; the renewal below is otherwise unchanged.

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
