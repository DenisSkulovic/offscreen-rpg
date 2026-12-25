# RS-09 | Sign-in follows the one format

**Type:** Refactor
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/convert-authn`
**Selected by:** owner, 2026-12-25: bring the backend code to the standard before any new feature

## Outcome

`packages/platform/authn` has its requirements, SQL, tests and code in the one format, and lint holds it there.

## Requirements

- **Kind of change:** requirements change, small. Everything not listed here is maintenance against [the set](../../../../packages/platform/authn/REQUIREMENTS.md).
- **Changed:** a failed removal of expired sessions is reported to the host's logger (AN-84); an equal tag is no refusal instead of `ok` (AN-76); the session read names the user once (AN-17); the reads for administration are named by what they promise (AN-31, AN-32).
- **Open questions:** the erasure of accounts, as before.

## Scope

- **In scope:** the package, and the consumers of what changes: API, Admin and the end-to-end sign-in fixture.
- **Out of scope:** the display settings, which stay intended and not built; the generated table file.
- **Removed or replaced:** the actor beside the user in a session read; the handling of several users with one email, which the unique column excludes; the option `appName`, which only the SDK's unused second factor reads.

## Specification impact

| Specification | Disposition | Evidence or decision                                                    |
| ------------- | ----------- | ----------------------------------------------------------------------- |
| Product       | Unchanged   | No participant sees a difference                                        |
| System        | Unchanged   | [Authentication](../../../../docs/system/identity-and-access.md) stands |
| Component     | Changed     | Authn: format, split statements, and the changes above                  |
| Related pages | Changed     | The package's README                                                    |

## Plan

1. The requirement set.
2. The tests in the one form, which fail on the changed statements.
3. The code and its consumers, until they pass.

## Verification plan

- **Acceptance criteria:** the strict lint, the trace check and every test of the package pass; the unit tests of API and Admin and the API's sign-in integration test pass.
- **Checks:** those, then the push checks.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Source        | 250            | 250              |              |                |
| Tests         | 1100           | 1200             |              |                |
| Documentation | 400            | 200              |              |                |

## Progress

- 2026-12-25: under the strict lint the package had 162 departures.
