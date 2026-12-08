# GAME-OBS-04 | Collector convergence for API, Web and Worker

**State: ACCEPTED at source construction scope (`96f799698`); native demonstration and G1-W PASS ([receipt](../graf-d01-04-qualification/PROOF.md)); the later wire-fixture fix and O2 documentation await review. Not on `main`; no joint gate passed; operational activation HELD.**

## Authority

Owner commission 2026-12-08, with the [scope expansion](../README.md). Branch `change/game-obs-04-collector-convergence`: the GRAF-D01 qualification lineage `04cee73d2` (including the O3 diagnostics) merged with `main` `e534f856e`. No `main` join before independent review.

## Outcome

The story Worker gets the same optional telemetry projection as API and Web. The Collector admits `game-api`, `game-web` and `game-worker` with the [records and fields in the platform contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07). Dashboards discover application jobs from the runtime metrics. The qualification harness can require Worker signals (`observe --worker running`).

## Scope

`scripts/dev-actions.sh` (`play worker`), `infra/development/{launcher.test.mjs,README.md}`, `infra/platform/observability/{dev/collector.yaml,dashboards/shared/{overview,runtime}.json,tests/d1-*}`, the platform contract, verification programmes, runbook and GRAF-D01 records.

**Exclusions:** traces, further instrumentation, Loki labels, timeouts, custody guarantees, deployment, paid calls.

## Join notes

`change/dev-watch-loop` moves the Worker launch into `run_worker()`. Whichever branch lands second keeps `observability_projection` before `load_role worker` and `observability_export` just before `exec node dist/main.js`.

## Proof

Source check results are in the candidate commit messages. Native results of 2026-12-08 and the remaining obligations are in [GRAF-D01-04 proof](../graf-d01-04-qualification/PROOF.md).
