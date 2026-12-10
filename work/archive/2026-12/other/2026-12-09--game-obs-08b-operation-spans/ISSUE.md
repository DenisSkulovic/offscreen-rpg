# GAME-OBS-08B | API operation child spans

**State: DONE at source scope (2026-12-09).** Compact direct Change. Accepted candidate `133ee5b02`, zero blocking findings; squash-joined to `main` at `d0e9c0e99`. The running stack is NOT RUN.

## Authority

Owner commission 2026-12-09, compact direct Change after the joined GAME-OBS-08A. Baseline `c4050851ca523fbf82b05783778ce2c68b97f484`, with `main` `3a097684e` (DEV-07C-4 braces) merged in before review. Branch `change/game-obs-08b-operation-spans`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-08b`. No paid call, no new dependency or service, no change to the primary checkout or running stack.

## Outcome

A request trace shows its session check, story operation and start request as child spans. The [platform contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the signal and the [runbook](../../../../../docs/runbooks/development-observability.md#request-traces) its use. No dashboard, sampling, exporter, Grafana, metric, domain or financial change.

## Rollout

Follow the [steps for mounted files](../../../../../docs/runbooks/development-observability.md#pulling-changes-to-mounted-files). An older Collector drops every child span; a record written inside an operation then names a span Tempo does not have, and its trace link still opens the request.

## Concurrent work

- **DEV-07C-4** batch 1 (mandatory braces) joined during construction and merged without conflict.
- **OBS-02/03:** OBS-02 has its own tracer provider and Phoenix admission, and neither is touched. Nothing here instruments the Worker, Temporal or agents. A future OBS-03 span on the API's global provider would be dropped until it is admitted here.
- **Story Play refactoring:** only the call sites in the API are touched. A renamed or moved operation keeps its span by keeping its `traceOperation` wrapper; the span names are not derived from function names.

## Proof

| Check                                                                                                                                                                                                                                                                                                                                                                       | Result                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| API tests. Built application with the real telemetry startup: all fifteen names at their call sites; parent and trace identity; no start before admission returns; returned refusal against thrown failure; overlapping requests; client leaving mid-operation; no span without a recording parent; one call and an unchanged error under tracer faults; admission refusals | PASS (117/117)                                                                   |
| `@offscreen/observability` tests                                                                                                                                                                                                                                                                                                                                            | PASS (13/13)                                                                     |
| Observability and development observability tests, including the operation name list matching the API's                                                                                                                                                                                                                                                                     | PASS (321/321)                                                                   |
| Build and typecheck                                                                                                                                                                                                                                                                                                                                                         | PASS                                                                             |
| ESLint on changed files                                                                                                                                                                                                                                                                                                                                                     | one error, `consistent-type-imports` in `auth.guard.ts`, present on the baseline |
| Pinned Collector and Tempo probe                                                                                                                                                                                                                                                                                                                                            | PASS, below                                                                      |
| Grafana, Loki, the running development API and stack                                                                                                                                                                                                                                                                                                                        | NOT RUN                                                                          |

**Probe (2026-12-09), before `main` was merged in.** Throwaway pinned containers with the repository's configuration (the Collector with plain receivers), removed afterwards. The producer was the built API with the options of `start-api.ts`, over a stub database, session and operations.

- A `PUT` decision was one trace of four spans: the request, then `auth.verify_session`, `story.admit_decision` and `story.request_attempt_start` under it, all `returned` although the stubbed Temporal start failed.
- A failing read was one trace with `story.read_view` as `threw` and `ERROR` under an `ERROR` request span.
- The start warning named the `story.request_attempt_start` span; the other records named their request span. No canary, user ID or story ID in either trace.
- One batch of 23 hand-built child spans: the two valid ones arrived, the 21 others did not.

[GAME-OBS-08A's proof](../2026-12-09--game-obs-08a-api-request-traces/ISSUE.md) was not repeated.

## Limits

- An operation that starts after the request span has ended has no span. The case that matters: the client leaves during admission, and the start request then runs untraced.
- A traced request now makes two to four spans instead of one, in the same export queue. Overhead, queue drops and Tempo growth were not measured.
- The post-disconnect gap above is accepted as nonblocking; command execution is unchanged by it.
- Unmeasured tracing cost is recorded with [GRAF-D01](../../../../open/grafana-observability/implementation/EPIC.md); the intermittent Helm tests as [INFRA-REV-02](../../application-deployment/2026-12-10--infra-d01-operational-ownership/implementation/EPIC.md#infrastructure-review-backlog).
- Child spans cover the call only: validation, serialization and the owner-tag guard stay in the request span.
