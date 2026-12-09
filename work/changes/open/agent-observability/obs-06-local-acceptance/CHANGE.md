# OBS-06 | Joint provider-free local UI acceptance

**Standing:** planned, **not commissioned** and not ready to run. It starts after OBS-03's source is reviewed and joined. A plan, not a result: every row below is NOT RUN. [Parent](../README.md), [tasks](TASKS.md), [design §8.6](../../../../designs/open/campaign/WRITER-QUALITY-EVALUATION.md#86-release-and-proof). No provider call, paid or protected content, new feature or broad experiment. Boundary B stays blocked.

## Outcome

One recorded answer to: does Boundary A work on real containers, and is it safe to use during ordinary local development? Either the [runbook](../../../../../docs/runbooks/development-observability.md#optional-phoenix-trace-ui-obs-01) drops "provisional", or it names exactly what failed.

## What is proved, and by which run

| Run                              | Proves                                                                                                                                                                                                                                                                                                                      | Source of the obligation                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| R1 Service alone                 | From Phoenix no host, internet, external DNS, gateway or default route, with a control container showing each probe can succeed; the relay refuses `CONNECT` and absolute-URI; anonymous API and OTLP denied; sign-in, system key and ingest work; limits hold; `logs` prints no secret                                     | [OBS-01 proof](../../../archive/2026-12/agent-observability/2026-12-09--obs-01-phoenix-service/PROOF.md)     |
| R2 Story through the real Worker | A scripted story with one published and one held attempt: spans read back from Phoenix match the stored steps, tool effects and settlement; times plausible; no sentinel text in spans, logs or the Phoenix store; general telemetry off; real export from the tracer; whether the Sessions view groups an attempt usefully | [OBS-03](../../../archive/2026-12/agent-observability/2026-12-09--obs-03-durable-trajectory/CHANGE.md#proof-left-to-obs-06-not-run), OBS-02 proof                  |
| R3 Failure and load              | Phoenix stopped, hung or refusing changes no story result; Worker restart and shutdown stay bounded; forced span loss is visible as missing coverage; largest admitted span and a full queue (128 spans, 16 per batch) stay within memory                                                                                   | [OBS-02 proof](../../../archive/2026-12/agent-observability/2026-12-09--obs-02-agent-tracing/PROOF.md), §8.6 |
| R4 Storage and retention         | Native retention policy read back and expiry shown with a shortened sweep; a full 192 MiB store refuses without harming the story; stop and restart discard traces and keys; memory and storage headroom recorded as numbers                                                                                                | OBS-01 proof                                                                                                 |
| R5 Browser                       | Sign-in with the forced password change, key creation and trace view in a real browser; no request leaves loopback                                                                                                                                                                                                          | OBS-01 proof, OBS-03                                                                                         |

Already shown and reused, not repeated: the OBS-01 lifecycle and network-holder refusals, offline admission tests, and OBS-03's connected synthetic tree. Ordinary runs have no connected tree by design; R2 does not ask for one. The synthetic content fixture needs no Phoenix run here.

## What this run owns

| Resource                                                 | Rule                                                                                                                                                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A clean disposable worktree outside the primary checkout | Its own `pnpm dev:setup` and `dev:play prepare … scripted`, so project names, ports and credentials are its own                                                                                      |
| Its PostgreSQL and Temporal                              | Fresh; synthetic account and story only                                                                                                                                                              |
| Its Phoenix pair                                         | `pnpm dev:service phoenix setup <unused port>` there: own store (tmpfs), own admin password, own system key kept in an ignored private file. Never a Phoenix URL or key from the ambient environment |
| Probe and fault containers                               | Uniquely named, removed after the run                                                                                                                                                                |

Cleanup removes exactly these, by recorded identity, also after a failure or timeout. The developer's running stack, story, database, keys and Grafana are not read, stopped or changed. One heavy job at a time (WSL).

## Needs the owner

- Commission to run.
- Synthetic allowance in the disposable database (`pnpm dev:play fund`), which is a financial record even though no money exists.
- R5: either the owner does the browser steps, or they approve an automated browser on the disposable instance.

## Stop

A paid or live transport would be needed; isolation from the running stack cannot be shown; Phoenix needs a network or resource change to pass (return the contradiction, do not widen limits); a sentinel appears (keep the evidence, stop the service); a fix needs Usage, Story Play execution or authorization semantics.

## Nonblocking

OBS-03 M01 (separate root spans grouped by attempt), the cause-unknown `stop` refusal in the runbook, and the existing authorization double release (Story Play durable execution owner) are observed if they occur, not fixed here.
