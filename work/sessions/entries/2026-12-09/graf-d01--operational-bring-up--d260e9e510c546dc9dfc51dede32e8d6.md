# GRAF-D01 | operational bring-up on the owner's development installation

2026-12-09 (Europe/Vilnius), Claude Code. Revision `ff2cb0755` plus the uncommitted-then-committed local change below. This is a smoke test, not G1–G4.

## What happened

- Docker Desktop was off; the owner started it. The five observability members existed and `ps` accepted ownership.
- `up` refused: `.env.observability.grafana is malformed`. The owner had set the Grafana admin password to a short word. The 43-character rule was our own launcher check, not Grafana's. **Owner direction:** simplify for local development, keep strong generation. `config.mjs` now admits any non-empty `[A-Za-z0-9_-]` Grafana admin password (still different from the metrics password); `setup` still generates a 43-character one. Test case changed from `short` to `has space`.
- `up` then printed `group started; Grafana ready`. All eight mounted files were byte-identical to the source, so no stale mounts and no recreation.
- `.env.play` was `MODELS_TRANSPORT=live`. On the owner's instruction to manage it without further questions: backup `.env.play.backup-20261209-live`, set `scripted`, and parked `.env.play.authorization.json` as `.env.play.authorization.json.live-parked` (scripted mode refuses it). Nothing deleted; no provider call. To return to live, reverse both.
- Started PostgreSQL, Redis, Temporal, object storage, applied migrations, ran `pnpm dev:scripted`. `turbo watch` once exited by itself ("Package change channel closed") after about two minutes; restarted detached.

## Receipt (queries through Grafana's datasource API, login `admin`)

| #   | Check                                     | Result                                                                                                                                                                                       |
| --- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fresh runtime metrics API, Web, Worker    | PASS (all three jobs, sample age under 60 s, new instance IDs after restart)                                                                                                                 |
| 2   | HTTP throughput and route latency series  | PASS (route, status, outcome labels present); panels drawn in a browser NOT RUN                                                                                                              |
| 3   | PostgreSQL pool and query-duration series | PASS (runtime and admin pool series for API; Worker query durations); panels NOT RUN                                                                                                         |
| 4   | API traces; Loki to Tempo                 | PASS for data: a `trace_id` from a Loki record fetched from Tempo by ID, and Loki returns the records by `trace_id`; the datasource derived field targets Tempo. The click in the UI NOT RUN |
| 5   | Worker Activity and business outcomes     | Activity records (`reconcile`) PASS in Loki; business outcomes NOT RUN (needs a signed-in story play)                                                                                        |
| 6   | Aborted request in Loki                   | NOT RUN: unauthenticated requests complete at once; partial and reset connections were all counted as completed. Needs a signed-in browser closing a live story stream                       |
| 7   | Admin pool                                | NOT RUN (no Admin application started; the API's own `admin` pool series exist)                                                                                                              |

## Resources (one moment, during play stack)

Containers: Grafana 299, Collector 154, Prometheus 113, Loki 114, Tempo 123 MiB (about 0.8 GiB for the group, under the 1.25 GiB target); objects 206, Temporal 182, Redis 18, PostgreSQL 52 MiB. WSL 6.2 GiB available of 14; Windows about 2.1 GiB free of 31.7.

## Open

- Owner: sign in at the browser, play a scripted story, close a live stream, then rerun checks 5 and 6 and look at the dashboards.
- G1–G4 not passed. Database failure metrics still required.
