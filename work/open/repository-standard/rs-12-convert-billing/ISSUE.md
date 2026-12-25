# RS-12 | Billing follows the one format

**Type:** Refactor
**State:** Done
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/convert-billing`
**Selected by:** owner, 2026-12-25: bring the backend code to the standard before any new feature

## Outcome

`packages/commerce/billing` has its requirements, SQL, tests and code in the one format, and lint holds it there.

## Requirements

- **Kind of change:** maintenance against [the set](../../../../packages/commerce/billing/REQUIREMENTS.md), whose first step rewrites the text into the format, with one small change of an internal contract: the answers of the services name their outcome in `kind`. What an account, a payer or Stripe is promised does not change, and neither do the codes over HTTP.
- **Defect found by the split:** the sweep reports an event whose tenth attempt fails with the error's code, not with `event_given_up` as the set always said (BIL-88, BIL-119).
- **Reworded, because the old text contradicted itself or the code:** a session is read from Stripe again from one minute before its expiry (BIL-9, BIL-58); refreshing and reconciling start no new Customer operation, but may send a pending one again (BIL-50); a pending checkout is resolved by a refresh, but does not lift the quiet period (BIL-106, BIL-110); every `409` leaves the outcome unknown (BIL-61); a session event moves only an operation in flight (BIL-20, BIL-92); a later sweep takes a failed item again only while it is still due (BIL-122).
- **Settled by the tech lead, as statements for what the code did and no text said:** BIL-134 to BIL-140 and the definition in BIL-102. Each is the safe answer: nothing unexpected from Stripe is handed out, and no path starts a second paid subscription.
- **Changed on purpose:** a Customer mapped to another account is refused, where its id was used before (BIL-141); a failed search keeps the operation and its saved error, where a create was sent again or a second Customer could follow (BIL-142); a failed refresh goes to the injected logger as a warning, not to the console (BIL-111). BIL-30 names the four tables that have the column, because operations have none.
- **Open question:** retention after account deletion, which waits for the owner, in the set.

## Scope

- **In scope:** the package, and the consumers of what changes: the API, the membership page, the migration registry and the release definition.
- **Out of scope:** the values stored in Billing's tables, whose change needs a migration; what is sent to Stripe; the known gaps in the package's README.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                            |
| ------------- | ----------- | --------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No participant sees a difference                                                                                |
| System        | Unchanged   | [Customer payments](../../../../docs/system/financial-integrity.md#required-behavior) stand                     |
| Component     | Changed     | Billing: format and split statements; citations in the API, the membership page and the development environment |
| Related pages | Changed     | A citation in the README of the release definition                                                              |

## Plan

1. The requirement set.
2. The tests in the one form, renamed with the statements they prove.
3. The code and its consumers, until they pass.

## Verification plan

- **Acceptance criteria:** the strict lint, the trace check and every test of the package pass; the unit and integration tests of its consumers pass.
- **Checks:** those, then the push checks.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Source        | 500            | 500              | 1008         | 714            |
| Tests         | 1500           | 1500             | 4085         | 2907           |
| Documentation | 450            | 120              | 400          | 110            |

## Progress

- 2026-12-25: started.
- 2026-12-25: the set has 142 statements where it had 35. Strict lint of the package 0. Billing 349 unit and 32 integration cases, the API 285 and 98, the membership page 67: all PASS. Of 35 deliberate breaks the tests caught 34 at once, and the last after a new assertion.
- 2026-12-25: independent review: accept, no Critical or High finding; its three Medium and four Low findings are corrected. Browser tests NOT RUN here, CI runs them; the Stripe sandbox NOT RUN.
