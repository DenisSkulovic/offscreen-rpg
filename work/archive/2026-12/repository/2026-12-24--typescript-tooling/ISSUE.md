# TEST-02 | Scripts in TypeScript, tidy tests, no gap in coverage

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `maintenance/typescript-tooling`
**Selected by:** owner, 2026-12-24

## Outcome

The scripts, tools and tests that stay are TypeScript, checked like product code. The integration cases the audit of TEST-01 called untidy are tidy. Code that no test reaches is covered where a failure would matter.

## Requirements

- **Kind of change:** a requirements change in the [engineering environment](../../../../../docs/system/engineering-environment.md) (every script is TypeScript) and in `@offscreen/config` (CFG-5, CFG-24); otherwise maintenance.
- **Requirements built to:** the [integration testing standard](../../../../../.agents/rules/integration-testing.md) and the unchanged statements of every unit whose files move.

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
| System        | Changed     | [Engineering environment](../../../../../docs/system/engineering-environment.md)   |
| Component     | Changed     | `@offscreen/config` CFG-5, CFG-24                                                  |
| Related pages | Changed     | Every page that names a converted file; the test runner sentence of the code rules |

## Plan

1. The shared commands, the root compiler and Vitest configuration, and the check. Built.
2. Convert by area: repository checks; the development stack; the other infrastructure, tools and app test support. Built.
3. Tidy the integration cases left by the audit. Built.
4. Cover what neither unit nor integration tests reach, where a failure would matter. Built.

## Verification plan

- The converted tests have the same titles as before and pass; each converted command is started once.
- `raw-javascript.check.ts` fails before the conversion, with 162 files, and passes after it.
- Lint, typecheck, `pnpm check:structure` with the reviewed revision, and the pre-push hook.

## Footprint

The folders in scope, root `package.json`, `turbo.json`, the workflows and every file that names a converted path.

## Progress

- **Converted:** every live script, tool and test, 162 files. `raw-javascript.check.ts` names the files that must stay JavaScript; the old installers wait for their replacements. `infra/development` has its own type check and lint, like any package; as part of the root program it made the lint run out of memory.
- **Controls, changed only as the names require:** the structure gate, its lint rules and the coverage floors name the `.ts` files, so the converted scripts stay under the same limits; `typecheck:root` runs with every push. No limit, floor or allowance moved.
- **Tidied:** the 130 package, app and tool cases the audit left. Nine replaced test files were deleted with the owner's word. No statement lost its test, and coverage of the measured units is the same or higher.
- **Tests that could not fail, found on the way:** the refusals of migration 0027 passed whichever stop fired, and eight Kubernetes statements asserted a pattern or skipped Jobs. About a dozen Document Collections cases pass but were never seen to fail.
- **Covered:** an image job already authorized is not paid again, a lost Customer creation, a refused inspection stream, a grep out of time, and release files changed while they are read. AN-49 waited for a timer and now waits for the stalled request.
- **Defects fixed:** `review:change --head` without a value crashed; a blank monitor setting failed the monitored command; the trace check missed titles after a typed `test.each`.
- **Requirements marked `(not built)`** where the old todo helpers hid it: about 30 statements of the platform services in the release definition, KND-4, and DEV-1 to DEV-3.
- **On GitHub:** the first run (`a44e9dd242`) failed on one case that also paid for starting ESLint, 10.6 s; the start moved to the setup. The limit stands.
- **NOT RUN:** `pnpm dev` as a whole, the codec qualification's `--full`, anything against a cluster.
- **Leads:** kept in the [repository health epic](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/work/open/repository-health/EPIC.md).
