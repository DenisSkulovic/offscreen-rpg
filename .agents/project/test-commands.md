# Checks and tests | commands here

**Owns:** the commands that run one check or test in this repository, and what each needs. **Does not own:** when a check is due ([verification](../rules/verification.md)), or the full instructions ([test your changes](../../docs/guides/testing.md)).

## Commands

- **Test services:** `scripts/test-services.sh` starts one disposable set for each checkout and names the folder of migrations that test databases are made from (`DB_TEST_MIGRATIONS`). `pnpm test:integration` without a filter starts and removes a set itself when none is named.
- **Which test commands exist:** [test-kinds.check.ts](../../scripts/repo-tools/test-kinds.check.ts) refuses any other.
- **Coverage:** `pnpm test:unit --filter=<package>` writes `coverage/coverage-final.json`, with the counts of each file; `pnpm coverage` compares every unit with its [floor](../../docs/system/engineering-environment.md#invariants).
- **End-to-end cases:** the [list of what is proven](../../apps/web/e2e/README.md); helpers in `apps/web/e2e/fixtures/` (`go`, `reader`, `visit`, `people`, and `control` for the operator) and `apps/web/e2e/screens/`; results in `apps/web/test-results`, in CI in the artifact `end-to-end-results`.
- **Commit messages and hooks:** `node scripts/repo-tools/check-commit-message.ts <message-file>`; `pnpm repo:hooks:install` sets the hooks, and `pnpm install` runs it too, except in CI.
- **Scripted writer, metrics, infrastructure:** the integration file under `infra/` that covers the change.

[Test your changes](../../docs/guides/testing.md) has the commands for tests. Beyond it:

- **Growth of each package:** the [size report](PROJECT.md#commands).
- **Formatting:** `pnpm exec prettier --check <paths>`; `--write` only on files you own.
- **Typecheck:** `pnpm --filter @offscreen/web typecheck` for Web alone; `pnpm exec turbo run typecheck --filter=@offscreen/<package>` builds what it depends on.
- **Unit tests:** `pnpm test:unit --filter=@offscreen/<package>`, not `pnpm --filter <pkg> test:unit` where tests import built `dist`: that does not build first.
- **Repository-wide checks** (`pnpm check`, `pnpm format:check`, the [dependency rules](PROJECT.md#commands)) only when assigned or to diagnose what CI reports.
- **`pnpm test:integration`** only against the services it starts itself, those of `scripts/test-services.sh start`, or a PostgreSQL admin target verified to be isolated and disposable; never a shared or production instance. `pnpm test:e2e` brings its own services and needs only Docker.
- Starting Docker, installing a browser and Story mode are no reflexive verification: know their prerequisites and side effects first.
