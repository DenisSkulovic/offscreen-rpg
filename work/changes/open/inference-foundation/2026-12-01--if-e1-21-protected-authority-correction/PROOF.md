# IF-E1-21 | Assigned proof

Planned, not executed. Exact SHA in actual receipts. Required source proof:

| Finding | Positive | Discriminating negative | Owner |
| --- | --- | --- | --- |
| H01 | realistic both roles incl all immutable SELECT and role INSERT | extra per-right privileges on permitted and unrelated columns, missing/duplicate facts | T01/T02 |
| H03 | actual catalog SQL zero normalizes null and crosses locked callback | nonzero or malformed/missing temp value, no callback | T02 |
| H04 | qualified actual catalog shape, membership/ownership/role/clock facts complete | third-party membership both directions, out-of-public ownership/access, column grant option, unexpected REFERENCES/TRIGGER/MAINTAIN/sequence, malformed/missing/overflow, callback zero | T01/T02 |
| H02 | independently exact generated grants; real migrationsRoles role crossing staged | no table identity SELECT; wrong role/OID and owned excess grant/option/membership refuse with restoration | T03 construction, SQL NOT RUN |

T02 combined build and focused tests per TASKS. T03 and final parent: `pnpm --filter @offscreen/usage-custody test`, `pnpm --filter @offscreen/inference-custody-cli test`, `node --test packages/commerce/usage-custody/dist/test/cross/{openrouter-settlement,recovery-lookup}.test.js`, `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`, `node --check` changed MJS, `git diff --check`. Rebuild affected typed package if changed after T02. Exact results, zero regression, changed paths and SHA; no per-child full battery. No role SQL, Docker, Temporal or paid calls until separate owner authorization. Real migrationsRoles/catalog and IF20 unproved-publication crossing are mandatory later; 25 SQL segments/5 native groups NOT RUN. No final release until independent corrective source acceptance after IF22.
