# IF-E1-21 | Source anchors

Frozen baseline `71dd72206117f5e2bc02784994660e946798f7ad`. C = `packages/commerce/usage-custody`; H = `tools/verification/suites/packages/inference`. The owning authority is [OPERATOR-QUALIFICATION-CONSTRUCTION §1.1–1.2](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md), not a new role model.

| Finding | Actual source | Selected change |
| --- | --- | --- |
| H01 | C/src/storage.ts:348–535 `validateProtectedSession`, `hasAnyColumnPrivilege`; C/test/authority.test.ts:258–350 `columnRowsForTable`, `baseSessionSnapshot`; C/test/operator.test.ts:194–~267 duplicate fixture | exact independent per-right effective matrix, complete typed facts; share test fixture helper |
| H03/H04 | C/src/storage.ts:311–345 `readBoolean`, `readString`, `readNumber`, `asRows`; 537–853 `loadSessionCatalog`; 890–971 `verifyProtectedSession`, `createCustodyStore::runLocked` | strict fact decoding, temp OID normalization, both endpoints of protected membership, user object ownership and schema privileges, full qualified relation/column census, effective grant options |
| H02 | H/fixture-db.mjs:76–140 `LEGACY_READ`, `MUTABLE`, `buildRoleGrantStatements`; 426 setup grant loop | full read only for 17 finance/source tables; identity columns only; explicitly schema-qualified identifiers; no broader mutation rights |
| Role proof | H/sql-cases.mjs:152–193 `migrationsRoles`; H/fixture-db.mjs:1498–1510 `asRole`, `wrongRoleOrDatabase`, 1548 `ports`; C/src/recovery.ts:1220–1255 `inspectOperationLocked` | actual locked entry returns `invalid-binding` for absent valid UUID on legitimate role; forbidden variants refuse `not-authorized`; no connection to an unowned database |
| Fixtures | C/src/schema/index.ts nine table exports, @offscreen/story-persistence/{storyteller,generations,stories}; C/package.json existing deps `drizzle-orm`, story-persistence; identity user required id plus forbidden name/email columns | build representative effective data from real schema descriptors and explicit user identity examples; no dependency changes |

Do not alter `runLocked` lock, role-method map, managed transaction timeouts, SQL financial transitions, or accepted migrations. Catalog SQL uses PostgreSQL 17/18 capability including MAINTAIN; unsupported version refuses. No direct runtime access to migration admin.
