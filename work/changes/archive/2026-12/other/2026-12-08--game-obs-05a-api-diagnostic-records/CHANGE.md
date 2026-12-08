# GAME-OBS-05A | Missing API diagnostic records

**State: DONE AT SOURCE SCOPE.** Compact direct Change, squash-joined to `main` at `9c842488a`. Independent source review ACCEPT of `3551f9825b502940b078619a1719bf6d63b0fcf0`.

## Authority

Owner commission 2026-12-08, compact direct Change. Base: `main` `f3906232293f444bbe3b204d263a75bb77eb2e2c`. Branch `change/game-obs-05a-api-diagnostic-records`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-05a`. Target `main` after review. Owner commission to join after review, same date. No Docker trial or paid call.

## Outcome

Two API warnings reach Loki. A failed Workflow start from a request was written through Nest's logger, which replaced it with `nest warning`; it is now written by the injected process logger as fixed text. `redis connection error` was already written that way and the Collector dropped it. The Collector admits both at WARN only and keeps no field. The [signal contract](../../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the vocabulary.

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

## Review

**ACCEPT** at source scope, candidate `3551f9825b502940b078619a1719bf6d63b0fcf0` (2026-12-08, independent source review, relayed by the owner). No blocking findings.

**Recorded with the acceptance:**

1. **Repeated Redis warning (observation).** `redis connection error` repeats on every reconnect attempt of each API Redis client, with backoff capped near two seconds. A Redis outage therefore produces a steady stream of WARN records in Loki, as it already did on stdout. The [runbook](../../../../../../docs/runbooks/development-observability.md#health-is-not-data) tells the operator how to read it.
2. **Native proof limit.** No real Collector has loaded these two rule edits, and neither record has been seen delivered to Loki. The source tests run the rules' regular expressions in JavaScript, not OTTL.
