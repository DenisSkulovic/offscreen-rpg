# Dependency patches

pnpm applies these via `patchedDependencies` in `pnpm-workspace.yaml` on every install. Prefer a fixed upstream release over a patch. Each file here is temporary custody for a known defect until that release lands.

## `drizzle-orm@0.45.2.patch`

**Why:** Unpatched `drizzle-orm@0.45.2` node-postgres `transaction()` mishandles pooled connections: it can return a broken client to the pool, treat an acknowledged ROLLBACK as success, and fail to destroy unhealthy connections after a failed BEGIN or ambiguous COMMIT.

**What it changes:** Only top-level `node-postgres/session.cjs` and `session.js`. Require acknowledged BEGIN/COMMIT, refuse ROLLBACK-as-success, listen for active-client errors, release once, and destroy (`release(true)`) when the connection is uncertain or broken.

**Authority:** [PostgreSQL and database execution](../docs/technical/platform/database-infrastructure.md) (DB-D01 native runtime target). Stable-first: install a compatible upstream artifact that passes the same CJS/ESM regressions when one exists; keep this exact-version patch until then.

**Remove when:** A compatible stable `drizzle-orm` (or later pin) passes both module-format transaction regressions without this patch. Delete the file, drop the `patchedDependencies` entry, and reinstall so the lock no longer records a patch hash.
