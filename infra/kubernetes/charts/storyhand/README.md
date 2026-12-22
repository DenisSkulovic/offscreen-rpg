# Application chart

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Helm chart for Web, API, Worker and the migration Job in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the workloads guarantee (`WL`) |
| `tests/chart.integration.mjs` | Its specification tests, rendered offline through the release definition |

The chart is installed twice: as `storyhand-migration` with `component: migration` (the migration Job of one API image) and as `storyhand` with `component: applications`, after the migration succeeds. `environment.values.yaml.gotmpl` maps an environment's values onto the chart's.

## Known gaps

- No Worker image is published yet (IMG-7), so environments run without a Worker (`replicas.worker: 0`).
