# ENT-SIMP-01 | Entitlements simplification

**State:** Done (2026-12-09). The independent built-result review ACCEPTED `83a694de4` with no Critical or High findings ([review record](REVIEW.md)). Before closure, current main (USG-SIMP-02 and others) was merged in, and M01 corrected the G-ENT-01/02 and ENT-M02 row of the verification programmes to separate the source-only export retirement from historical state retirement and financial cutover. Squash-joined to `main` at `3d1acf53e` (landed SHA in the [archive ledger](../../README.md)).
**Kind:** implementation (compact direct).
**Approval and owner:** commissioned 2026-12-09 by the owner through the coordinating ChatGPT session. Source-only retirement of the legacy Entitlements modules was owner-authorized the same day, separately from any historical financial cutover ([ENT-REQ-01 review record](../2026-12-09--ent-req-01-entitlements-requirements/REVIEW.md)).
**Executor and base:** Claude Code (Sonnet). Base `main` `1484e630a` (ENT-REQ-01 landed at `7c4bd5e17`).
**Planner admission:** compact direct work; this file alone. Pre-join review: an independent built-result review.

> **Current-source maps:** [Entitlements README](../../../../../../packages/commerce/entitlements/README.md), [Usage README](../../../../../../packages/commerce/usage/README.md).
> **Governing requirements:**
>
> - [Entitlements requirements](../../../../../../packages/commerce/entitlements/CONTRACT.md);
> - [Usage requirements](../../../../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior), which hold the sponsored allowance;
> - the [spending contract](../../../../../../docs/technical/platform/spending-and-entitlements.md).
>
> **Scope:**
>
> - Change: source and tests in Entitlements, Usage and Story Play, plus their documents.
> - Unchanged: schema, migration, digest, persisted format and historical record.
> - Not used: provider call, owner database, operational activation.

## Outcome

- **Entitlements** holds only its accepted pure eligibility evaluator.
- **Usage** owns the sponsored allowance end to end: the rule key, the plain-lifetime shape, the admission check, administration and historical reads.
- **Story Play** makes the same check at the same authority checkpoint, with the same refusals.

## Mechanism

**Transferred to Usage (T01).**

- **`src/budgets.ts`** now owns `SPONSORED_RULE_KEY` and `isPlainLifetime`.
  - `isPlainLifetime` requires `window.kind === 'lifetime'` and `selector === undefined`.
  - It is deliberately stricter than the generic `isUnfiltered`, which treats an empty selector as unfiltered for the mandatory caps.
- **`src/composition/admission.ts`** adds the pure `checkSponsoredAllowance(accountRules: readonly MoneyRule[])`, exported through `@offscreen/usage/composition`.
  - It admits only when exactly one rule matches.
  - Zero matches refuse with `sponsored_rule_missing`; several refuse with `sponsored_rule_ambiguous`.
  - **Deviation:** the brief placed the check in `budgets.ts`. That file would have grown from 288 to 325 lines, a new violation of the 300-line limit, so the check sits beside the other admission checks. The key and the predicate stay in `budgets.ts`, as selected.
- **Reuse.** `account-administration.ts` and `composition/expense-read.ts` now use these two definitions instead of their private `ALLOWANCE_RULE_KEY` and `isPlainLifetime` copies.
  - `expense-read`'s inline shape test becomes `isPlainLifetime(rule)`, with the same result.
- **Story Play.**
  - `writing/usage.ts` calls `checkSponsoredAllowance(money.accountRules)` where it previously called `admitSponsoredFunding`, at the same point after `discoverMonetaryPolicy`.
  - The constant funding-mode argument is gone.
  - The `fundingMode: 'sponsored'` literal inside the admission evidence digest is unchanged, so persisted digests do not move.
- **Refusal vocabulary.**
  - `sponsored_rule_missing` and `sponsored_rule_ambiguous` are kept.
  - `funding_mode_not_sponsored` is dropped. The census found it only in the deleted Entitlements module and its own test. Story Play could never produce it, and no refusal table or API mapping names it.

