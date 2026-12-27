# PostgreSQL platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The values and release of the PostgreSQL platform in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `operator.values.yaml` | The CloudNativePG operator |
| `barman-cloud.values.yaml` | The operator's plugin that writes the backups |
| `chart/` | The cluster, its logins and databases, its backups, who may connect, and the release test |
| `tests/postgres.integration.ts` | Its specification tests, rendered offline through the release definition |

## Known gaps

- No backup and no restore was ever made with it; what is not built is under [defects](REQUIREMENTS.md#defects-to-fix).
- The superseded source under [`infra/platform/postgres/`](../../../platform/postgres/README.md) is not retired yet ([INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).
