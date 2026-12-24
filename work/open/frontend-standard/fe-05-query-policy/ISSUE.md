# FE-05 | The session scope sets the policy of reads and commands once

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-05-query-policy`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

Under the session scope a read is fresh for 30 seconds and retried once, only after a transient failure. A command is never retried and never held while offline to be sent later. A feature states only its exceptions.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [AW-19, AW-20, AW-27, AW-28](../../../../packages/web/authn/REQUIREMENTS.md#required-behavior) and [WH-24, WH-27, WH-28](../../../../packages/web/http/REQUIREMENTS.md#required-behavior). Unchanged and judged against: STW-5, STW-16, STW-24, SPW-8, SPW-24, LW-10, LW-23, ADW-28, ADW-29, BLW-4, BLW-5.
- **Open questions:** none.

## Scope

- **In scope:** the defaults of the scope's query client, the retry rule, the type of a command's `meta`, the call sites that repeated them, and the query client of the feature tests.
- **Out of scope:** typed refusal tables, reading on a click, reopening a refused event stream, and workbench reads on reconnect (FE-16); moving or renaming hooks (FE-08 to FE-13).
- **Investigated source:** every query and mutation of the web packages, the two layouts of `apps/web` that mount the scope, and the installed source of TanStack Query.
- **Removed or replaced:** three copies of the retry rule and `abort-signal.ts`, with their specs; the five runtime checks of the abort signal; the repeated options of every read and command; the `once` wrapper of the library loader; the export of `isTransientFailure`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                     |
| ------------- | ----------- | ---------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No screen changes                                                                        |
| System        | Unchanged   | The rule that a failed command is never sent twice keeps its meaning; one place holds it |
| Component     | Changed     | Statements above; file lists and bounds of stories, story-play and library               |
| Related pages | Changed     | `web-data.md`, the READMEs of authn-web and web-http                                     |

## Plan

Requirement, failing test, code, providers before consumers; then one round of corrections after the independent review, in the same order.

## Verification plan

- **Acceptance criteria:** a command issued offline under the real scope fails at once and is not sent on reconnect; a refused read is not repeated.
- **Checks and verification points:** unit tests, types and lint of the web packages and `apps/web`, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** the browser journeys, which run on `main` after the landing.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 123          | 160            |
| Tests         | not estimated  | not estimated    | 233          | 169            |
| Documentation | not estimated  | not estimated    | 84           | 79             |

Documentation excludes this record and the epic. Manifests and the lockfile add 10 lines and remove 1.

## Progress

Done. The independent review approved it without a High finding; its five corrections are made.

## Verification record

| Check                                                                                                      | Result                                                                              |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Red run on the unchanged code: WH-24, WH-28, AW-20                                                         | FAIL, as each statement names; among them, an offline command that Query holds back |
| Red run of the corrections: WH-24, AW-27, AW-28                                                            | FAIL                                                                                |
| `networkMode` removed from the scope for a trial: AW-20, STW-16, STW-24, SPW-8 twice, ADW-28, BLW-4, BLW-5 | FAIL, all 8 offline cases                                                           |
| Unit tests of the eight touched web packages and `apps/web`                                                | PASS                                                                                |
| Types and lint of the eight packages, types of `apps/web`                                                  | PASS                                                                                |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                | PASS                                                                                |
| Browser journeys                                                                                           | NOT RUN here; they run on `main` after the landing                                  |

## Closure

- **Specifications reconciled:** see the specification impact.
- **Remaining:** the developer capabilities of New Story are now fresh for 30 seconds like every read, where they were read again on each visit. No requirement depends on it.