**Retired from Entitlements (T02).**

- **Source:** `src/policy.ts`, `src/resolution.ts`, `src/dispatch-authority.ts` and `src/sponsorship.ts`.
- **Exports:** the `./policy`, `./resolution` and `./dispatch-authority` subpaths, and the sponsorship exports in `src/index.ts`.
- **Tests:** `policy`, `resolution` and `sponsorship`. Their witnesses are transferred to Usage below.
- **Dependencies:** Story Play's `@offscreen/entitlements` dependency and its lockfile entry (via `pnpm install --offline`). The census at `1484e630a` found no other consumer.
- **Suppressions:** two entries for the deleted files, removed by `check:structure --prune`.
- **Kept:** the ESLint scope and the dependency-cruiser `sql-free` rule, because they still govern the retained source.

**Retained.** `src/eligibility.ts`, its root exports and its complete 685-line test suite.

**Unchanged.**

- strict policy parsing and duplicate-key validation;
- the finance transaction, authority ordering and revision checks;
- affordability, operation digests, settlement and historical projections;
- generic mandatory-rule validation and monetary-policy discovery.

## Footprint

| Lines                                 | Added | Removed                |
| ------------------------------------- | ----- | ---------------------- |
| Production source                     | 58    | 719 (Entitlements 703) |
| Tests                                 | 69    | 351                    |
| Manifests, lockfile, suppressions     | 0     | 29                     |
| Documentation (excluding this record) | 43    | 80                     |

Entitlements falls from 1,170 to 467 production lines and from 1,036 to 685 test lines.

## Proof

**Results.**

| Check                                               | Result                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entitlements build, typecheck, unit                 | PASS; unit 86/86 (eligibility only; was 102 with the retired tests)                                                                                                                                                                                                                                                                                  |
| Cold export                                         | `dist/src` holds only `index` and `eligibility`. The root exports `resolveEligibility`, which works. `./policy`, `./resolution` and `./dispatch-authority` give `ERR_PACKAGE_PATH_NOT_EXPORTED`, and Story Play no longer resolves the package.                                                                                                      |
| Usage build, typecheck, unit                        | PASS; unit 101/101, including 5 new sponsorship tests                                                                                                                                                                                                                                                                                                |
| Usage native on owned disposable PostgreSQL 18      | `account-administration` 10/10 (allowance publication); `expense-read` 9/9 (historical allowance interpretation)                                                                                                                                                                                                                                     |
| Story Play build, typecheck                         | PASS                                                                                                                                                                                                                                                                                                                                                 |
| Story Play unit                                     | 407/412. The 5 failures are all in `usage-binding.test.ts`: its fake transaction lacks `selectDistinctOn`, used by Usage's `discoverMonetaryPolicy`. Untouched main `1484e630a` fails the same 5 (18 run, 13 pass), so they are a baseline failure, not a regression, and are not repaired here. The active USG-SIMP-02 branch edits that test file. |
| Story Play native on owned disposable PostgreSQL 18 | `live-sponsorship-only-launch` 8/8; `launch-admission` 23/23; `live-activate-qualification` 5/5 (zero allowance refuses with `insufficient_allowance`); `inspection-expense` 8/8. The disposable container is removed.                                                                                                                               |
| `check:structure` (with `--prune`)                  | PASS against `1484e630a`                                                                                                                                                                                                                                                                                                                             |
| `lint:deps`                                         | 0 errors; 40 warnings, none in a touched file                                                                                                                                                                                                                                                                                                        |
| Docs                                                | prettier, `docs:links`, `docs:orphans`                                                                                                                                                                                                                                                                                                               |
| Reconciled tree (after merging main `d33284482`)    | Entitlements, Usage, Story Play typecheck PASS; unit 86/86, 101/101, 417/417 (`usage-binding` 18/18); `check:structure` PASS; `lint:deps` 0 errors; docs prettier, `docs:orphans` PASS; `docs:links` adds only the pre-existing AUTHN-REQ-01 heading warning in `first-story-experience/E2-CANDIDATE.md`                                             |

