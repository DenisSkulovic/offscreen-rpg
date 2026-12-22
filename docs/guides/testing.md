# Check and test a change

**Type:** guide. **Task:** Run the repository checks and the tests that cover your change, from the cheapest to the ones that need a database. **Reader:** a contributor or coding agent working in a checkout.

Which proof a change needs is decided by the [verification rule](../../.agents/rules/verification.md); what the checks guarantee is in [engineering system](../system/engineering-environment.md#engineering-system).

## Prerequisites

- Dependencies installed (`pnpm install --frozen-lockfile`); see [run Storyhand locally](fresh-clone-bootstrap.md). Only the database integration tests and the local Admin end-to-end test need Docker.
- `<package>`: the workspace name of the package you changed, as in its `package.json` (for example `@offscreen/web`).

## Steps

1. Test the package you changed. Turbo builds its workspace dependencies first:

   ```sh
   pnpm exec turbo run test --filter=<package>
   ```

   For Web, `pnpm --filter @offscreen/web typecheck` type-checks without a production build, and `pnpm --filter @offscreen/web test:watch` reruns its Vitest tests on save. A package README names any narrower suite, such as the Worker's disposable Temporal test in [`apps/worker`](../../apps/worker/README.md).

2. Run the structure gate while you work and before you hand off:

   ```sh
   pnpm check:structure
   ```

3. Hand off by pushing. The hooks run the checks your change needs; `pnpm install` installs them:
   - **pre-commit:** formatting and lint of the staged files;
   - **pre-push:** the local admission checks: the structure gate, the documentation checks, the lockfile, formatting, every unit's build, typecheck, lint and tests, the dependency rules and coverage.

   Every task is cached by its input hash in a cache all your worktrees share, so a unit whose inputs did not change replays its earlier result in a second or so. Never bypass the hooks: the push hook is what admits a commit to `main`. CI runs on `main` afterwards as detection, and nobody waits for it.

   The whole-repository commands are for diagnosing what CI reports, not for each handoff: `pnpm check` (build, typecheck, lint and unit tests of every unit, as CI's `code` job runs them), `pnpm format:check`, `pnpm lint:deps` and `pnpm docs:check`. None needs PostgreSQL, Docker or a model provider.

4. If you changed authentication or API startup, run the identity checks. They build the closure of `@offscreen/api-integration` and start the API on an ephemeral loopback port; no real GitHub exchange happens.

   ```sh
   pnpm test:auth
   ```

5. If you changed the database package or a migration, run the database integration tests against a throwaway PostgreSQL instance that you started for this run and nothing else uses. It is never this checkout's development database. `<admin-env-file>` is a private file, mode `0600`, holding one line `DB_TEST_ADMIN_URL=<connection URL of that instance's postgres superuser>`:

   ```sh
   set -a; . <admin-env-file>; set +a
   pnpm test:db
   ```

   The tests create randomly named databases and roles, run one at a time and drop only what they created. Read the [database package README](../../packages/foundation/db/README.md) first.

6. If you changed local Admin, run its end-to-end test in a checkout that was never set up (for example a fresh worktree). It needs Docker, creates its own configuration and database, and removes them:

   ```sh
   pnpm exec turbo run build --filter=@offscreen/api... --filter=@offscreen/web^...
   pnpm test:admin:e2e
   ```

7. If you changed a participant journey, the API, the Worker or Web, run the browser journey suite in [`apps/web/e2e`](../../apps/web/e2e). CI does not run it. Its global setup builds and starts the whole stack and stops with `NOT RUN` naming what is missing. It needs, all on loopback and started for this run only:
   - `DB_TEST_ADMIN_URL`: the `postgres` superuser of a throwaway PostgreSQL;
   - `CACHE_TEST_REDIS_URL`: a Redis URL with a named user that is not `default` and a password (for example `redis-server --user e2e on '>secret' '~*' '&*' '+@all' --user default off`), since the API refuses any other;
   - `E2E_S3_ENDPOINT`, `E2E_S3_BUCKET`, `E2E_S3_ACCESS_KEY_ID`, `E2E_S3_SECRET_ACCESS_KEY`: an S3-compatible store with that bucket created, such as the SeaweedFS image in `compose.objects.yaml`;
   - `TEMPORAL_CLI`: the absolute path of the pinned Temporal CLI;
   - no provider credentials in the environment.

   ```sh
   pnpm --filter @offscreen/web test:e2e
   ```

   Recreate the PostgreSQL instance before a rerun: an interrupted run leaves its roles behind and the next one refuses them.

8. If you changed starter content, follow [author starter content](content-package-authoring.md).

## Result

Each command exits 0 and its summary shows no failed test. A skipped or not-run suite is not a pass.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A test passes on stale output | It consumed a build from before your edit | Rebuild the package, or run the test through `turbo run test`, which builds first |
| `pnpm check:structure` blocks | Your change added a structural violation, or unused code | Fix the code; the gate's configuration is not changed in a product change ([code quality](../../.agents/rules/code-quality.md#structure-gate)) |
| `pnpm test:db` refuses or cannot connect | `DB_TEST_ADMIN_URL` is unset or not the `postgres` superuser | Check the private file and the instance |
| `pnpm --filter @offscreen/api test:integration` does not finish | A known hang in the first-story HTTP test ([Story Play](../../packages/domain/story-play/README.md)) | Do not rely on it; it is not part of the checks above |
