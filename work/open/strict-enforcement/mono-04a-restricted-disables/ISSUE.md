# MONO-04A | Disabling a correctness-boundary rule is itself an error

**Type:** Improvement (tooling; changes quality controls)
**State:** Done
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (direct: outlaw silencing those rules)

## Outcome

An `eslint-disable` that names a correctness-boundary rule is a lint error, even with a description. A described disable of a project-default rule (control-character regex, a query dependency array, an accessibility exception) still works. Agents cannot silence `any`, `!`, unsafe typed operations, `@ts-` comments, deprecated APIs, or unsupported Node builtins in source.

## Requirements

- **Kind of change:** requirements change. The accepted target is written into [No hidden debt](../../../../docs/system/engineering-environment.md#engineering-system) and [the compiler is a correctness boundary](../../../../.agents/rules/code-quality.md#typescript-conventions) before the linter change.
- **Requirements built to:** those two headings after this issue's specification edit. Unchanged: Strict checking (a preset rule is relaxed only in the configuration); D-tier inline exceptions remain for project-default rules.
- **Open questions:** none.

## Scope

- **In scope:** `eslint.config.mjs` `no-restricted-disable` with the correctness-boundary list; a durable pass/fail witness; the two specification sentences.
- **Out of scope:** fixing existing `no-explicit-any` disables (MONO-FIX-INV); banning every disable (`noInlineConfig` on the main linter); the experimental-Node `allowExperimental` decision on the careful-fix branch.
- **Investigated source:** main `aeb12a5ac`. Six current disables of `@typescript-eslint/no-explicit-any` (Temporal harnesses and models fixtures) will fail the new rule until those files are fixed. No current disables of the other banned rules.
- **Removed or replaced:** nothing. D-tier described disables stay.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                             |
| ------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | unchanged   | No participant-facing behavior.                                                                                                                                                  |
| System        | changed     | [No hidden debt](../../../../docs/system/engineering-environment.md#engineering-system): an inline exception cannot disable a correctness-boundary check.                        |
| Component     | unchanged   | No package contract.                                                                                                                                                             |
| Related pages | changed     | [Code quality](../../../../.agents/rules/code-quality.md#typescript-conventions) names the banned disable list and keeps D-tier exceptions. [Epic](../EPIC.md) lists this issue. |

## Plan

1. Write the two specification sentences.
2. Add a witness that a banned disable is refused and a described `no-control-regex` disable is not (`scripts/repo-tools/restricted-disable.test.mjs`). See it fail.
3. Turn on `@eslint-community/eslint-comments/no-restricted-disable` with the list beside `require-description`.
4. See the witness pass. Do not rewrite the six `no-explicit-any` test disables.

## Verification plan

- **Acceptance criteria:** the witness refuses `eslint-disable-next-line @typescript-eslint/no-explicit-any` and does not report `no-restricted-disable` for a described `no-control-regex` disable. `node --test scripts/repo-tools/restricted-disable.test.mjs` and `node --test scripts/repo-tools/check-structure.test.mjs` pass. Local `pnpm check:structure` fails until merge uses `--allow-control-change` of the reviewed revision.
- **Checks and verification points:** those two test files; `pnpm exec eslint` on one of the six existing `no-explicit-any` disables (must report `no-restricted-disable`); Prettier on changed files.
- **Not assigned here:** repository-wide `pnpm lint`; fixing the six existing disables.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------: | ---------------: | ------------ | -------------- |
| Product code  |             20 |                0 |              |                |
| Tests         |             40 |                0 |              |                |
| Documentation |             80 |                0 |              |                |

## Progress

Source built. Owner directed commit, push and join to `main` (2026-12-11). Independent review NOT RUN.

## Verification record

Worktree `/home/dskul/projects/offscreen-rpg-mono-04a-restricted-disables`, branch `change/MONO-04A-restricted-disables`, base `aeb12a5ac`, Node 24.19.0, pnpm 11.19.0, Linux, 2026-12-11.

| Command                                                                            | Result                                                                                                 |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `node --test scripts/repo-tools/restricted-disable.test.mjs`                       | PASS, 2 tests (banned `no-explicit-any` disable refused; described `no-control-regex` disable allowed) |
| `pnpm exec eslint packages/ai/models/test/fixtures/sse.ts --max-warnings 0`        | FAIL as intended: `no-restricted-disable` on the existing `no-explicit-any` comment                    |
| `pnpm exec eslint scripts/repo-tools/restricted-disable.test.mjs --max-warnings 0` | PASS                                                                                                   |
| `node --test scripts/repo-tools/check-structure.test.mjs`                          | PASS, 13 tests                                                                                         |
| `pnpm exec prettier --check` on changed production and spec files                  | PASS                                                                                                   |
| `pnpm check:structure`                                                             | FAIL as intended: `eslint.config.mjs` without `--allow-control-change`                                 |
| `pnpm lint`                                                                        | NOT RUN (repository-wide; not assigned)                                                                |

## Closure

- **Specifications reconciled:** [No hidden debt](../../../../docs/system/engineering-environment.md#engineering-system) and [the compiler is a correctness boundary](../../../../.agents/rules/code-quality.md#typescript-conventions) now refuse disabling a correctness-boundary rule. D-tier described exceptions unchanged.
- **Removed:** nothing. D-tier described disables stay.
- **Remaining:** six `@typescript-eslint/no-explicit-any` disables, owned by MONO-FIX-INV. Independent review NOT RUN (owner directed join).
