# Entitlements

**Requirements: [CONTRACT.md](CONTRACT.md).** Cross-package spending obligations: [spending contract](../../../docs/technical/platform/spending-and-entitlements.md). This README is the source map, consumer list, known gaps and verification notes, as of ENT-SIMP-01 (2026-12-09).

`@offscreen/entitlements` holds capability permission and the interpretation of restrictive policy. It is a pure TypeScript library: no I/O, no SQL and no workspace dependency (Zod only). It never spends, reserves or records expense.

## Source map

| Entrypoint | Module | Contents | Standing |
| --- | --- | --- | --- |
| `@offscreen/entitlements` | `src/index.ts` → `eligibility.ts` | `resolveEligibility(request, currentAuthority, decisionTime)` and its types: strict account eligibility | Built (ENT-D01-01); no production consumer |

Emit paths are `dist/src/<module>.js`; tests compile to `build/test/unit/`. Footprint:

- **Production source:** 467 lines (`eligibility.ts` 458, `index.ts` 9).
- **Unit tests:** 685 lines (`eligibility.test.ts`).

**Retired (ENT-SIMP-01, source only).** The source is preserved at [`1484e630a`](https://github.com/DenisSkulovic/offscreen-rpg/tree/1484e630a10efed178a22ef61695b36976fb4e8d/packages/commerce/entitlements/src):

- the legacy `./policy`, `./resolution` and `./dispatch-authority` subpaths, with their 298 lines of tests;
- the sponsored-allowance predicate (`admitSponsoredFunding`, `SPONSORED_RULE_KEY`). Usage now owns it as `checkSponsoredAllowance`, with the rule key in `@offscreen/usage`'s `budgets.ts`.

The historical semantics and gates of the legacy code are kept in [CONTRACT.md](CONTRACT.md#invariants).

## Consumers

- **No workspace declares the package.** Story Play's dependency was removed with the sponsored check.
- **`resolveEligibility`** is used only by this package's own unit tests.
- **Non-import references:**
  - the lint scope in `eslint.config.mjs`;
  - the module graph's `sql-free` rule in `.dependency-cruiser.cjs`, which keeps this source free of database access;
  - Markdown links.

## Persistence

- **Current schema:** this package owns no persisted representation, and no migration defines an entitlement or grant table.
- **History:** the retired legacy row parsers described Storyteller tables removed by the DB-RESET-01 baseline (`49ce74fce`, 2026-12-03).
- **Unknown:** whether any database deployed before that reset still holds such rows. This is an explicit limitation, not an assertion that none exist. The [historical liability gate](../../../docs/technical/platform/spending-and-entitlements.md#historical-liability-and-paid-activation) owns it.

## Known gaps

- **Eligibility not integrated.**
  - The evaluator is proven by offline component tests only.
  - No composer supplies real authority, no account-grant persistence exists, and no native or funded proof has run ([G-ENT-01/02](../../../docs/technical/platform/verification-programmes.md#authorization-and-eligibility-integration-obligations)).
- **Production entitlement integration not selected.**
  - Current sponsored gameplay is authorized by the server under the selected composition and does not evaluate account-grant eligibility.
  - Whether production adds persisted account grants, and how they are issued, is unselected ([contract](CONTRACT.md#required-behavior)).
- **Shared nonfinancial admission** is not built.
- **Historical gates still held.** Historical data retirement, abandoning applicable historical restrictions, financial cutover and releasing outstanding liability each need their own authorization; source retirement established none of them.

## Commands

From this package directory, with workspace dependencies installed:

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` compiles `src` and `test` into `build/` and runs `node --test build/test/unit/*.test.js`.
