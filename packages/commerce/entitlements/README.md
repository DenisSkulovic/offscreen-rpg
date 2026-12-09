# Entitlements

**Requirements: [CONTRACT.md](CONTRACT.md).** Cross-package spending obligations: [spending contract](../../../docs/technical/platform/spending-and-entitlements.md). This README is the source map, consumer list, known gaps and verification notes, inspected at `main` `9746cfb4b` on 2026-12-09.

`@offscreen/entitlements` holds capability permission and the interpretation of restrictive policy. It is a pure TypeScript library: no I/O, no SQL and no workspace dependency (Zod only). It never spends, reserves or records expense.

## Source map

| Entrypoint | Module | Contents | Standing |
| --- | --- | --- | --- |
| `@offscreen/entitlements` | `src/index.ts` → `eligibility.ts` | `resolveEligibility(request, currentAuthority, decisionTime)` and its types: strict account eligibility | Built (ENT-D01-01); no production consumer |
| `@offscreen/entitlements` | `src/index.ts` → `sponsorship.ts` | `admitSponsoredFunding`, `SPONSORED_RULE_KEY`: the sponsored-allowance check | Built; consumed by Story Play |
| `@offscreen/entitlements/policy` | `src/policy.ts` | Legacy strict V1 profile, restriction, limit, window, funding-mode and effective-policy schemas | Legacy; no consumer outside this package |
| `@offscreen/entitlements/resolution` | `src/resolution.ts` | Legacy `resolveEffectiveUsagePolicy`: intersection with provenance | Legacy; no consumer outside this package |
| `@offscreen/entitlements/dispatch-authority` | `src/dispatch-authority.ts` | Legacy Storyteller dispatch-route registry and current-row parsers | Legacy; no consumer outside this package |

`sponsorship.ts` imports only the `EffectiveUsagePolicy` type from `policy.ts`. Emit paths are `dist/src/<module>.js`; tests compile to `build/test/unit/`.

Footprint at `9746cfb4b`:

- **Production source:** 1,170 lines.
  - `eligibility.ts`: 458.
  - `sponsorship.ts`: 51.
  - `index.ts`: 14.
  - Legacy, 647 in all: `policy.ts` 264, `dispatch-authority.ts` 207, `resolution.ts` 176.
- **Unit tests:** 1,036 lines.
  - `eligibility`: 685.
  - `resolution`: 261.
  - `sponsorship`: 53.
  - `policy`: 37.
  - `dispatch-authority` has no tests.

## Consumers

The census covers tracked `apps`, `packages`, `tools`, `scripts` and `infra`, including dynamic imports, fixtures and subpaths.

- **Production:** `packages/domain/story-play/src/writing/usage.ts` imports `admitSponsoredFunding` in launch admission.
  - It passes a fixed `fundingMode: 'sponsored'` and the account rules from Usage's `discoverMonetaryPolicy`. In practice it checks only the shape of the allowance rule.
  - Story Play's `package.json` is the only manifest that declares the workspace.
- **No consumer:** `resolveEligibility`, `SPONSORED_RULE_KEY` and every export of the three legacy subpaths.
- **Non-import references:**
  - the lint scope in `eslint.config.mjs`;
  - the module graph's `sql-free` rule;
  - Markdown links.
- **Rule key repeated elsewhere:** the string `sponsored-lifetime` is also defined in Usage (`account-administration.ts`, `composition/expense-read.ts`), in local provisioning (`infra/development/*-funding.mjs`) and in fixtures.

## Persistence

- **Current schema:** this package owns no persisted representation.
  - The allowance is a rule inside Usage's `usage_policy_revision.rules`.
  - No migration under `packages/foundation/db/migrations` defines an entitlement, grant or legacy Storyteller policy table.
- **History:** the legacy row parsers in `dispatch-authority.ts` describe Storyteller tables that existed before the DB-RESET-01 baseline (`49ce74fce`, 2026-12-03).
- **Unproven:** whether any database deployed before that reset still holds such rows. The [historical liability gate](../../../docs/technical/platform/spending-and-entitlements.md#historical-liability-and-paid-activation) owns that question.

## Known gaps

- **Eligibility not integrated.** The evaluator is proven by offline component tests only. No composer supplies real authority, no account-grant persistence exists, and no native or funded proof has run ([G-ENT-01/02](../../../docs/technical/platform/verification-programmes.md#authorization-and-eligibility-integration-obligations)).
- **Sponsored path versus eligibility.** It is undecided whether sponsored gameplay must also require capability eligibility; see [Needs clarification](CONTRACT.md#required-behavior).
- **Shared nonfinancial admission** is not built.
- **Legacy retirement candidates.** The three legacy subpaths have no tracked consumer. Remaining obstacles:
  1. `sponsorship.ts` depends on the `EffectiveUsagePolicy` type;
  2. deployed state predating DB-RESET-01 is not inventoried;
  3. the retirement invariant requires exclusive custody of any outstanding liability.

  Their semantic meaning is now carried by CONTRACT.md, so the source is no longer its only holder.
- **Sponsored check duplication.** At its only consumer the funding-mode argument is constant, and the rule key exists in three source owners.

## Commands

From this package directory, with workspace dependencies installed:

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` compiles `src` and `test` into `build/` and runs `node --test build/test/unit/*.test.js`.
