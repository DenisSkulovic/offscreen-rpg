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

   Without a filter the command runs every unit, and `pnpm test:unit:root` runs the tests of `infra/`, `scripts/` and `.cursor/`. For one file of a server package, run `node node_modules/@offscreen/config/bin/unit-test-vitest.ts --project=unit <file>` in the package, or `pnpm exec vitest run --project=integration <file>` for an integration test. CI prints the seed of its random file order; `--sequence.shuffle.files --sequence.seed=<seed>` repeats that order. For Web, `pnpm --filter @offscreen/web typecheck` type-checks without a production build, and `pnpm --filter <package> exec vitest` reruns a web package's tests on save.

2. Run the structure gate while you work and before you hand off:

   ```sh
   pnpm check:structure
   ```

3. Hand off by pushing your branch and opening a pull request to `main`. The hooks run the checks your change needs; `pnpm install` installs them:
   - **pre-commit:** formatting and lint of the staged files;
   - **pre-push:** the lockfile, formatting, the statements of the requirement sets, and every unit's build, typecheck and lint.

   Every task is cached by its input hash in a cache all your worktrees share, so a unit whose inputs did not change replays its earlier result in a second or so. Never bypass the hooks. On the pull request CI then runs everything: these checks again, the structure gate, the documentation checks, all unit tests with their coverage, the dependency rules, and the integration and end-to-end tests that your change can reach ([which change starts which](../system/engineering-environment.md#what-ci-runs)), and the owner merges it by hand when it is green ([procedure](../../.agents/rules/git-lifecycle.md#pull-request-to-main)).

   The whole-repository commands are for diagnosing what CI reports, not for each handoff: `pnpm check` (build, typecheck, lint and unit tests of every unit), `pnpm format:check`, `pnpm lint:deps` and `pnpm docs:check`. None needs PostgreSQL, Docker or a model provider.

4. Run the integration tests that your change can break: the package's own when you changed what it asks of PostgreSQL, Redis, RabbitMQ, Temporal, object storage, a process or a socket, and `@offscreen/api` when you changed authentication or API startup. The first line starts a disposable set of services for this checkout (PostgreSQL, Redis, RabbitMQ, object storage and the Temporal CLI) and names them in environment variables; the last removes them:

   ```sh
   eval "$(scripts/test-services.sh start)"
   pnpm test:integration --filter=<package>
   scripts/test-services.sh stop
   ```

   `pnpm exec turbo run test:integration:infra` runs the infrastructure's tests and `pnpm exec turbo run test:integration:tools` those of the repository tools; they need Helm, Helmfile and the services started above. An interrupted run needs no new set.

   To run every unit's integration tests, two units at a time, run `pnpm test:integration` with Docker running and Chromium installed (step 5). It starts its own services and removes them when it ends or you press Ctrl-C; services you have already started in the same terminal are used and left running. After `scripts/test-services.sh stop`, use a new terminal: the old one still names the removed services.

5. If you changed the design system, its component tests need Chromium once (`pnpm --filter @offscreen/design-system exec playwright install chromium`):

   ```sh
   pnpm test:integration --filter=@offscreen/design-system
   ```

6. If you changed how local Admin is set up or started, run its launcher's test in a checkout that was never set up (for example a fresh worktree). It creates its own configuration and database, and removes them:

   ```sh
   pnpm exec turbo run test:e2e:root
   ```

7. If you changed a participant journey, Control, the API, the Worker or Web, run the browser tests in [`apps/web/e2e`](../../apps/web/e2e). They need Docker running and nothing else: each command starts its own database, services, browser and the whole application with a scripted model, and removes them when it ends or you press Ctrl-C.

   | You want to | Run |
   | --- | --- |
   | Run all of them | `pnpm test:e2e` |
   | Open them in a window: run all or one, watch each step, rerun after an edit | `pnpm test:e2e:ui` |
   | Run some of them | `pnpm --filter @offscreen/web test:e2e -g "Journal"` |
   | See which code they execute | `pnpm test:e2e:coverage`, then open `coverage/e2e/index.html` |
   | See why one failed | `pnpm --filter @offscreen/web exec playwright show-trace <the trace.zip the failure names>` |

   The window's list of tests stays empty for about half a minute, while the application starts (longer when something must be built); the terminal says when it is up. After that the application stays up. **An edited test is picked up at once; for an edited application, close the window and open it again.** Without a desktop, add `--ui-host 127.0.0.1` and open the address it prints. On Linux a fresh machine needs the browser's system libraries once: `pnpm --filter @offscreen/web exec playwright install-deps chromium`.

   A shell that holds a model provider's key is refused, so that no run can spend money: `unset` it first. The coverage run shows which code no journey reaches, as a lead for a missing test and not as a target; the Workflow file (Temporal runs it in a sandbox) and local Admin's own startup are shown as not executed. All of them are expected to pass every time. Retries are off, so a test that fails sometimes is a defect: fix it, do not run it again. Write tests to the [end-to-end testing standard](../../.agents/rules/end-to-end-testing.md).

8. If you changed starter content, follow [author starter content](content-package-authoring.md).

## Result

Each command exits 0 and its summary shows no failed test. A skipped or not-run suite is not a pass.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A test passes on stale output | It consumed a build from before your edit | Rebuild the package, or run the test through `pnpm test:unit`, which builds first |
| `pnpm check:structure` blocks | Your change added a structural violation, or unused code | Fix the code; the gate's configuration is not changed in a product change ([code quality](../../.agents/rules/code-quality.md#structure-gate)) |
| An integration test of one unit refuses the server, or skips | Its variable is unset | `eval "$(scripts/test-services.sh start)"` |
