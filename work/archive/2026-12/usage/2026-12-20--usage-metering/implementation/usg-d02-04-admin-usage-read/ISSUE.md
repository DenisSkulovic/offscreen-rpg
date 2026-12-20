# USG-D02-04 | Admin and web admin read any number of limits and paged spending

**Type:** Feature
**State:** Done
**Parent:** [USG-D02-E1](../EPIC.md)
**Target branch:** `implementation/usage-metering`
**Branch:** built inside 7f47ccd8e on `change/usg-d02-02-usage-metering-core` (see [02](../usg-d02-02-usage-metering-core/ISSUE.md#construction-record-2026-12-20))
**Selected by:** owner, 2026-12-20 (epic USG-D02-E1, issues 02 to 05)

## Outcome

The Admin usage read and ADW-6 pass with their marks removed; Admin's start-up check covers the new Usage tables; `admin-allowance-grants.sql` grants what the new read needs.

## Requirements

[Admin](../../../../../../../packages/domain/admin/REQUIREMENTS.md) "Usage read" and "Credential isolation"; [web admin](../../../../../../../packages/web/admin/REQUIREMENTS.md) ADW-6.

## Construction record (2026-12-20)

- Admin reads every active limit generically and one page of spending by scope; `GET .../usage/spending?mode=&after=` is the next page (API route added). `MAX_LIMITS`, `LIMIT_SLOTS`, `MAX_SOURCES` and `settledBySource` are gone.
- **Requirement corrected:** "Credential isolation" said the runtime login cannot write the meter, allocation and window tables, which Usage's runtime path must write. It now says what the baselined Usage grants and migration 0025 enforce: no write to limits and limit changes; no delete, truncate or trigger on the ledger tables; no update of window attribution.
- **Pre-existing defect fixed:** `drizzleOf` refused a transaction, so every allowance change answered `outcome_unknown` against a real database (since 43d6276a4). The Admin allowance integration test covers it.
- `admin-allowance-grants.sql` moved here from 02: it is Admin's grant and the hook builds Admin with it.

| Check                                                              | Result                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Admin unit / integration (disposable PostgreSQL)                   | 41 / 9 PASS                                                      |
| web admin                                                          | 78 PASS, 2 todo (ADW-25, ADW-26)                                 |
| apps/web                                                           | 172 PASS                                                         |
| API tests incl. the admin spending route (combined tree d047bcd5b) | 116 PASS, 0 fail, 3 todo; API-68 an expected failure (not built) |
