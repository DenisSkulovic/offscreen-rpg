# Check and test a change

**Type:** guide. **Task:** Run the repository checks and the tests that cover your change, from the cheapest to the ones that need running services. **Reader:** a contributor or coding agent working in a checkout.

Which proof a change needs is decided by the [verification rule](../../.agents/rules/verification.md); what the checks guarantee is in [engineering system](../system/engineering-environment.md#engineering-system).

## Prerequisites

- Dependencies installed (`pnpm install --frozen-lockfile`); see [run Storyhand locally](fresh-clone-bootstrap.md). Only integration and end-to-end tests need Docker.
- `<package>`: the workspace name of the package you changed, as in its `package.json` (for example `@offscreen/web`).

## Steps

1. Run the unit tests of what you changed. Each form builds what it needs first:

   ```sh
   pnpm test:unit --filter=<package>
   ```

   Without a filter the command runs every unit, and `pnpm test:unit:root` runs the tests of `infra/`, `scripts/`, `work/` and `.cursor/`. For one file of a built package whose tests are not compiled, run `node node_modules/@offscreen/config/bin/unit-test.mjs <file>` in the package. For Web, `pnpm --filter @offscreen/web typecheck` type-checks without a production build, and `pnpm --filter <package> exec vitest` reruns a web package's tests on save.

2. Run the structure gate while you work and before you hand off:

   ```sh
   pnpm check:structure
   ```

3. Hand off by pushing. The hooks run the checks your change needs; `pnpm install` installs them:
   - **pre-commit:** formatting and lint of the staged files;
   - **pre-push:** the local admission checks: the structure gate, the documentation checks, the lockfile, formatting, every unit's build, typecheck, lint and unit tests, the dependency rules and coverage.

   Every task is cached by its input hash in a cache all your worktrees share, so a unit whose inputs did not change replays its earlier result in a second or so. Never bypass the hooks: the push hook is what admits a commit to `main`. CI runs on `main` afterwards, with the integration and end-to-end tests that no hook runs, as detection, and nobody waits for it.

   The whole-repository commands are for diagnosing what CI reports, not for each handoff: `pnpm check` (build, typecheck, lint and unit tests of every unit), `pnpm format:check`, `pnpm lint:deps` and `pnpm docs:check`. None needs PostgreSQL, Docker or a model provider.

4. Run the integration tests that your change can break: the package's own when you changed what it asks of PostgreSQL, Redis, Temporal, object storage, a process or a socket, and `@offscreen/api-integration` when you changed authentication or API startup. The first line starts a disposable set of services for this checkout and names them in environment variables; the last removes them:

   ```sh
   eval "$(scripts/test-services.sh start)"
   pnpm test:integration --filter=<package>
   scripts/test-services.sh stop
   ```

   `pnpm test:integration:root` runs the infrastructure and repository tools' tests, which need Helm and Helmfile, and `pnpm test:integration` runs every unit's, one unit after another. Start a new set after an interrupted run: it leaves its roles behind and the next one refuses them.

5. If you changed the design system, its component tests need Chromium once (`pnpm --filter @offscreen/design-system exec playwright install chromium`):

   ```sh
   pnpm test:integration --filter=@offscreen/design-system
   ```

6. If you changed local Admin, run its end-to-end test in a checkout that was never set up (for example a fresh worktree). It creates its own configuration and database, and removes them:

   ```sh
   pnpm test:e2e:root
   ```

7. If you changed a participant journey, the API, the Worker or Web, run the browser journeys in [`apps/web/e2e`](../../apps/web/e2e) against the services of step 4, freshly started. The global setup starts the whole application with a scripted model, and stops with `NOT RUN` naming what is missing or that a provider credential is in the environment:

   ```sh
   pnpm test:e2e --filter=@offscreen/web
   ```

   Two parts of that run need more than it has, so they are skipped, also in CI, and count as **NOT RUN**. Run them by hand when your change can break them:
   - `e2e/faults/process-faults.spec.ts` (killed processes and a stopped Redis) needs a second disposable PostgreSQL, named by `E2E_FAULT_DB_ADMIN_URL`.
   - `e2e/workbench/access.spec.ts` (who may open the embedded workbench) needs the workbench stack: `OFFSCREEN_E2E_PROFILE=workbench pnpm test:e2e --filter=@offscreen/web`.

8. If you changed starter content, follow [author starter content](content-package-authoring.md).

## Result

Each command exits 0 and its summary shows no failed test. A skipped or not-run suite is not a pass.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A test passes on stale output | It consumed a build from before your edit | Rebuild the package, or run the test through `pnpm test:unit`, which builds first |
| `pnpm check:structure` blocks | Your change added a structural violation, or unused code | Fix the code; the gate's configuration is not changed in a product change ([code quality](../../.agents/rules/code-quality.md#structure-gate)) |
| An integration test refuses the server, or skips | Its variable is unset, or an earlier run left roles behind | `eval "$(scripts/test-services.sh start)"` |
