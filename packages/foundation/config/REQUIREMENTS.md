# packages/foundation/config requirements

- **ID prefix:** `CFG`
- **Kind:** server package
- **Owns:** the shared TypeScript compiler settings, the build command that compiles a workspace with them, the limits every unit test runs under (its time, and no real dependency), the Vitest configuration of the server workspaces, and the port that a test gives a program it starts.
- **Does not own:** a workspace's roots, output directories and included files (that workspace), or lint, format and runtime settings ([code quality](../../../.agents/rules/code-quality.md)).

## Purpose

One compiler baseline for the monorepo, so strict typing is the same everywhere and is weakened nowhere without a project-wide reason ([engineering environment](../../../docs/system/engineering-environment.md#engineering-system)).
It is developer tooling configuration: it holds no runtime settings, secrets, settings of an account or model policy.
Consumers: every workspace of the repository, through its `tsconfig.json`, its scripts and its tests.

## Promises

Nobody outside the team feels this package. Its promises are to the people and agents who build the application.

- **CFG-P1** **One set of rules for all code.** Every part of the repository is compiled under the same strict rules. Its unit tests run under the same limits, and server tests under the same settings. They are written once, every part gets them from here, and no kind of code gets looser ones.
  For: [strict checking and one way to do each recurring thing](../../../docs/system/engineering-environment.md#engineering-system), [compiler safety](../../../.agents/rules/typescript.md#compiler-safety).
- **CFG-P2** **What was built is what the source says, and runs where it is meant to.** After a build, the output holds exactly what the present source produces. A build that fails leaves the last good output in place, and a running program sees each change. Code for the server, for the browser and for a script is each compiled for its place.
  For: [a build output holds only what the current sources produce](../../../docs/system/engineering-environment.md#invariants), [a safe edit loop](../../../docs/system/engineering-environment.md#local-environments), [every script is TypeScript](../../../docs/system/engineering-environment.md#engineering-system).
- **CFG-P3** **A passed test can be believed.** A run fails when a test hides the others, loses one of its checks or reaches for something real instead of a stand-in. One test file does not disturb the next, and code that no test reaches is counted.
  For: [truthful results](../../../docs/system/engineering-environment.md#verification), [the three kinds of test are never mixed, and every unit meets a coverage floor](../../../docs/system/engineering-environment.md#invariants).
- **CFG-P4** **Tests come back quickly.** A unit test that takes longer than half a second fails and is named. A unit test that hangs is stopped, unless it sets a longer wait of its own. A run does not load the same things again and again.
  For: [unit tests are instant](../../../docs/system/engineering-environment.md#invariants).
- **CFG-P5** **A forbidden import is found.** An import that breaks a rule fails the check, and the file and the rule are named. That every file is checked is not built yet.
  For: [architecture laws are enforced, and every file is checked](../../../docs/system/engineering-environment.md#engineering-system).

## Interface

### Offers

| Name                                                                                 | Kind                                                  | Statements                                                                                         |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `./typescript/base`, `./typescript/node`, `./typescript/scripts`, `./typescript/web` | compiler configurations                               | CFG-1 to CFG-4, CFG-24                                                                             |
| `./tsc-build`                                                                        | command                                               | CFG-6 to CFG-9                                                                                     |
| `./lint-deps`                                                                        | command                                               | CFG-10, CFG-11, CFG-25, CFG-26, CFG-49, CFG-51                                                     |
| `./unit-test-vitest`                                                                 | command                                               | CFG-12, CFG-13, CFG-15, CFG-16, CFG-23, CFG-28, CFG-29, CFG-34 to CFG-37, CFG-45 to CFG-48, CFG-50 |
| `./unit-test/vitest-reporter`, `./unit-test/guard`                                   | modules a runner loads                                | CFG-5, CFG-12, CFG-16                                                                              |
| `./case-end`                                                                         | function `atCaseEnd`                                  | CFG-21, CFG-22                                                                                     |
| `./free-port`                                                                        | function `freePort`                                   | CFG-52                                                                                             |
| `./vitest/server`                                                                    | Vitest configuration, function `serverWithOwnProcess` | CFG-18 to CFG-20, CFG-44, CFG-46                                                                   |

### Errors

| Error                                    | Means                                           | What changed                 | Statements             |
| ---------------------------------------- | ----------------------------------------------- | ---------------------------- | ---------------------- |
| The build command's exit status          | The compile failed or the compiler cannot start | Nothing: `dist` is as it was | CFG-7                  |
| `lint-deps` exit 1                       | A rule is broken, or the checker cannot run     | Nothing                      | CFG-11                 |
| A unit test run's exit 1                 | A case is over the limit or focused             | Nothing                      | CFG-12, CFG-23, CFG-29 |
| The guard's `Error` naming the operation | A unit test reached for a real effect           | The effect does not happen   | CFG-16, CFG-37         |
| `Error` of `atCaseEnd`                   | Vitest would drop the check                     | Nothing                      | CFG-22                 |

### Configuration

| Setting | Required                   | Checked by         | Statements |
| ------- | -------------------------- | ------------------ | ---------- |
| `CI`    | No: the CI service sets it | the Vitest command | CFG-47     |

The source map and operating notes are in the [README](README.md).

## Required behavior

### Baseline

- **CFG-1** The `base` preset targets ES2023 and turns on `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noEmitOnError` and `forceConsistentCasingInFileNames`. (for CFG-P1)
- **CFG-2** No other preset turns off or loosens a setting of the baseline: `node` and `web` extend `base` and change only module, resolution, library and emit settings. (for CFG-P1)

### Node preset

- **CFG-3** The `node` preset extends `base` with `NodeNext` module and resolution, declaration output and source maps.
  Without them, Node could not run a package, others would not get its types, and a coverage report would point at the wrong lines. (for CFG-P2, CFG-P3)

### Web preset

- **CFG-4** The `web` preset extends `base` with the DOM libraries, `esnext` modules with `bundler` resolution, `isolatedModules` and no emit.
  These are what the web framework, which compiles the code itself, can work with. (for CFG-P2)

### Scripts preset

A script that Node starts directly is TypeScript too; Node removes the types and checks nothing.

- **CFG-24** The `scripts` preset extends `node`, emits nothing, and refuses what Node cannot run from the file as it is: syntax that needs compiling, such as an `enum`, and an import of a type that is not marked as one.
  It accepts imports that name a `.ts` file.
  Otherwise a script passes the check and fails when started. (for CFG-P2)

### Build command

A workspace builds with `node node_modules/@offscreen/config/bin/tsc-build.ts [tsc options]`, so that its `dist` holds only what its current sources produce ([engineering environment](../../../docs/system/engineering-environment.md#invariants)) and a cached build output carries no stale file into the shared task cache.

- **CFG-6** After a successful build, `dist` holds exactly the files that compile emitted: the output of a removed or renamed source is deleted, and so is a folder that deletion leaves empty. (for CFG-P2)
- **CFG-7** A failed compile leaves `dist` as it was, and the command exits with the compiler's status.
  If the compiler cannot be started, it names the cause and exits 1. (for CFG-P2)
- **CFG-8** The build never replaces the `dist` directory itself and does not rewrite an output whose content is unchanged, so a process watching `dist` (`node --watch`) sees each changed file. (for CFG-P2)
- **CFG-9** Two builds of one workspace may run at once.
  Each stages its compile in its own folder, neither reads or deletes the other's, and no staging folder remains after either ends.
  Without it, a check beside a running watch would break the output of both. (for CFG-P2)

### Dependency rules command

A workspace checks its imports against the repository's dependency rules with `node node_modules/@offscreen/config/bin/lint-deps.ts`, so the check can be a cached task of each workspace; `--all` checks every workspace at once.

- **CFG-10** Run in a workspace, the command checks that workspace's own files against the repository's `.dependency-cruiser.cjs`, with paths relative to the repository root, and exits 0 when no rule is broken. (for CFG-P5)
- **CFG-25** A workspace's own files are those of its `src` and `test` folders and of its kind's further folders that exist, and the `.ts`, `.mts` and `.mjs` files at its top level.
  An app adds `app` and `e2e`; a package `stories`, `scripts` and `.storybook`; a tool `scripts`, `runner` and `suites`. (for CFG-P5)
- **CFG-51** This package's own files are also those of its `bin/`, `unit-test/` and `vitest/`. (not built)
  Without it, a forbidden import passes unseen in the very commands that everybody runs. (for CFG-P5)
- **CFG-26** With `--all`, the command checks those files of every workspace in one run, and exits 0 when no rule is broken. (for CFG-P5)
- **CFG-49** With `--all`, the command also checks every file that belongs to no workspace: the configurations in the root, `scripts/`, `infra/`, and the tests and hooks of `docs/`, `.agents/` and `.cursor/`. (not built)
  Without it, a forbidden import there passes unseen. (for CFG-P5)
- **CFG-11** When a rule is broken it lists each violation by rule, importing file and imported file, and exits 1 whatever the number of violations.
  When the checker cannot run, it names the cause and exits 1. (for CFG-P5)

### Unit test limit

A [unit test](../../../.agents/rules/verification.md#test-levels-and-who-runs-what) checks logic with every other dependency stubbed, so it takes an instant, and a slow one is a defect that shows at once. A workspace runs its unit tests with `node node_modules/@offscreen/config/bin/unit-test-vitest.ts [options] [files]`, the Vitest command; Vitest is the only runner.

- **CFG-12** Every unit test case ends within 500 ms, the hooks that run around it (`beforeEach`, `afterEach`) included.
  Anything longer fails the run, whether it waits or blocks the process.
  Loading the file does not count. (for CFG-P4)
- **CFG-28** What a file spends outside its cases is held to the same limit, together: the hooks that run once around them.
  Without it, slow work would only move there. (for CFG-P4)
- **CFG-29** A run over the limit names the file, the case (or `outside its cases`) and the time it took. (for CFG-P4)
- **CFG-13** A timeout set on a case, on a hook, in a test file or in the runner's configuration does not raise the limit.
  The number is written once. (for CFG-P1, CFG-P4)
- **CFG-15** The Vitest command runs the workspace's Vitest configuration once and passes its arguments on.
  Without it, a run could leave out tests that the workspace names, or run others than it was asked for. (for CFG-P3)
- **CFG-34** The Vitest command stops a case that waits at the limit, whatever the configuration says.
  A case that sets a longer timeout of its own is stopped at that one, and still fails (CFG-13).
  Without it, a case that hangs would hold up everyone's checks. (for CFG-P4)
- **CFG-35** Under the Vitest command no case is tried again, whatever the configuration says.
  Without it, a case that fails now and then would count as passed. (for CFG-P3)
- **CFG-36** Whatever the configuration says, the Vitest command runs at most two workers, so that units tested side by side do not slow each other's cases. (inspection)
  Without it, a sound case would fail the limit on a busy machine. (for CFG-P4)
- **CFG-45** Under the Vitest command each file loads the workspace's own modules anew, sees only its own replaced modules, and finds no telemetry, stubbed global, stubbed variable or fake clock of another file.
  Any other change a file makes to its process, it puts back itself. (for CFG-P3)
- **CFG-50** The Vitest command loads an installed package once for all the test files a worker runs.
  Without it, every file would wait again for the same loading. (for CFG-P4)
- **CFG-46** Each file of the Vitest project `unit-own-process` has a process of its own under the Vitest command, which runs it whenever it runs `unit`, the project of all other unit tests.
  It is for files that change their process for good, as real telemetry does.
  A server workspace names them with `serverWithOwnProcess(files)` of `./vitest/server`. (for CFG-P3)
- **CFG-47** In CI the Vitest command runs the files in a random order and prints its seed, so that a file that depends on another is found. (for CFG-P3)
- **CFG-48** The Vitest command runs the files that name the same `@vitest-environment` one after another, because a worker serves one environment and a change of it starts a new process that loads everything anew. (for CFG-P4)
- **CFG-16** Under the Vitest command, in whatever project of the configuration it stands, a test file that listens on a port, opens a connection or a datagram socket, starts a child process, or makes a temporary folder gets an error that names the operation. (for CFG-P3)
- **CFG-37** A run in which the guard refused an operation fails, also when the code catches the error: what needs the real thing is an integration test. (for CFG-P3)
- **CFG-38** A test that replaces a guarded function with its own stub is not refused.
  Without it, code that starts a process could have no unit test at all. (for CFG-P3)
- **CFG-39** The guard replaces functions of Node's own modules in the test's own thread, so review holds the line for other file writes, name lookups, worker threads and sockets that a native library, such as Temporal's core, opens by itself. (inspection)
  Without it, a reviewer would trust the guard with what it cannot see. (for CFG-P3)

### Server test configuration

A server workspace's `vitest.config.ts` is this configuration, or extends it with Vitest's `mergeConfig` for a need of its own ([integration testing](../../../.agents/rules/integration-testing.md)).

- **CFG-18** `./vitest/server` is a Vitest configuration in Node with two projects.
  `unit` runs the `*.spec.ts` files of `src/` and `scripts/` and the `*.test.ts` files of `test/public/`; `integration` runs the `*.integration.ts` files of `test/`, `src/` and `scripts/`.
  A run of one project runs no file of the other. (for CFG-P1)
- **CFG-44** Under the configuration of CFG-18, whatever a case replaced with Vitest is back after it: mocks, globals, variables of the environment, and the platform's timers and clock. (for CFG-P3)
- **CFG-19** An `integration` case that takes longer than 10 s fails, and so does a hook that takes longer than 30 s, which is what a restart of a service needs. (for CFG-P4)
- **CFG-20** Coverage counts every TypeScript file of `src/` except the tests, also a file that no test loads, and is written as a summary and in full.
  Without it, a file that nobody tests would not lower the number. (for CFG-P3)
- **CFG-23** A case marked `only` fails the run, on a workstation as in CI, under the configuration of CFG-18 and under the Vitest command of CFG-15: otherwise every other case is skipped and the run still passes.
  `--allowOnly` on the command line lifts it for one run. (for CFG-P3)

### The end of a case

A stub that checks what it was asked needs to know when the case is over.

- **CFG-21** `atCaseEnd(check)` runs `check` once when the case ends, and the case fails with the error `check` throws.
  Called in a hook that runs before each case, it belongs to that case; called while a file loads, to the file, which then fails.
  This holds with the configuration of CFG-18. (for CFG-P3)
- **CFG-22** Where the check would be dropped without a word, `atCaseEnd` throws instead: in a hook that runs once before the cases, and in any run without the configuration of CFG-18, another runner's included. (for CFG-P3)

### A port for a test

A test that starts a program has to tell it a port before the program listens.

- **CFG-52** `freePort()` gives a loopback port that nobody who asks for any port gets during the next 30 s, while a program that names it can listen there.
  Linux keeps it back for 60 s, so the time holds by inspection.
  Without it, another test takes the port first, and a run fails by chance. (for CFG-P3)

### Public surface

The package's entries are the contract workspaces extend and run.

- **CFG-5** `@offscreen/config` exports exactly `./typescript/base`, `./typescript/node`, `./typescript/scripts`, `./typescript/web`, `./tsc-build`, `./lint-deps`, `./unit-test-vitest`, `./unit-test/vitest-reporter`, `./unit-test/guard`, `./case-end`, `./free-port` and `./vitest/server`, each of the kind that [Offers](#offers) names.
  Without it, a name that every workspace uses could go missing. (for CFG-P1)

## Services

None: the package is configuration, commands and test stubs; it has no operation of a server.

## Files

The unit has no `src/`, so its files are listed here by their path in the package.

- `typescript/base.json`: the compiler baseline (CFG-1); not a module setting.
- `typescript/node.json`, `typescript/web.json`, `typescript/scripts.json`: one preset each (CFG-2 to CFG-4, CFG-24); no loosened baseline setting.
- `bin/tsc-build.ts`: the build command (CFG-6 to CFG-9); no compiler setting.
- `bin/lint-deps.ts`: the dependency rules command (CFG-10, CFG-11, CFG-25, CFG-26, CFG-49, CFG-51); no rule of its own.
- `bin/unit-test-vitest.ts`: the Vitest command (CFG-15, CFG-23, CFG-34 to CFG-36, CFG-46, CFG-47); no time of its own.
- `unit-test/limit.ts`: the one limit and the report of cases over it (CFG-13, CFG-29); no runner.
- `unit-test/vitest-reporter.ts`: measures cases (CFG-28) and gives every project the guard, what its files share and their order (CFG-12, CFG-16, CFG-45, CFG-46, CFG-48, CFG-50); not the limit.
- `unit-test/vitest-file-order.ts`: puts files of one environment together (CFG-48); no order inside a group.
- `unit-test/vitest-file-end.ts`: clears what a file leaves in its process (CFG-45); no hook for cases.
- `unit-test/guard.ts`: refuses real effects in a unit test (CFG-16, CFG-37 to CFG-39); no stub.
- `unit-test/case-end.ts`: `atCaseEnd` (CFG-21, CFG-22); no check of its own.
- `vitest/server.ts`: the server configuration (CFG-18 to CFG-20, CFG-23, CFG-44, CFG-46); no workspace's need.
- `vitest/free-port.ts`: `freePort` (CFG-52); no program is started here.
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

### Defects to fix

- **Defect:** no check of the dependency rules reads the commands of this package, nor any file that belongs to no workspace, such as `scripts/` and `infra/`, although [every check covers every file](../../../docs/system/engineering-environment.md#engineering-system). Decides: the tech lead, how. Waits: CFG-P5, CFG-49, CFG-51.
- **Defect:** each web package and the web app keep their own copy of the test settings, and the copies differ: only some run React in strict mode, and none restores replaced globals after a case by configuration, so some files never do. One case can change the next, and mistakes that strict mode would show pass. Decides: the tech lead, how. Waits: CFG-P1, CFG-44 ([#319](https://github.com/DenisSkulovic/offscreen-rpg/issues/319)).

### Questions for the owner

No question was found: nobody outside the team feels anything here.

### For the tech lead to find out

- **Needs clarification:** what may an interrupted build leave? One that is stopped while it compiles leaves its staging folder behind, which Git ignores and no later build removes. One that is stopped while it writes leaves `dist` partly new until the next build. Recommended: a build removes the folders that no running build owns. Decides: the tech lead. Waits: CFG-6, CFG-9.
