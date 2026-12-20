# USG-D02-05 | Provisioning, recovery and admin end-to-end scripts use the new limit shape

**Type:** Feature
**State:** In review
**Parent:** [USG-D02-E1](../EPIC.md)
**Target branch:** `implementation/usage-metering`
**Branch:** built inside 7f47ccd8e on `change/usg-d02-02-usage-metering-core` (see [02](../usg-d02-02-usage-metering-core/ISSUE.md#construction-record-2026-12-20))
**Selected by:** owner, 2026-12-20 (epic USG-D02-E1, issues 02 to 05)

## Outcome

`usage-operator.mjs` sets limits in the new shape and reads platform limits through Usage's `readPlatformLimits`; `reconcile-held-openrouter-generation.mjs` looks the generation up by the attempt's `host` and refuses an attempt not billed by OpenRouter; `local-admin.e2e.mjs` seeds through Usage's public functions and asserts the new usage read and paged spending.

## Construction record (2026-12-20)

| Check                                                                                | Result                                                                   |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `usage-operator.test.mjs` (includes the real-ledger case on a disposable PostgreSQL) | 14 PASS                                                                  |
| `node --check`, eslint of the changed scripts                                        | PASS                                                                     |
| `test:admin:e2e`                                                                     | NOT RUN: needs the local Compose stack and a browser; at epic acceptance |
