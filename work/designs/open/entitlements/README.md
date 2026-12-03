# ENT-D01 | Entitlements renewal

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema, migration or deletion is authorized. **Existing package:** `packages/commerce/entitlements` (~5 TS/MJS files incl. tests; counted 2026-12-03). **Kind:** renewal. The current implementation is suspect generated code: extract the ideas and guarantees worth keeping, then redesign. Do not treat the current source or its CONTRACT as the default blueprint, and do not copy it forward by default.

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
