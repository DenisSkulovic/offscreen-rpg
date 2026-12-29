# Config: shared TypeScript compilation policy and unit test limit

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

`@offscreen/config` exports the shared TypeScript configuration: [typescript/base.json](typescript/base.json) (`@offscreen/config/typescript/base`) holds the strict compiler baseline, and [node.json](typescript/node.json) and [web.json](typescript/web.json) extend it with Node (NodeNext, declarations, source maps) and browser (bundler resolution, DOM, no emit) settings. It is **developer tooling configuration**, not runtime settings, secrets, settings of an account or inference/model policy.

The shared baseline enables strict typing, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, ES2023 target and other compiler safety options. Package-specific `tsconfig.json` files extend one of the three and choose their root/output directories and included files. The [engineering environment requirements](../../../docs/system/engineering-environment.md#engineering-system) say why the baseline must not be weakened.

**Change discipline:** a compiler-setting change affects many workspaces. Inspect the actual consumers and their scripts first, agree the project-wide reason, then run proportionate checks. Don't weaken strictness to silence an unrelated code error or add a package README-sized manifesto inside JSON.

It also holds the build command every TypeScript workspace runs, [bin/tsc-build.ts](bin/tsc-build.ts) (CFG-6 to CFG-9): `node node_modules/@offscreen/config/bin/tsc-build.ts [tsc options]` compiles into a staging folder of its own and updates `dist` in place, so `dist` holds only what the current sources produce while `node --watch` keeps working. Workspaces call it through the `node_modules` path because a newly declared workspace binary is not linked into existing checkouts; TypeScript is a peer dependency, run from the workspace's own `tsc`.

Unit tests run under one time limit per case (CFG-12, CFG-13, CFG-15), written once in [unit-test/limit.ts](unit-test/limit.ts), and touch nothing outside their process (CFG-16). The command, [bin/unit-test-vitest.ts](bin/unit-test-vitest.ts), is `vitest run` with the limit as its timeout and a [reporter](unit-test/vitest-reporter.ts) that judges the time each case took, because a timeout cannot stop a case that blocks the process and a case can raise it; a workspace's `vitest.config.ts` needs nothing for it. Every process that runs tests loads the [guard](unit-test/guard.ts), which refuses a listener, a connection, a child process and a temporary folder, and fails the run also when the code catches the refusal. A test that needs a file with other content reads a small committed one, or stubs our own reader.

A server workspace's `vitest.config.ts` is one line, `export { default } from '@offscreen/config/vitest/server';` ([vitest/server.ts](vitest/server.ts), CFG-18 to CFG-20): a `unit` and an `integration` project with their file names, limits and coverage. A need of its own is added with Vitest's `mergeConfig`. Test files share a process (CFG-45); `serverWithOwnProcess(files)` gives the named ones a process each (CFG-46).

A test that starts a program takes its port from `freePort` of `@offscreen/config/free-port` ([vitest/free-port.ts](vitest/free-port.ts), CFG-52), which keeps it from other tests until the program listens.

This package has no build step of its own; its unit tests check the presets and entries, and its integration tests the commands, which start compilers and test runners. The [code-quality standard](../../../.agents/rules/code-quality.md) and [coding-agent harness](../../../.agents/HARNESS.md) distinguish coding rules from compile-time enforcement.
