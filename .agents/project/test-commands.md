# Checks and tests | commands here

**Owns:** the commands that run one check or test in this repository, and what each needs. **Does not own:** when a check is due ([verification](../rules/verification.md)), or the full instructions ([test your changes](../../docs/guides/testing.md)).

## Commands

[Test your changes](../../docs/guides/testing.md) has the commands for tests. Beyond it:

- **Growth of each package:** the [size report](PROJECT.md#commands).
- **Formatting:** `pnpm exec prettier --check <paths>`; `--write` only on files you own.
- **Typecheck:** `pnpm --filter @offscreen/web typecheck` for Web alone; `pnpm exec turbo run typecheck --filter=@offscreen/<package>` builds what it depends on.
- **Unit tests:** `pnpm test:unit --filter=@offscreen/<package>`, not `pnpm --filter <pkg> test:unit` where tests import built `dist`: that does not build first.
- **Repository-wide checks** (`pnpm check`, `pnpm format:check`, the [dependency rules](PROJECT.md#commands)) only when assigned or to diagnose what CI reports.
- **`pnpm test:integration`** only against the services it starts itself, those of `scripts/test-services.sh start`, or a PostgreSQL admin target verified to be isolated and disposable; never a shared or production instance. `pnpm test:e2e` brings its own services and needs only Docker.
- Starting Docker, installing a browser and Story mode are no reflexive verification: know their prerequisites and side effects first.
