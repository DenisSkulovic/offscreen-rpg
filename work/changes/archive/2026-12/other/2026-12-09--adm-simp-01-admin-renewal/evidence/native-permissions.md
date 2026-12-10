# ADM-SIMP-01 | native login-check witnesses

**Run:** 2026-12-09, candidate source of `change/adm-simp-01-admin-renewal` (base `main` `1484e630a`), built `@offscreen/admin` and `@offscreen/db`.
**Target:** an owned disposable PostgreSQL 18 started with `node infra/development/disposable-postgres-18.mjs print-start` (`offscreen-live-act-a76af380`, loopback), removed by that exact name afterwards.
**Method:** Usage's compiled native fixture (`connectAdmin`, `provision(admin, 'dev')`, `migrate()`, `createAllowanceRole`) built database `game` with the real migration history, the real role bootstrap and the real `admin-allowance-grants.sql`. Each case below changed the catalog as `postgres`, ran `checkRuntimeDatabaseRole` or `checkAllowanceDatabaseRole` on a connection of the named login, then undid the change. One-off evidence; not a retained test.

| Case                | Login checked                                                        | Result                                                                                               |
| ------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Correct logins      | `game_runtime`; `game_admin_allowance`                               | no problem; no unexpected or missing right                                                           |
| Wrong role          | runtime check as `game_migrate`                                      | refused: not connected as `game_runtime`, audit readable, finance writable and owned                 |
| Wrong role          | allowance check as `game_runtime`                                    | refused: wrong identity and attributes, 1,018 unexpected rights, every expected column right missing |
| Missing right       | allowance without `SELECT (revision)` on `usage_account`             | missing `column public.usage_account.revision SELECT`                                                |
| Missing right       | runtime without `INSERT` on the audit                                | "the audit table is missing or cannot be inserted into"                                              |
| Table-wide grant    | allowance `SELECT` on `usage_lane`                                   | unexpected table right and the four ungranted columns                                                |
| Column grant        | allowance `UPDATE (enabled)` on `usage_account`                      | unexpected `column public.usage_account.enabled UPDATE`                                              |
| Through PUBLIC      | `SELECT` on `usage_attempt` to PUBLIC                                | allowance: unexpected table and ungranted columns                                                    |
| Through PUBLIC      | `INSERT (reason)` on `usage_admin_action` to PUBLIC                  | runtime: `public.usage_admin_action can be written`                                                  |
| Audit read          | runtime `SELECT (outcome)` on the audit                              | "the audit table can be read, changed or emptied"                                                    |
| Trigger             | runtime `TRIGGER` on `usage_policy_revision`                         | `public.usage_policy_revision can be written` (newly detected)                                       |
| Membership          | a new role granted to each login                                     | allowance: `role membership`; runtime: "a member of another role"                                    |
| Grant option        | allowance `SELECT (id) ... WITH GRANT OPTION`                        | unexpected `... SELECT WITH GRANT OPTION`                                                            |
| Grant option        | runtime audit `INSERT WITH GRANT OPTION`                             | "the audit insert right can be passed on" (newly detected)                                           |
| Ownership           | the audit table owned by `game_runtime`                              | audit readable, insert passable, "admin.access_audit is owned by the login" (newly detected)         |
| Security definer    | a `SECURITY DEFINER` function in `public`, executable through PUBLIC | runtime: "security definer function ... can be run" (newly detected)                                 |
| Parameter privilege | `SET ON PARAMETER work_mem` to the allowance login                   | unexpected `parameter privilege` (newly detected)                                                    |

The script's own undo of the ownership case left the runtime login without its explicit audit `INSERT` (an ownership transfer moves the grant), which the final check reported; the fixture's role drop then failed on remaining dependencies. Both are artifacts of the one-off script, not of the checks; the cluster was removed.

Usage's native `account-administration` suite (10/10) then ran on a second owned disposable PostgreSQL 18 (`offscreen-live-act-a1bab445`), removed by that exact name afterwards.
