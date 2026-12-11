# GAME-OBS-03 | Worker and Story Play activity diagnostics

**State: DONE AT SOURCE SCOPE.** Compact direct Change, squash-joined to `main` at `cb35cdfbe`. Independent source review ACCEPT of `39594bb913b42212c2b8f6130c9cb60da34e201c`.

## Authority

Owner commission 2026-12-08. Base: `main` `9cf2a3c88d75551661d284a71afd9b0bfea30b25`. Branch `change/game-obs-03-activity-diagnostics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-03`. Target `main` after review.

## Outcome

The existing Story Play Activity wrapper reports each execution's start and settlement through an optional `reportActivity` callback, and the Worker writes the reports to its Pino logger. Six role messages keep their own text; any other stays `worker diagnostic`. The emitted vocabulary is owned by the [Story Play](../../../../../packages/domain/story-play/README.md#activity-diagnostics) and [Worker](../../../../../apps/worker/README.md#logs-and-telemetry) READMEs. Activity results, thrown failures, retries, heartbeats and cancellation are unchanged.

**Exclusions:** Collector, development launcher, Workflow behavior, financial authority, provider dispatch, database. No new dependency.

## Proof

| Check                                                                          | Result                       |
| ------------------------------------------------------------------------------ | ---------------------------- |
| `turbo run build typecheck test` for Story Play, Worker and their dependencies | PASS (20/20 tasks)           |
| `@offscreen/story-play` unit tests                                             | PASS (357/357)               |
| `@offscreen/worker` tests                                                      | PASS (22/22)                 |
| `turbo run build` (all), then `pnpm lint:deps`                                 | PASS (0 errors, 32 warnings) |
| Prettier and ESLint on changed source and tests                                | PASS                         |
| Temporal, database or Collector runs                                           | NOT RUN                      |

## Limits

`activity cancelled` is recorded only when the Activity throws Temporal's `CancelledFailure`. A cancellation that reaches the wrapper as another error (for example an abort raised by a library) is sanitized to a failure, as before, and recorded as `activity failed`.

## Review

**ACCEPT**, candidate `39594bb913b42212c2b8f6130c9cb60da34e201c` (2026-12-08, focused independent source review, relayed by the owner). No blocking findings. The cancellation limitation above and the native proof limits stand.

**Nonblocking observations**, kept with the [Worker README](../../../../../apps/worker/README.md#logs-and-telemetry):

1. Activity records carry no per-execution identifier; correlating a start with its settlement is future work.
2. A Collector that admits the activity fields must validate them independently.

**Remaining**, downstream qualification, NOT RUN: a Worker running Activities against Temporal, and record delivery to a Collector.
