# WH-CONF-01 | The web transport meets its requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets, starting with web-http and authn-web.

## Requirements

Judged against the unchanged [web-http set](../../../../../packages/web/http/REQUIREMENTS.md), WH-1 to WH-22; its specification tests are the judge.

## Result

| Statement | Change                                                                                                                                                                                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WH-4      | Every call sends `Accept: application/json`.                                                                                                                                                                                                                                      |
| WH-5      | Invalid caller input (path, header value, body, origin) throws a `TypeError` before sending, never `ApiError(0, 'transport')`, so no retry policy treats it as transient.                                                                                                         |
| WH-13     | `ApiError.problem` carries the problem document the caller's schema validated; the transport's special case for `certainAfter` on a `404 launch_unknown` is removed. stories-web reads `problem.certainAfter`, which Story Play's problem schema allows only on `launch_unknown`. |
| WH-16     | A body failure after the headers keeps the response status (`timeout` or `transport`); the `401`/`404` special case is removed.                                                                                                                                                   |
| WH-22     | Bodies are read through a byte-counted stream and refused above 4 MiB (`response_too_large`), placed with the deadlines as policy.                                                                                                                                                |
| WH-9      | Not built here: the host's server instrumentation (WEB-41) propagates the active context on `fetch`; the transport adds no tracing. The set records this.                                                                                                                         |

**Removed:** the race-based body reader, the separate pre-header and post-header failure mappers (one `failure` remains), the `certainAfter` constructor parameter, three `request.ts` lint suppressions (complexity, length) whose debt is gone. Input checks moved to `src/input.ts` with the path check split into its literal and decoded readings.

## Verification

web-http 19 PASS, 1 todo (WH-9); stories-web 42 PASS, 15 todo; story-play-web 53 PASS; admin-web, library-web and story-workbench-web unchanged counts; Web's transport config test 41 PASS; typecheck of every consumer clean; eslint clean on web-http; `check:structure` PASS. Journeys NOT RUN.
