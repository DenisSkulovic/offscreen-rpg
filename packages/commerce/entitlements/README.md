# Entitlements

**Requirements: [CONTRACT.md](CONTRACT.md).** Cross-package spending obligations: [financial integrity](../../../docs/system/financial-integrity.md). This README is the source map, consumer list, known gaps and verification notes.

`@offscreen/entitlements` holds capability permission and the interpretation of restrictive policy. It is a pure TypeScript library: no I/O, no SQL and no workspace dependency (Zod only). It never spends, reserves or records expense.

## Source map

| Entrypoint | Module | Contents | Standing |
| --- | --- | --- | --- |
| `@offscreen/entitlements` | `src/index.ts` → `eligibility.ts` | `resolveEligibility(request, currentAuthority, decisionTime)` and its types: strict account eligibility | No production consumer |

Emit paths are `dist/src/<module>.js`; tests compile to `build/test/unit/`. Footprint:

- **Production source:** 467 lines (`eligibility.ts` 458, `index.ts` 9).
- **Unit tests:** 685 lines (`eligibility.test.ts`).

The sponsored-allowance check is Usage's (`checkSponsoredAllowance`, with the rule key in `@offscreen/usage`'s `budgets.ts`).

## Consumers

- **No workspace declares the package.**
- **`resolveEligibility`** is used only by this package's own unit tests.
- **Non-import references:**
  - the lint scope in `eslint.config.mjs`;
  - the module graph's `sql-free` rule in `.dependency-cruiser.cjs`, which keeps this source free of database access;
  - Markdown links.

## Persistence

- **Current schema:** this package owns no persisted representation, and no migration defines an entitlement or grant table.
- **Unknown:** whether any database deployed from an earlier schema still holds entitlement rows. This is an explicit limitation, not an assertion that none exist. The [historical liability rule](../../../docs/system/financial-integrity.md#invariants) owns it.

## Known gaps

- **Eligibility not integrated.**
  - The evaluator is proven by offline component tests only.
  - No composer supplies real authority, no account-grant persistence exists, and no native or funded proof has run.
- **Production entitlement integration not selected.**
  - Current sponsored story writing is authorized by the server under the selected composition and does not evaluate account-grant eligibility.
  - Whether production adds persisted account grants, and how they are issued, is unselected ([contract](CONTRACT.md#required-behavior)).
- **Shared nonfinancial admission** is not built.
- **Separately gated.** Retiring stored data, abandoning an applicable restriction, a financial cutover and releasing outstanding liability each need their own authorization ([contract](CONTRACT.md#invariants)).

## Commands

From this package directory, with workspace dependencies installed:

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` compiles `src` and `test` into `build/` and runs `node --test build/test/unit/*.test.js`.
