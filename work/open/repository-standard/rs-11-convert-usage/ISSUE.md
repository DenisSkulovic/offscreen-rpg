# RS-11 | Usage follows the one format

**Type:** Refactor
**State:** Done
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/convert-usage`
**Selected by:** owner, 2026-12-25: bring the backend code to the standard before any new feature

## Outcome

`packages/commerce/usage` has its requirements, SQL, tests and code in the one format, and lint holds it there.

## Requirements

- **Kind of change:** requirements change, small: names only. Everything not listed here is maintenance against [the set](../../../../packages/commerce/usage/REQUIREMENTS.md), whose first step rewrites the text into the format.
- **Changed:** every answer names its outcome in `kind` instead of `status`; a refusal is `refused` with a `code` instead of `denied` with a `reason`; `commit_unknown` instead of `commitUnknown`; `findOperation` and `findPlatformFreeze`, because they answer nothing when there is nothing; `readDeliverability` and `readAttemptClearance`, because a method begins with a verb.
- **Reworded, because the old text contradicted itself or the code:** retiring a limit refuses no new operation by itself (USG-8); an operation admitted while a limit was retired is missing only from the windows of an elapsed limit (USG-61); the account's limits refuse before the platform's (USG-10); a settled attempt that is settled again is not refused (USG-28).
- **Written down, from sources outside the set:** what the database role of the applications cannot do, from the threat model and AD-32; the bounds of an operator and a reason, on which Admin relies.
- **Settled here, as the code does it:** unknown operations and attempts are refused by name (USG-272, USG-273); a failing read passes on the database's error (USG-274); a route part holds no U+001F (USG-271); the account list moves its page limit into range (USG-275).
- **Open questions:** none.

## Scope

- **In scope:** the package, and the consumers of what changes: Story Play, model execution, Admin, the provisioning scripts and the end-to-end support.
- **Out of scope:** the values stored in Usage's tables, whose change needs a migration; the known gaps in the package's README.

- **Found, not changed:** the time recorded with a freeze is the start of its transaction, up to the lock wait of one second before the freeze holds; the time of a limit change is read under the lock. The API still maps a thrown `status: 'commitUnknown'`, which nothing throws: for its own conversion.
- **Removed or replaced:** the repository that both read and moved the meters, by one for each; exports that nothing imports; a second check of the length of a cost, which the money parser makes.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                            |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No participant sees a difference                                                                                                |
| System        | Unchanged   | [Financial integrity](../../../../docs/system/financial-integrity.md) stands; a citation names the statement that was split off |
| Component     | Changed     | Usage: format and split statements; citations in Story Play, model execution and Admin                                          |
| Related pages | Changed     | Citations in the threat model and in cost control                                                                               |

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
| Source        | 1500           | 1500             | 2822         | 2291           |
| Tests         | 5000           | 5000             | 12571        | 6655           |
| Documentation | 700            | 250              | 624          | 205            |

## Progress

- 2026-12-25: started.
- 2026-12-25: under the strict lint the package had 1,106 departures; none is left.
- 2026-12-25: independent review: accepted, with five Low findings, all corrected.
- 2026-12-25: unit 817 and integration 120 passed on the code of `main`, and so did the unit and integration tests of Model Execution, Story Play, Admin and the API, and the unit tests of Billing, the Worker, the Admin pages and the operator scripts. The browser journeys were NOT RUN before the landing; CI runs them after it. Of 283 single changes tried in spending, reports and the fake, 95 were seen caught by a named case; for 185 the failing case was not identified, so they prove nothing.
