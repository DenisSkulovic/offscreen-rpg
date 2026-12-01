# IF-E1-21 | Assigned proof

Assigned proof matrix (planned); actual offline results are in the closure section below. Exact SHA in actual receipts. Required source proof:

| Finding | Positive | Discriminating negative | Owner |
| --- | --- | --- | --- |
| H01 | realistic both roles incl all immutable SELECT and role INSERT | extra per-right privileges on permitted and unrelated columns, missing/duplicate facts | T01/T02 |
| H03 | actual catalog SQL zero normalizes null and crosses locked callback | nonzero or malformed/missing temp value, no callback | T02 |
| H04 | qualified actual catalog shape, membership/ownership/role/clock facts complete | third-party membership both directions, out-of-public ownership/access, column grant option, unexpected REFERENCES/TRIGGER/MAINTAIN/sequence, malformed/missing/overflow, callback zero | T01/T02 |
| H02 | independently exact generated grants; real migrationsRoles role crossing staged | no table identity SELECT; wrong role/OID and owned excess grant/option/membership refuse with restoration | T03 construction, SQL NOT RUN |

T02 combined build and focused tests per TASKS. T03 and final parent: `pnpm --filter @offscreen/usage-custody test`, `pnpm --filter @offscreen/inference-custody-cli test`, `node --test packages/commerce/usage-custody/dist/test/cross/{openrouter-settlement,recovery-lookup}.test.js`, `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`, `node --check` changed MJS, `git diff --check`. Rebuild affected typed package if changed after T02. Exact results, zero regression, changed paths and SHA; no per-child full battery. No role SQL, Docker, Temporal or paid calls until separate owner authorization. Real migrationsRoles/catalog and IF20 unproved-publication crossing are mandatory later; 25 SQL segments/5 native groups NOT RUN. No final release until independent corrective source acceptance after IF22.

## Final closure (offline source proof only, 2026-12-01)
Worktree `offscreen-rpg-if-e1-21`, source HEAD `55125428c` (T01 `962eaed6a`, T02 `4ab36a941`, T03 55125428c), base `b32110c8e` (target with IF22 planning documents preserved). Parent-run; worker claims re-run independently. Observed model: Sonnet 5.5.

| Command | Exit | Result |
|---|---|---|
| `turbo run build` (usage-custody, inference-custody-cli, inference, with dependencies; story-engine built for authority tests) | 0 | PASS |
| `pnpm --filter @offscreen/usage-custody test` | 0 | 333/333 (was 228) |
| `pnpm --filter @offscreen/inference-custody-cli test` | 0 | 10/10 |
| cross openrouter-settlement + recovery-lookup | 0 | 3/3 |
| `qualify.test.mjs` | 0 | 125/125 (was 120) |
| `node --check` fixture-db, sql-cases, qualify.test, native-cases, qualify; `git diff --check` | 0 | |

Dispositions: T01 effective matrix and realistic pure tests done; T02 strict catalog producer and real locked-entry offline transcript done; T03 owned fixture grants and role discriminators done (offline). IF-SA-H01, H03, H04 closed in source; H02 closed in fixture construction. Prior IF-E1-17..20 proof matrices and the full-battery receipts are preserved and were not repeated; no production role change, schema, dependency or export.
NOT RUN: all catalog SQL against PostgreSQL; the real `migrationsRoles` crossing (both roles absent-UUID `invalid-binding`), the three owned-grant negatives with restoration, the in-owned-DB wrong-OID proof; the IF-E1-20 unproved-publication crossing; all 25 SQL segments and 5 native groups.
Unverified live assumptions: `has_*_privilege` strings including `WITH GRANT OPTION` and MAINTAIN (PG17+); node-pg types for `oid::bigint` (string) and `count(*)::int`; admin role can issue the GRANT/REVOKE statements; `migrationAdminRole` resolves to `verify_runtime`; the broadened refusal scope (any membership edge touching either role, any non-system schema USAGE, `pg_proc` ownership) does not refuse a legitimate disposable fixture role; 120s group timing. Held: IF22 (deadline correction) is not commissioned; independent final source acceptance Pass 02 follows IF22.
