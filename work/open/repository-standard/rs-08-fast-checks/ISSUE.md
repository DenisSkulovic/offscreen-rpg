# RS-08 | Unit tests, typecheck and build take seconds

**Type:** Tooling
**State:** Done
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** none open; the first part is merged
**Selected by:** owner, 2026-12-25, with a yes to change the protected quality controls listed under Scope

## Outcome

A coding agent waits seconds, not minutes, for the unit tests, the typecheck and the build, and they check what they checked before.

## Requirements

- **Kind of change:** requirements change of the shared configuration: the files of a unit test run share a process (CFG-45 to CFG-48). The typecheck and the build are maintenance (perfective), judged by CFG-1 to CFG-9 and the strict checking of the [engineering environment](../../../../docs/system/engineering-environment.md).
- **Open questions:** none.

## Scope

- **In scope:** the Vitest command of `@offscreen/config`; the API's and the web app's test configuration; TypeScript 7 for typecheck and build, with Microsoft's compatibility package (TypeScript 6) for the tools that load the compiler as a library; the few types it judges differently.
- **Out of scope:** another test runner; the smaller steps of the push.
- **Removed or replaced:** a process for each unit test file; TypeScript 5.9 as the compiler of the checks.

## Specification impact

| Specification | Disposition | Evidence or decision                                                   |
| ------------- | ----------- | ---------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                                    |
| System        | Unchanged   | The same checks, faster                                                |
| Component     | Changed     | `packages/foundation/config`: CFG-45 to CFG-47                         |
| Related pages | Changed     | [Testing](../../../../.agents/rules/testing.md): files share a process |

## Plan

1. Unit test files share a process, with a clean start for our own modules.
2. TypeScript 7 for typecheck and build, after planted mistakes show that it refuses what 5.9 refused.

## Verification plan

- **Acceptance criteria:** every suite passes in ten random orders; the built JavaScript is the same byte for byte; every planted type mistake is refused.
- **Checks:** the integration tests of `packages/foundation/config`; both compilers over every unit; the push.

## Footprint

| Lines              | Expected added | Expected removed | Actual added | Actual removed |
| ------------------ | -------------- | ---------------- | ------------ | -------------- |
| Tool configuration | 150            | 80               | 143          | 20             |
| Tests              | 150            | 20               | 155          | 7              |

## Progress

- 2026-12-25: measured one unit at a time on four processors. Unit tests of all 36 suites: 136 s with a process for each file, 49 s shared. Story Play as the push runs it: 23 s against 3 s. Typecheck of all units: 71 s against 11 s with TypeScript 7.1.2. Build of all packages but the web app: 35 s against 5.5 s; the JavaScript is the same in the 23 that built.
- 2026-12-25: files share a process. All suites pass in four random orders; all of them with coverage take 58 to 81 s, two at a time on four processors, against 140 s in the push before.
- 2026-12-25: TypeScript 7. Nine kinds of planted mistakes in copies of three packages gave the same number of errors with both compilers in all 27 runs, about 5,700 errors; two were placed on another line. A build of everything takes 14 s and a typecheck of everything 15 s. Both name what 5.9 took from a neighbor: `node` types in two packages, CSS imports in the design system, one inferred return type.
- 2026-12-25: RS-07 had set `noEmit` for the API, and the release build of the API image inherited it and wrote nothing. Corrected, with a test of that build (API-2).
- 2026-12-25: independent review of f628230a39 asked for changes. A tracer, stub or fake clock of one file could reach the next; corrected with a test through the real OpenTelemetry API. The guide's command for one file, the gate's list and the short form `--project unit` are corrected too.
- 2026-12-25: six more random orders, ten in all. One web spec left the browser's storage blocked and failed another file in three of them; corrected, and that package passes in five orders. The JavaScript of all 26 units is the same byte for byte with both compilers.
- 2026-12-25: Bun 1.5.0 compared for every package. It passes all tests of 17 of 36 without changes and is two to five times faster there. The web packages need a browser environment it does not get from our configuration. Not adopted here.
- NOT RUN: the API and Web images.
- 2026-12-25: a worker was replaced at each change between files with and without a browser environment: 22 processes for the 39 files of the web app. Grouped, it is 5, and its unit tests take 2.7 s instead of 5.7 s. Not done: faster polling of the testing library, which has no setting; it would save about 3 s over all web packages.
- 2026-12-25: all suites with coverage and no cache, two at a time on four processors: 42 s in the usual order, 45 s in a random one. The slowest web spec looks for its result every 5 ms instead of 50: 0.5 s instead of 2 s.
- 2026-12-25: closed. The remaining ideas for a shorter push (one format check, the structure gate) are not part of this outcome.
