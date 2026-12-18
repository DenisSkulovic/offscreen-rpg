# Config: shared TypeScript compilation policy

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

`@offscreen/config` exports the shared TypeScript configuration: [typescript/base.json](typescript/base.json) (`@offscreen/config/typescript/base`) holds the strict compiler baseline, and [node.json](typescript/node.json) and [web.json](typescript/web.json) extend it with Node (NodeNext, declarations, source maps) and browser (bundler resolution, DOM, no emit) settings. It is **developer tooling configuration**, not runtime settings, secrets, participant configuration or inference/model policy.

The shared baseline enables strict typing, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, ES2023 target and other compiler safety options. Package-specific `tsconfig.json` files extend one of the three and choose their root/output directories and included files. The [engineering environment requirements](../../../docs/system/engineering-environment.md#engineering-system) say why the baseline must not be weakened.

**Change discipline:** a compiler-setting change affects many workspaces. Inspect the actual consumers and their scripts first, agree the project-wide reason, then run proportionate checks. Don't weaken strictness to silence an unrelated code error or add a package README-sized manifesto inside JSON.

This package has no build step; it is imported by other packages as configuration, and its `test` script checks the presets. The [code-quality standard](../../../.agents/rules/code-quality.md) and [coding-agent harness](../../../.agents/HARNESS.md) distinguish coding rules from compile-time enforcement.
