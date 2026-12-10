# GAME-OBS-04 | Collector convergence for API, Web and Worker

**State: DONE at source scope, joined to `main` 2026-12-08.** Source `96f799698` and the later wire-fixture fix and records (`d4151185a`) accepted. Native demonstration and G1-W PASS. No joint gate (G1–G4) has passed; those obligations stay with [GRAF-D01-04](../../../../open/grafana-observability/implementation/graf-d01-04-qualification/ISSUE.md).

## Authority

Owner commission 2026-12-08, with the [scope expansion](../../../../open/grafana-observability/implementation/EPIC.md). Branch `change/game-obs-04-collector-convergence`: the GRAF-D01 qualification lineage `04cee73d2` (including the O3 diagnostics) merged with `main` `e534f856e`. The owner authorized the join and provisional local development use on 2026-12-08.

## Outcome

The story Worker gets the same optional telemetry projection as API and Web. The Collector admits `game-api`, `game-web` and `game-worker` with the [records and fields in the platform contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07). Dashboards discover application jobs from the runtime metrics. The qualification harness can require Worker signals (`observe --worker running`).

## Scope

`scripts/dev-actions.sh` (`play worker`), `infra/development/{launcher.test.mjs,README.md}`, `infra/platform/observability/{dev/collector.yaml,dashboards/shared/{overview,runtime}.json,tests/d1-*}`, the platform contract, verification programmes, runbook and GRAF-D01 records.

**Exclusions:** traces, further instrumentation, Loki labels, timeouts, custody guarantees, deployment, paid calls.

## Join notes

This landed before `change/dev-watch-loop` (DEV-WATCH-01, not yet accepted), which moves the Worker launch into `run_worker()`. Its owner keeps `observability_projection` before secrets are loaded and `observability_export` just before the application starts, in `run_worker()`, the `api-start|api-watch` case and `web`.

## Proof

Source check results are in the candidate commit messages. Native results of 2026-12-08 and the remaining obligations are in [GRAF-D01-04 proof](../../../../open/grafana-observability/implementation/graf-d01-04-qualification/VERIFICATION.md).
