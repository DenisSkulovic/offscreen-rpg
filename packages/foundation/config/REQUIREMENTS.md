# Config requirements

Component requirements of `@offscreen/config`, ID prefix `CFG`. **Owns:** the shared TypeScript compiler settings that every workspace extends, and the build command that compiles a workspace with them. **Does not own:** a workspace's roots, output directories and included files (that workspace), or lint, format and runtime settings. The source map and operating notes are in the [README](README.md).

## Purpose

One compiler baseline for the monorepo, so strict typing is the same everywhere and is weakened nowhere without a project-wide reason ([engineering environment](../../../docs/system/engineering-environment.md#engineering-system)). It is developer tooling configuration: it holds no runtime settings, secrets, participant configuration or model policy.

## Required behavior

**Baseline.**

- **CFG-1** The `base` preset targets ES2023 and turns on `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noEmitOnError` and `forceConsistentCasingInFileNames`.
- **CFG-2** No other preset turns off or loosens a setting of the baseline: `node` and `web` extend `base` and change only module, resolution, library and emit settings.

**Node preset.**

- **CFG-3** The `node` preset extends `base` with `NodeNext` module and resolution, declaration output and source maps. Source maps stay on because coverage reports map compiled code back to the TypeScript ([verification](../../../.agents/rules/verification.md#tests-are-specification)).

**Web preset.**

- **CFG-4** The `web` preset extends `base` with the DOM libraries, `esnext` modules with `bundler` resolution, `isolatedModules` and no emit.

**Build command.** A workspace builds with `node node_modules/@offscreen/config/bin/tsc-build.mjs [tsc options]`, so that its `dist` holds only what its current sources produce ([engineering environment](../../../docs/system/engineering-environment.md#invariants)) and a cached build output carries no stale file into the shared task cache.

- **CFG-6** After a successful build, `dist` holds exactly the files that compile emitted: the output of a removed or renamed source is deleted, and so is a folder that deletion leaves empty.
- **CFG-7** A failed compile leaves `dist` as it was, and the command exits with the compiler's status. If the compiler cannot be started, it names the cause and exits 1.
- **CFG-8** The build never replaces the `dist` directory itself and does not rewrite an output whose content is unchanged, so a process watching `dist` (`node --watch`) sees each changed file.
- **CFG-9** Two builds of one workspace may run at once. Each stages its compile in its own folder, neither reads or deletes the other's, and no staging folder remains after either ends.

**Public surface.** The package's entries are the contract workspaces extend and run.

- **CFG-5** `@offscreen/config` exports exactly `./typescript/base`, `./typescript/node` and `./typescript/web`, each a JSON compiler configuration, and `./tsc-build`, the build command.

## Not required

- A workspace's own `tsconfig.json` choices (roots, outputs, includes, test configurations).
- Lint and format rules ([code quality](../../../.agents/rules/code-quality.md)).
