# GAME-OBS-06B | Aborted HTTP request diagnostics

**State: CANDIDATE, awaiting focused review.** Compact direct Change. Not joined.

## Authority

Owner commission 2026-12-09, compact direct Change. Inspected baseline `172e64e4e3fe8d715a8dbf829f469c2bfd56ebc9`; built on `main` `70fb86320c0f0d9737edd49fc8b3f9d4b12eaa64`, which includes the joined GAME-OBS-06A dashboard. Branch `change/game-obs-06b-aborted-requests`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-06b`. No paid call, dependency or join.

## Outcome

A response that never finished was logged as `request completed` with Node's default status 200. It is now one `request aborted` record at info, with a status only if the headers were sent. Finished responses are unchanged. The [admitted records](../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) own the signal and the [runbook](../../../../docs/runbooks/development-observability.md#http-and-gameplay-panels) how to read it. The Overview gains one aborted-request series; its completion queries are unchanged and do not match the new message.

Also retained for the D2 planner: the [HTTP instrumentation specimen](../../../designs/open/grafana-observability/specimens/d2-http/README.md) with its pins, fixture source and sanitized signals. The `multer` advisory is recorded, unverified, with its owner in [verification programmes](../../../../docs/technical/platform/verification-programmes.md).

**Exclusions:** request handling, cancellation, SSE, financial behavior, native HTTP instrumentation, trace export, dependencies, upgrades, the running development stack.

## Proof

| Check | Result |
| --- | --- |
| `apps/api/test/*.test.mjs` | PASS (88/88) |
| New HTTP cases with the classification disabled in the build | FAIL as expected (the three disconnect cases) |
| `infra/platform/observability/tests/d1-*.test.mjs` | PASS (88/88) |
| `infra/development/*observability*.test.mjs` | PASS (45/45) twice serially; one certificate-refusal test failed once in a first run at concurrency 2, cause not investigated, no file of that suite changed |
| API typecheck; lint of changed source and tests | PASS |
| `docs:links`, `docs:orphans` | the 9 known `Denis_stuff` warnings; PASS |
| Real `startTelemetry`, logger and middleware through the pinned Collector with the edited processors | PASS: completed and aborted records admitted with their fields; an error-severity aborted record dropped; a URL and an out-of-range status removed; an unknown method became `OTHER`. TLS removed and a debug exporter; container removed |
| The new query against Loki; the panel in Grafana | NOT RUN |

## For the reviewer

- The classification is `!res.writableFinished`, as commissioned. A response the server itself destroys, or one open at shutdown, is therefore also `aborted` at info.
- A live stream closed by the browser is now `aborted`. It leaves the completion count and latency panels, and will usually be most of the aborted series.
