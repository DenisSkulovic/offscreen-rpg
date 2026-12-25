# packages/foundation/config requirements

- **ID prefix:** `CFG`
- **Kind:** server package
- **Owns:** the shared TypeScript compiler settings, the build command that compiles a workspace with them, the limits every unit test runs under (its time, and no real dependency), and the Vitest configuration of the server workspaces.
- **Does not own:** a workspace's roots, output directories and included files (that workspace), or lint, format and runtime settings ([code quality](../../../.agents/rules/code-quality.md)).

## Purpose

One compiler baseline for the monorepo, so strict typing is the same everywhere and is weakened nowhere without a project-wide reason ([engineering environment](../../../docs/system/engineering-environment.md#engineering-system)).
It is developer tooling configuration: it holds no runtime settings, secrets, participant configuration or model policy.
Consumers: every workspace of the repository, through its `tsconfig.json`, its scripts and its tests.

## Interface

### Offers

| Name                                                                                 | Kind                                                  | Statements                                                   |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------ |
| `./typescript/base`, `./typescript/node`, `./typescript/scripts`, `./typescript/web` | compiler configurations                               | CFG-1 to CFG-4, CFG-24                                       |
| `./tsc-build`                                                                        | command                                               | CFG-6 to CFG-9                                               |
| `./lint-deps`                                                                        | command                                               | CFG-10, CFG-11, CFG-25 to CFG-27                             |
| `./unit-test`, `./unit-test-vitest`                                                  | commands                                              | CFG-12 to CFG-16, CFG-23, CFG-31 to CFG-37, CFG-45 to CFG-48 |
| `./unit-test/reporter`, `./unit-test/vitest-reporter`, `./unit-test/guard`           | modules a runner loads                                | CFG-5, CFG-12, CFG-16, CFG-30                                |
| `./edited-files`                                                                     | function `editFiles`                                  | CFG-17, CFG-40 to CFG-43                                     |
| `./case-end`                                                                         | function `atCaseEnd`                                  | CFG-21, CFG-22                                               |
| `./vitest/server`                                                                    | Vitest configuration, function `serverWithOwnProcess` | CFG-18 to CFG-20, CFG-44, CFG-46                             |

### Errors

| Error                                    | Means                                           | What changed                 | Statements             |
| ---------------------------------------- | ----------------------------------------------- | ---------------------------- | ---------------------- |
| The build command's exit status          | The compile failed or the compiler cannot start | Nothing: `dist` is as it was | CFG-7                  |
| `lint-deps` exit 1                       | A rule is broken, or the checker cannot run     | Nothing                      | CFG-11                 |
| A unit test run's exit 1                 | A case is over the limit or focused             | Nothing                      | CFG-12, CFG-23, CFG-29 |
| The guard's `Error` naming the operation | A unit test reached for a real effect           | The effect does not happen   | CFG-16, CFG-37         |
| `Error` of `atCaseEnd`                   | Vitest would drop the check                     | Nothing                      | CFG-22                 |

### Configuration

| Setting             | Required                   | Checked by             | Statements     |
| ------------------- | -------------------------- | ---------------------- | -------------- |
| `CI`                | No: the CI service sets it | the Vitest command     | CFG-47         |
| `VITEST`            | No: Vitest sets it         | `atCaseEnd`, the guard | CFG-16, CFG-21 |
| `NODE_TEST_CONTEXT` | No: `node --test` sets it  | the guard              | CFG-31, CFG-16 |

The source map and operating notes are in the [README](README.md).

## Required behavior

### Baseline

- **CFG-1** The `base` preset targets ES2023 and turns on `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noEmitOnError` and `forceConsistentCasingInFileNames`.
- **CFG-2** No other preset turns off or loosens a setting of the baseline: `node` and `web` extend `base` and change only module, resolution, library and emit settings.

### Node preset

- **CFG-3** The `node` preset extends `base` with `NodeNext` module and resolution, declaration output and source maps.
  Source maps stay on because coverage reports map compiled code back to the TypeScript ([verification](../../../.agents/rules/verification.md#tests-are-specification)).

### Web preset

- **CFG-4** The `web` preset extends `base` with the DOM libraries, `esnext` modules with `bundler` resolution, `isolatedModules` and no emit.

### Scripts preset

A script that Node starts directly is TypeScript too; Node removes the types and checks nothing.

- **CFG-24** The `scripts` preset extends `node`, emits nothing, and refuses what Node cannot run from the file as it is: syntax that needs compiling, such as an `enum`, and an import of a type that is not marked as one.
  It accepts imports that name a `.ts` file.

### Build command

A workspace builds with `node node_modules/@offscreen/config/bin/tsc-build.ts [tsc options]`, so that its `dist` holds only what its current sources produce ([engineering environment](../../../docs/system/engineering-environment.md#invariants)) and a cached build output carries no stale file into the shared task cache.

- **CFG-6** After a successful build, `dist` holds exactly the files that compile emitted: the output of a removed or renamed source is deleted, and so is a folder that deletion leaves empty.
- **CFG-7** A failed compile leaves `dist` as it was, and the command exits with the compiler's status.
  If the compiler cannot be started, it names the cause and exits 1.
- **CFG-8** The build never replaces the `dist` directory itself and does not rewrite an output whose content is unchanged, so a process watching `dist` (`node --watch`) sees each changed file.
- **CFG-9** Two builds of one workspace may run at once.
  Each stages its compile in its own folder, neither reads or deletes the other's, and no staging folder remains after either ends.

### Dependency rules command

A workspace checks its imports against the repository's dependency rules with `node node_modules/@offscreen/config/bin/lint-deps.ts`, so the check can be a cached task of each workspace; `--all` checks every workspace at once.

- **CFG-10** Run in a workspace, the command checks that workspace's own files against the repository's `.dependency-cruiser.cjs`, with paths relative to the repository root.
- **CFG-25** A workspace's own files are those of its `src` and `test` folders and of its kind's further folders that exist, and the `.ts`, `.mts` and `.mjs` files at its top level.
  An app adds `app` and `e2e`; a package `stories`, `scripts` and `.storybook`; a tool `scripts`, `runner` and `suites`.
- **CFG-26** With `--all`, the command checks those files of every workspace in one run.
- **CFG-27** When no rule is broken, the command exits 0.
- **CFG-11** When a rule is broken it lists each violation by rule, importing file and imported file, and exits 1 whatever the number of violations.
  When the checker cannot run, it names the cause and exits 1.

### Unit test limit

A [unit test](../../../.agents/rules/verification.md#test-levels-and-who-runs-what) checks logic with every other dependency stubbed, so it takes an instant, and a slow one is a defect that shows at once. A workspace runs its unit tests with one of two commands: `node node_modules/@offscreen/config/bin/unit-test.ts [options] <files>` for `node:test`, or `node node_modules/@offscreen/config/bin/unit-test-vitest.ts [options] [files]` for Vitest.

- **CFG-12** Every unit test case ends within 500 ms, the hooks that run around it (`beforeEach`, `afterEach`) included.
  Anything longer fails the run, whether it waits or blocks the process.
  Loading the file does not count.
- **CFG-28** What a file spends outside its cases is held to the same limit, together: the hooks that run once around them and, under `node --test`, timers a case left running that keep the file from ending.
- **CFG-29** A run over the limit names the file, the case (or `outside its cases`) and the time it took.
- **CFG-13** A timeout set on a case, on a hook, in a test file or in a runner's configuration does not raise the limit.
  The number is written once.
- **CFG-14** The `node:test` command passes its arguments to `node --test`, and runs each file in a process of its own, two at a time.
- **CFG-31** The `node:test` command ends a file's process that is still waiting after 15 s, as a failure, so that a handle left open does not keep it for ever.
- **CFG-32** The `node:test` command prints what `node --test` prints.
- **CFG-33** The `node:test` command exits 1 also when only the limit was exceeded or only an effect was refused.
- **CFG-15** The Vitest command runs the workspace's Vitest configuration once and passes its arguments on.
- **CFG-34** Whatever the configuration says, the Vitest command stops a waiting case at the limit, unless the case sets its own timeout, which does not save it (CFG-13).
- **CFG-35** Under the Vitest command no case is tried again, whatever the configuration says.
- **CFG-36** Whatever the configuration says, the Vitest command runs at most two workers, so that units tested side by side do not slow each other's cases. (inspection)
- **CFG-45** The Vitest command loads an installed package once for all the test files a worker runs.
  Each file still loads the workspace's own modules anew, sees only its own replaced modules, and finds no telemetry, stubbed global, stubbed variable or fake clock of another file.
  Any other change a file makes to its process, it puts back itself.
- **CFG-46** Each file of a project named `unit-own-process` has a process of its own under the Vitest command, which runs that project whenever it runs `unit`.
  It is for a file that changes its process for good, as one that starts the real telemetry does, and the workspace's configuration names each such file: a server workspace with `serverWithOwnProcess(files)` of `./vitest/server`.
- **CFG-47** In CI the Vitest command runs the files in a random order and prints its seed, so that a file that depends on another is found.
- **CFG-48** The Vitest command runs the files that name the same `@vitest-environment` one after another, because a worker serves one environment and a change of it starts a new process that loads everything anew.
- **CFG-16** Under both commands, and in every project of a Vitest configuration, a test file that listens on a port, opens a connection or a datagram socket, starts a child process, or makes a temporary folder gets an error that names the operation.
- **CFG-37** A run in which the guard refused an operation fails, also when the code catches the error: what needs the real thing is an integration test.
- **CFG-38** A test that replaces a guarded function with its own stub is not refused.
- **CFG-39** The guard replaces functions of Node's own modules in the test's own thread, so review holds the line for other file writes, name lookups, worker threads and sockets that a native library, such as Temporal's core, opens by itself. (inspection)
- **CFG-17** `editFiles(root, edits)` lets a unit test, under either runner, read edited files without writing any.
- **CFG-40** For one test, the named files under the folder have the given content, size included, are listed in their folder, and exist even when the folder does not.
- **CFG-41** A file that `edits` names with `null` does not exist.
- **CFG-42** Every file that `edits` does not name is read as it is, and the edits end with the test.
- **CFG-43** The edits hold for code that reads through `lstat` and `open` of `node:fs/promises`, or `existsSync`, `lstatSync`, `readFileSync` and `readdirSync` of `node:fs`.

### Server test configuration

A server workspace's `vitest.config.ts` is this configuration, or extends it with Vitest's `mergeConfig` for a need of its own ([integration testing](../../../.agents/rules/integration-testing.md)).

- **CFG-18** `./vitest/server` is a Vitest configuration in Node with two projects.
  `unit` runs the `*.spec.ts` files of `src/` and `scripts/` and the `*.test.ts` files of `test/public/`; `integration` runs the `*.integration.ts` files of `test/`, `src/` and `scripts/`.
  A run of one project runs no file of the other.
  Mocks, replaced globals and replaced variables of the environment are restored after each case.
- **CFG-44** Under the configuration of CFG-18 the platform's own timers and clock are back after each case that replaced them with Vitest's.
- **CFG-19** An `integration` case that takes longer than 10 s fails, and so does a hook that takes longer than 30 s, which is what a restart of a service needs.
- **CFG-20** Coverage counts every TypeScript file of `src/` except the specs, also a file that no test loads, and is written as a summary and in full.
- **CFG-23** A case marked `only` fails the run, on a workstation as in CI, under the configuration of CFG-18 and under the Vitest command of CFG-15: otherwise every other case is skipped and the run still passes.
  `--allowOnly` on the command line lifts it for one run.

### The end of a case

A stub that checks what it was asked needs to know when the case is over, under either runner.

- **CFG-21** `atCaseEnd(check)` runs `check` once when the case ends, and the case fails with the error `check` throws.
  Called in a hook that runs before each case, it belongs to that case; called while a file loads, to the file, which then fails.
  This holds under `node:test` and, with the configuration of CFG-18, under Vitest.
- **CFG-22** Where Vitest would drop the check without a word, `atCaseEnd` throws instead: in a hook that runs once before the cases, and in a Vitest run without the configuration of CFG-18.

### Public surface

The package's entries are the contract workspaces extend and run.

- **CFG-5** `@offscreen/config` exports exactly `./typescript/base`, `./typescript/node`, `./typescript/scripts`, `./typescript/web`, `./tsc-build`, `./lint-deps`, `./unit-test`, `./unit-test-vitest`, `./unit-test/reporter`, `./unit-test/vitest-reporter`, `./unit-test/guard`, `./edited-files`, `./case-end` and `./vitest/server`.
- **CFG-30** Each `./typescript` entry is a JSON compiler configuration, `./tsc-build`, `./lint-deps`, `./unit-test` and `./unit-test-vitest` are commands, and `./unit-test/reporter`, `./unit-test/vitest-reporter` and `./unit-test/guard` are modules the test commands have the runner load.

## Services

None: the package is configuration, commands and test stubs; it has no operation of a server.

## Files

The unit has no `src/`, so its files are listed here by their path in the package.

- `typescript/base.json`: the compiler baseline (CFG-1); not a module setting.
- `typescript/node.json`, `typescript/web.json`, `typescript/scripts.json`: one preset each (CFG-2 to CFG-4, CFG-24); no loosened baseline setting.
- `bin/tsc-build.ts`: the build command (CFG-6 to CFG-9); no compiler setting.
- `bin/lint-deps.ts`: the dependency rules command (CFG-10, CFG-11, CFG-25 to CFG-27); no rule of its own.
- `bin/unit-test.ts`: the `node --test` command (CFG-14, CFG-32, CFG-33); no time of its own.
- `bin/unit-test-vitest.ts`: the Vitest command (CFG-15, CFG-23, CFG-34 to CFG-36, CFG-46, CFG-47); no time of its own.
- `unit-test/limit.ts`: the one limit and the report of cases over it (CFG-13, CFG-29); no runner.
- `unit-test/node-reporter.ts`: measures cases under `node --test` (CFG-12, CFG-28); not the limit.
- `unit-test/vitest-reporter.ts`: measures cases under Vitest and gives every project the guard, what its files share and their order (CFG-12, CFG-16, CFG-45, CFG-46, CFG-48); not the limit.
- `unit-test/vitest-file-order.ts`: puts files of one environment together (CFG-48); no order inside a group.
- `unit-test/vitest-file-end.ts`: clears what a file leaves in its process (CFG-45); no hook for cases.
- `unit-test/guard.ts`: refuses real effects in a unit test (CFG-16, CFG-37 to CFG-39) and ends a waiting `node:test` process (CFG-31); no stub.
- `unit-test/edited-files.ts`: `editFiles` (CFG-17, CFG-40 to CFG-43); no write to disk.
- `unit-test/case-end.ts`: `atCaseEnd` (CFG-21, CFG-22); no check of its own.
- `vitest/server.ts`: the server configuration (CFG-18 to CFG-20, CFG-23, CFG-46); no workspace's need.
- `vitest/setup.ts`: hands Vitest's hooks to `atCaseEnd` (CFG-21, CFG-22) and gives the real timers back (CFG-44); nothing else.

## Owned data

None: the package stores nothing; `dist` belongs to the workspace that builds it.

## Invariants

None: CFG-2 and CFG-13 hold for every workspace, and each stands with its capability.

## Bounds

- **Policy:** the unit test limit is `LIMIT_MS` in [`unit-test/limit.ts`](unit-test/limit.ts) (CFG-12); the integration limits are those of [`vitest/server.ts`](vitest/server.ts) (CFG-19).

## Best effort

None: no work is started whose loss goes unreported.

## Concerns

| Concern                   | Answer                                                              |
| ------------------------- | ------------------------------------------------------------------- |
| Authorization             | None: a developer's commands run with the developer's rights.       |
| Untrusted input           | None: the input is the repository's own files.                      |
| Secrets and personal data | None: none is read or written.                                      |
| Concurrent calls          | CFG-9                                                               |
| Repetition and retry      | CFG-8, CFG-15                                                       |
| A dependency fails        | CFG-7, CFG-11                                                       |
| Atomicity                 | CFG-7                                                               |
| Retention and erasure     | CFG-6, CFG-9                                                        |
| Telemetry                 | None: the commands print to their caller only.                      |
| Paid or external calls    | None: CFG-16 refuses them in a unit test, and no command calls out. |

## Not required

- A workspace's own `tsconfig.json` choices (roots, outputs, includes, test configurations).
- Lint and format rules ([code quality](../../../.agents/rules/code-quality.md)).

## Open questions

None: the commands and presets are settled.