**Sponsorship witnesses added in Usage (`test/unit/budgets.test.ts`).**

- Exactly one plain lifetime rule with the key admits, alongside an unrelated rolling rule.
- A missing named rule refuses even when another unfiltered lifetime rule exists. That rule still satisfies `mandatoryRuleGap`, which shows the two predicates differ.
- The named rule refuses with a rolling or local-day window, with an empty selector `{}`, or with a populated selector. An empty selector still counts as unfiltered for the mandatory cap.
- Duplicate matching rules are ambiguous at the pure boundary.
- A zero allowance passes the shape check, but `firstFailingRule` refuses any positive need.

**Limitations.**

- On the reviewed candidate, the Story Play unit witness for `sponsored_rule_missing` sat inside the then baseline-failing `usage-binding` test. On the reconciled tree (after USG-SIMP-02's fixture correction) Story Play unit passes 417/417, `usage-binding` 18/18 including that witness.
- Native results are those of the reviewed candidate. Reconciliation changed only import lines and docs, not the sponsorship execution path, so no native witness was repeated.
- The whole Usage and Story Play native suites were not rerun, only the focused files above.

## Overlap

**USG-SIMP-02** joined first (`e1753344e`). Reconciliation was textual: Story Play's `writing/usage.ts` keeps USG-SIMP-02's lane read through `findUsageLane` (its `drizzle-orm` import is gone) and this Change's `checkSponsoredAllowance` import in place of `admitSponsoredFunding`; the Usage README keeps both Changes' composition exports and source-map rows. USG-SIMP-02's corrected `usage-binding` fixtures now pass, so the Story Play `sponsored_rule_missing` witness runs green on the reconciled tree.

## Historical custody still held

The following stay gated, each in its own right:

- historical data retirement;
- abandoning any applicable historical restriction;
- financial cutover;
- releasing outstanding liability;
- G-ENT-01/02;
- every financial, native and funded activation gate.

Unknown state in databases deployed before DB-RESET-01 remains an explicit limitation. The retired source is preserved as provenance at `1484e630a`.

## Reconciliation ledger

| Affected selected claim/heading                                                        | Authority           | Target delta                                                                                                | Source delta & inspected SHA             | Status/evidence tier | Negative proof                                                                          | Map/link update |
| -------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------- | --------------------------------------------------------------------------------------- | --------------- |
| Usage `REQUIREMENTS.md` allowances                                                     | technical (package) | changed: exact sponsored rule shape, refusals, zero headroom                                                | `budgets.ts`, `composition/admission.ts` | unit, native         | no fallback on missing or ambiguous                                                     | Usage README    |
| Entitlements `CONTRACT.md`                                                             | technical (package) | changed: sponsored check points to Usage; legacy source retired with a provenance link                      | source deleted @ `1484e630a`             | cold export          | invariants unchanged                                                                    | README          |
| Entitlements README                                                                    | source map          | changed: retained evaluator, retired source, consumers, footprint                                           | —                                        | source-observed      | historical gates stated as held                                                         | —               |
| Spending contract                                                                      | technical           | changed: legacy-export sentence now records source retirement                                               | —                                        | reviewed             | cutover gates unchanged                                                                 | —               |
| Story Play `REQUIREMENTS.md` dependency table                                          | technical (package) | changed: Entitlements row removed                                                                           | `package.json`                           | census               | —                                                                                       | —               |
| `packages/README.md`, `commerce/README.md`, `pricing/README.md`, ENT-D01 design README | indexes             | changed: exports and responsibilities                                                                       | —                                        | reviewed             | —                                                                                       | —               |
| Verification programmes, G-ENT-01/02 and ENT-M02 row (M01)                             | technical           | changed: source-only export retirement distinguished from historical state retirement and financial cutover | —                                        | reviewed             | census, reservation equivalence, exclusive custody and activation obligations unchanged | —               |
