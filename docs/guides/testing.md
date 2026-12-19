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

3. Run the repository checks before you hand off:

   ```sh
   pnpm check          # build, typecheck, lint and unit tests of every unit, as CI's `code` job runs them
   pnpm format:check
   pnpm lint:deps
   pnpm docs:check
   ```

   None of these needs PostgreSQL, Docker or a model provider. Every task is cached by its input hash in a cache all your worktrees share. A unit whose inputs did not change replays its earlier result in a second or so, and only the units your change affects really run. `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` run one task kind alone.

   The hooks run the same checks earlier. `pnpm install` installs them:
   - **pre-commit:** formatting and lint of the staged files;
   - **pre-push:** the structure gate, and the build, typecheck, lint and tests of the units your commits affect.

   They warn early and can be bypassed. Never bypass them; `main` accepts only commits on which every required CI check succeeded.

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

7. If you changed starter content, follow [author starter content](content-package-authoring.md).

## Result

Each command exits 0 and its summary shows no failed test. A skipped or not-run suite is not a pass.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A test passes on stale output | It consumed a build from before your edit | Rebuild the package, or run the test through `turbo run test`, which builds first |
| `pnpm check:structure` blocks | Your change added a structural violation, or unused code | Fix the code; the gate's configuration is not changed in a product change ([code quality](../../.agents/rules/code-quality.md#structure-gate)) |
| `pnpm test:db` refuses or cannot connect | `DB_TEST_ADMIN_URL` is unset or not the `postgres` superuser | Check the private file and the instance |
| `pnpm --filter @offscreen/api test:integration` does not finish | A known hang in the first-story HTTP test ([Story Play](../../packages/domain/story-play/README.md)) | Do not rely on it; it is not part of the checks above |
