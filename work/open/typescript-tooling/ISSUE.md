# TEST-02 | Scripts in TypeScript, tidy tests, no gap in coverage

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `maintenance/typescript-tooling`
**Selected by:** owner, 2026-12-24

## Outcome

The scripts, tools and tests that stay are TypeScript, checked like product code. The integration cases the audit of TEST-01 called untidy are tidy. Code that no test reaches is covered where a failure would matter.

## Requirements

- **Kind of change:** a requirements change in the [engineering environment](../../../docs/system/engineering-environment.md) (every script is TypeScript) and in `@offscreen/config` (CFG-5, CFG-24); otherwise maintenance.
- **Requirements built to:** the [integration testing standard](../../../.agents/rules/integration-testing.md) and the unchanged statements of every unit whose files move.

## Owner decisions

- 2026-12-24: tidy matters more than merely working; eliminate `.mjs` as much as possible; mind coverage, within reason and industry convention.
- The controls change only as the new file names require. No limit, floor, rule or allowance changes.

## Scope

- **In scope:** about 24,800 lines of JavaScript in `scripts/`, `infra/development`, `infra/monitoring`, `infra/images`, `infra/kubernetes`, `infra/kind`, `tools/`, the test support of the apps and the checks of the documents.
- **Out of scope:** the old Kubernetes installers and the scripts that drive them. INFRA-REQ-01 deletes them once each has its replacement, so converting them first would be lost work.

## Specification impact

| Specification | Disposition | Evidence or decision                                                               |
| ------------- | ----------- | ---------------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior of the product changes                                                 |
| System        | Changed     | [Engineering environment](../../../docs/system/engineering-environment.md)         |
| Component     | Changed     | `@offscreen/config` CFG-5, CFG-24                                                  |
| Related pages | Changed     | Every page that names a converted file; the test runner sentence of the code rules |

## Plan

1. The shared commands, the root compiler and Vitest configuration, and the check. Built.
2. Convert by area: repository checks; the development stack; the other infrastructure, tools and app test support.
3. Tidy the integration cases left by the audit.
4. Cover what neither unit nor integration tests reach, where a failure would matter.

## Verification plan

- The converted tests have the same titles as before and pass; each converted command is started once.
- `raw-javascript.check.ts` fails before the conversion, with 162 files, and passes after it.
- Lint, typecheck, `pnpm check:structure` with the reviewed revision, and the pre-push hook.

## Footprint

The folders in scope, root `package.json`, `turbo.json`, the workflows and every file that names a converted path.

## Progress

- **Built:** `@offscreen/config` in TypeScript (12 unit and 42 integration cases pass); the root configuration; the check, which fails as it should.
