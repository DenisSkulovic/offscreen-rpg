# GAME-OBS-01 | Structured API failure diagnostics

**State: IMPLEMENTED — REVIEW PENDING.** Compact direct Change.

## Authority

Owner commission 2026-12-08. Base: `main` `50153e81c374e9d0869aa87a375f1cf3829d7ef4`. Branch `change/game-obs-01-api-failure-diagnostics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-01`. Target `main`; no merge before independent review.

## Outcome

Every `/api` failure classified as HTTP 5xx writes one `request exception` error record with `code`, `status` and the server-generated `requestId`, including failures after a stream has started. Without a process logger, the generic `internal_error` line stays. Nothing from the error or the request is logged. Classification, response bodies, statuses and non-`/api` handling are unchanged.

## Scope

`apps/api/src/{app.ts,bootstrap/configure-http.ts,http/problem-details.filter.ts}`, `apps/api/test/problem-details.test.mjs`, this record and the open Changes index.

**Exclusions:** Worker, SDK, Collector, financial authority, route semantics, deployment configuration, new dependencies. No Docker, live provider calls or broad qualification.

## Proof

| Check                                                                         | Result          |
| ----------------------------------------------------------------------------- | --------------- |
| `pnpm exec turbo run build --filter=@offscreen/api...`                        | PASS (18 tasks) |
| `node --test` on `problem-details`, `request-logging` and `nest-logger` tests | PASS (8/8)      |
| `pnpm --filter @offscreen/api test`                                           | PASS (80/80)    |
| `pnpm --filter @offscreen/api typecheck`                                      | PASS            |
| Prettier and ESLint on the changed source and test files                      | PASS            |

**Remaining:** independent focused diff review before the join. Records reaching a Collector or Grafana from a running process: NOT RUN.

The request id pattern in the filter repeats the one in `bootstrap/request-logging.ts`, which is outside this scope.
