# RS-08 | Unit tests, typecheck and build take seconds

**Type:** Tooling
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/fast-checks`
**Selected by:** owner, 2026-12-25, with a yes to change the protected quality controls listed under Scope

## Outcome

A coding agent waits seconds, not minutes, for the unit tests, the typecheck and the build, and they check what they checked before.

## Requirements

- **Kind of change:** requirements change of the shared configuration: the files of a unit test run share a process (CFG-45 to CFG-47). The typecheck and the build are maintenance (perfective), judged by CFG-1 to CFG-9 and the strict checking of the [engineering environment](../../../../docs/system/engineering-environment.md).
- **Open questions:** none.

## Scope

- **In scope:** the Vitest command of `@offscreen/config`; the API's and the web app's test configuration; TypeScript 7 for typecheck and build, with TypeScript 5.9 kept for the tools that need its programming interface; the few types it judges differently.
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
| Tool configuration | 150            | 80               |              |                |
| Tests              | 150            | 20               |              |                |

## Progress

- 2026-12-25: measured one unit at a time on four processors. Unit tests of all 36 suites: 136 s with a process for each file, 49 s shared. Story Play as the push runs it: 23 s against 3 s. Typecheck of all units: 71 s against 11 s with TypeScript 7.1.2. Build of all packages but the web app: 35 s against 5.5 s; the JavaScript is the same in the 23 that built.
