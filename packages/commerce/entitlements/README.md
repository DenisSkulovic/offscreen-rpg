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
  - It passes a fixed `fundingMode: 'sponsored'` and the account rules from Usage's `discoverMonetaryPolicy`, so this call checks only the shape of the allowance rule.
  - The admission's other checks (actor, participation, payer, route and price, Usage policy and headroom) belong to Story Play and Usage ([current composition](CONTRACT.md#required-behavior)).
  - Story Play's `package.json` is the only manifest that declares the workspace.
- **No consumer outside this package, in production or test code:** `resolveEligibility`, `SPONSORED_RULE_KEY`, and every export of the three legacy subpaths.
- **Internal references only:**
  - `resolveEligibility` is used by `test/unit/eligibility.test.ts`;
  - `SPONSORED_RULE_KEY` by `src/sponsorship.ts` and `src/index.ts`;
  - the legacy `policy` and `resolution` exports by their own unit tests;
  - the `EffectiveUsagePolicy` type by `src/sponsorship.ts`.
- **Tools:** no recovery, historical-reconciliation, migration or operator tool imports or dynamically loads a legacy module. This covers `infra/development/*.mjs`, `tools/db-migrations`, Usage's reconcile and recovery modules, and Story Play's recovery.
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
- **Production entitlement integration not selected.** Current sponsored gameplay is authorized by the server under the selected composition and does not evaluate account-grant eligibility. Whether production adds persisted account grants, and how they are issued, is unselected ([contract](CONTRACT.md#required-behavior)).
- **Shared nonfinancial admission** is not built.
- **Legacy retirement.** Four separate decisions are involved:
  1. Deleting the inactive TypeScript exports.
     - No current code, test outside the package, tool or record depends on them.
     - Remaining local edits: the `EffectiveUsagePolicy` type import in `sponsorship.ts`, the legacy unit tests, the `package.json` exports, and the lint-suppression entries for `policy.ts` and `resolution.ts` (removed by `check:structure --prune`).
  2. Abandoning the historical compatibility semantics.
  3. Modifying or deleting historical records.
  4. Authorizing a historical financial cutover.

  Decision 1 depends on none of the other three, because their meaning is carried by CONTRACT.md and the spending contract, not by this source. Decisions 2–4 depend on the uninventoried deployed state from before DB-RESET-01 and on the [historical liability gate](../../../docs/technical/platform/spending-and-entitlements.md#historical-liability-and-paid-activation). Deleting the source decides none of them.
- **Sponsored check duplication.** At its only consumer the funding-mode argument is constant, and the rule key exists in three source owners.

## Commands

From this package directory, with workspace dependencies installed:

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` compiles `src` and `test` into `build/` and runs `node --test build/test/unit/*.test.js`.
