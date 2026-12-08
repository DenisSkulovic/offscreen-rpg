# GAME-OBS-05A | Missing API diagnostic records

**State: SOURCE CANDIDATE, awaiting focused independent review.** Not on `main`.

## Authority

Owner commission 2026-12-08, compact direct Change. Base: `main` `f3906232293f444bbe3b204d263a75bb77eb2e2c`. Branch `change/game-obs-05a-api-diagnostic-records`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-05a`. Target `main` after review. No main merge, Docker trial or paid call in this assignment.

## Outcome

Two API warnings reach Loki. A failed Workflow start from a request was written through Nest's logger, which replaced it with `nest warning`; it is now written by the injected process logger as fixed text. `redis connection error` was already written that way and the Collector dropped it. The Collector admits both at WARN only and keeps no field. The [signal contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the vocabulary.

**Exclusions:** business logic, Workflow start and recovery behavior, financial authority, the Nest logger, dependencies, Compose topology, tracing.

## Proof

| Check                                                             | Result                                  |
| ----------------------------------------------------------------- | --------------------------------------- |
| `turbo run build typecheck test` for the API and its dependencies | PASS (54/54 tasks)                      |
| `@offscreen/api` tests                                            | PASS (82/82)                            |
| `infra/platform/observability/tests/d1-*.test.mjs`                | PASS (83/83)                            |
| ESLint on changed source and tests; `pnpm lint:deps`              | PASS (0 dependency errors, 37 warnings) |
| A real Collector loading these rules, and delivery to Loki        | NOT RUN                                 |

The Redis producer test uses real Redis clients against a closed port and replaces only the Temporal connection.

## Note for review

`redis connection error` repeats on every reconnect attempt of each API Redis client, with backoff capped near two seconds. A Redis outage therefore now produces a steady stream of WARN records in Loki, as it already did on stdout.
