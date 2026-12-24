# FE-01 | The web app has no known published advisory, and "Try again" recovers

**Type:** Fix
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-01-next-security`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

`pnpm audit --prod` names neither `next`, `sharp` nor `happy-dom`. When a page fails because the API failed, "Try again" reads it from the server again. The unused image optimizer answers 404.

## Requirements

- **Kind of change:** requirements change (WEB-30 made precise, WEB-64 added), and corrective maintenance against WEB-42 and WEB-43.
- **Requirements built to:** [WEB-30, WEB-42, WEB-43, WEB-64](../../../../apps/web/REQUIREMENTS.md).
- **Open questions:** none.

## Scope

- **In scope:** the versions of `next` and `happy-dom`; `error.tsx`, `global-error.tsx`; `next.config.ts`; how the request failure record finds its request.
- **Out of scope:** Next's lint plugin, which is a quality control (FE-03); advisories of server-side packages.
- **Investigated source:** `apps/web`, and Next's installed source for `retry` and `onRequestError`.
- **Removed or replaced:** the `reset` recovery, and the private context value that carried a request's failure.

## Specification impact

| Specification | Disposition | Evidence or decision                         |
| ------------- | ----------- | -------------------------------------------- |
| Product       | Unchanged   | Recovery and reference were already promised |
| System        | Unchanged   | No guarantee between units changes           |
| Component     | Changed     | `apps/web/REQUIREMENTS.md`: WEB-30, WEB-64   |
| Related pages | Unchanged   | None repeats these statements                |

## Plan

Requirement, failing test, code; then the upgrade, judged by the same tests.

## Verification plan

- **Acceptance criteria:** the built server recovers after one failed read; `/_next/image` answers 404; a failed request's record holds its class and reference.
- **Checks and verification points:** web unit tests and types, the built-server suite, `pnpm check:structure`; browser journeys on `main` after landing.
- **Not assigned here:** none.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 30             | 20               | 32           | 23             |
| Tests         | 100            | 10               | 87           | 14             |
| Documentation | 5              | 2                | 2            | 1              |

## Progress

Done. The independent review found two High findings, an address without the script policy and a case that could not fail; both are corrected and confirmed.

## Verification record

| Check                                                                                                                 | Result                                                                                  |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Red run on the unchanged code: WEB-30 in a browser, WEB-64, both retry cases, and later the kept-trace case of WEB-42 | FAIL, as each statement names                                                           |
| `apps/web` unit tests, types, lint                                                                                    | PASS (268 tests)                                                                        |
| Built server: host and telemetry suites                                                                               | PASS                                                                                    |
| Unit tests and types of the ten web packages                                                                          | PASS                                                                                    |
| `pnpm check:structure`                                                                                                | PASS                                                                                    |
| `pnpm audit --prod`                                                                                                   | No finding for `next`, `sharp` or `happy-dom`; server-side packages still have findings |
| Browser journeys                                                                                                      | NOT RUN; they run on `main` after landing                                               |
