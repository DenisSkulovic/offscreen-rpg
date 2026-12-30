# Release observability platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The values and release of Release observability in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `collector.values.yaml` | The Collector in the cluster: its image, limits, queue and pipelines |
| `tests/observability.integration.ts` | Its specification tests, rendered offline through the release definition |

What may be sent stands in one file, the group's [`collector.yaml`](../../../platform/observability/dev/collector.yaml), which the Helmfile reads.

## Known gaps

- What is not built is under [defects](REQUIREMENTS.md#defects-to-fix).
- The superseded source under [`infra/platform/observability/`](../../../platform/observability/README.md), apart from the development group's, is not retired yet ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
