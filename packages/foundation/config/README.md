# Config: shared TypeScript compilation policy and unit test limit

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

`@offscreen/config` exports the shared TypeScript configuration: [typescript/base.json](typescript/base.json) (`@offscreen/config/typescript/base`) holds the strict compiler baseline, and [node.json](typescript/node.json) and [web.json](typescript/web.json) extend it with Node (NodeNext, declarations, source maps) and browser (bundler resolution, DOM, no emit) settings. It is **developer tooling configuration**, not runtime settings, secrets, participant configuration or inference/model policy.

The shared baseline enables strict typing, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, ES2023 target and other compiler safety options. Package-specific `tsconfig.json` files extend one of the three and choose their root/output directories and included files. The [engineering environment requirements](../../../docs/system/engineering-environment.md#engineering-system) say why the baseline must not be weakened.

**Change discipline:** a compiler-setting change affects many workspaces. Inspect the actual consumers and their scripts first, agree the project-wide reason, then run proportionate checks. Don't weaken strictness to silence an unrelated code error or add a package README-sized manifesto inside JSON.

It also holds the build command every TypeScript workspace runs, [bin/tsc-build.mjs](bin/tsc-build.mjs) (CFG-6 to CFG-9): `node node_modules/@offscreen/config/bin/tsc-build.mjs [tsc options]` compiles into a staging folder of its own and updates `dist` in place, so `dist` holds only what the current sources produce while `node --watch` keeps working. Workspaces call it through the `node_modules` path because a newly declared workspace binary is not linked into existing checkouts; TypeScript is a peer dependency, run from the workspace's own `tsc`.

Unit tests run under one time limit per case (CFG-12 to CFG-15), written once in [unit-test/limit.mjs](unit-test/limit.mjs). `node:test` units run [bin/unit-test.mjs](bin/unit-test.mjs), which is `node --test` with the limit as its timeout and a second [reporter](unit-test/node-reporter.mjs) that judges the time each case took, because node's timeout cannot stop a case that blocks the process and a case can raise it. Vitest units spread `unitTests` from [unit-test/vitest.mjs](unit-test/vitest.mjs) into the root `test` of their configuration, which does the same.

This package has no build step of its own; its `test` script checks the presets and entries, and `test:local` the commands, which start compilers and test runners. The [code-quality standard](../../../.agents/rules/code-quality.md) and [coding-agent harness](../../../.agents/HARNESS.md) distinguish coding rules from compile-time enforcement.
