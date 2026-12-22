# Config requirements

Component requirements of `@offscreen/config`, ID prefix `CFG`. **Owns:** the shared TypeScript compiler settings that every workspace extends, the build command that compiles a workspace with them, and the limits every unit test runs under: its time, and no real dependency. **Does not own:** a workspace's roots, output directories and included files (that workspace), or lint, format and runtime settings. The source map and operating notes are in the [README](README.md).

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

**Dependency rules command.** A workspace checks its imports against the repository's dependency rules with `node node_modules/@offscreen/config/bin/lint-deps.mjs`, so the check can be a cached task of each workspace; `--all` checks every workspace at once.

- **CFG-10** Run in a workspace, it checks that workspace's own files against the repository's `.dependency-cruiser.cjs`, with paths relative to the repository root: for an app its `app`, `src`, `test` and `e2e` folders, for a package its `src`, `test`, `stories`, `scripts` and `.storybook` folders, for a tool its `src`, `test`, `scripts`, `runner` and `suites` folders, those that exist, and the `.ts`, `.mts` and `.mjs` files at its top level. With `--all` it checks those files of every workspace in one run. Either way it exits 0 when no rule is broken.
- **CFG-11** When a rule is broken it lists each violation by rule, importing file and imported file, and exits 1 whatever the number of violations. When the checker cannot run, it names the cause and exits 1.

**Unit test limit.** A [unit test](../../../.agents/rules/verification.md#test-levels-and-who-runs-what) checks logic with every other dependency stubbed, so it takes an instant, and a slow one is a defect that shows at once. A workspace runs its unit tests with one of two commands: `node node_modules/@offscreen/config/bin/unit-test.mjs [options] <files>` for `node:test`, or `node node_modules/@offscreen/config/bin/unit-test-vitest.mjs [options] [files]` for Vitest.

- **CFG-12** Every unit test case ends within 500 ms, the hooks that run around it (`beforeEach`, `afterEach`) included, and so does, together, what a file spends outside its cases: the hooks that run once around them (`before`, `after`, `beforeAll`, `afterAll`) and, under `node --test`, timers a case left running that keep the file from ending. Loading the file does not count. Anything longer fails the run, whether it waits or blocks the process, and the run names the file, the case (or `outside its cases`) and the time it took.
- **CFG-13** No case, file, workspace or command line raises or skips the limit: a timeout set on a case, on a hook, in a test file or in a runner's configuration does not change it, and each command refuses every option but the ones named here, before it runs anything. The number is written once.
- **CFG-14** The `node:test` command takes test files, `--test-name-pattern`, `--test-reporter` and `--test-reporter-destination`. It runs each file in a process of its own, two at a time, and otherwise behaves as `node --test` with those options: the same output for the reporter asked for (`spec` when none is), and the same exit status, which is 1 when only the limit was exceeded or only an effect was refused.
- **CFG-15** The Vitest command runs the workspace's Vitest configuration once. It takes test files, `--testNamePattern`, `--project` and the `--coverage` options. Whatever that configuration says, a waiting case is stopped at the limit unless it sets its own timeout, which does not save it (CFG-13); at most two workers run, so that units tested side by side do not slow each other's cases; and a case that passed only when it was tried again fails the run. A project that runs in a real browser is refused: it is not a unit test.
- **CFG-16** Under both commands, a test file that listens on a port, opens a connection or a datagram socket, looks up a name, starts a child process, or creates, changes, deletes or opens for writing a file through `node:fs`, itself or in a worker thread it starts, gets an error that names the operation, and so does starting a worker thread from text instead of a file. The run fails and names the file and the operation even when the code catches that error: what needs the real thing is an integration test. A test that replaces the function with its own stub is not refused, nor is Vitest writing its own coverage. The guard replaces functions of Node's own modules, so it does not see a socket that a native library opens by itself, such as Temporal's core; review holds that line.
- **CFG-17** `editFiles` lets a unit test read edited files without writing any: for one test, the named files under a folder have the given content, size included, are listed in their folder, and exist even when the folder does not; a file named with `null` does not exist. This holds for code that reads through `lstat` and `open` of `node:fs/promises`, or `existsSync`, `lstatSync`, `readFileSync` and `readdirSync` of `node:fs`. Every other file is read as it is, and the edits end with the test.

**Public surface.** The package's entries are the contract workspaces extend and run.

- **CFG-5** `@offscreen/config` exports exactly `./typescript/base`, `./typescript/node` and `./typescript/web`, each a JSON compiler configuration, `./tsc-build`, the build command, `./lint-deps`, the dependency rules command, `./unit-test` and `./unit-test-vitest`, the unit test commands for `node:test` and Vitest, `./unit-test/reporter`, `./unit-test/vitest-reporter` and `./unit-test/guard`, the modules those commands have the runner load, and `./edited-files`, the stub of CFG-17.

## Not required

- A workspace's own `tsconfig.json` choices (roots, outputs, includes, test configurations).
- Lint and format rules ([code quality](../../../.agents/rules/code-quality.md)).
