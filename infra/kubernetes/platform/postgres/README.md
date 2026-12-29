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

## Statement costs

As the superuser in a server's Pod, not run on a cluster yet: `kubectl exec -n <namespace> postgres-1 -c postgres -- psql -d storyhand -c 'SELECT total_exec_time, calls, query FROM statements.pg_stat_statements ORDER BY total_exec_time DESC LIMIT 20'`.

## Known gaps

- The record of statement costs (PG-23) is only rendered, never run on a cluster. The operator also creates the extension, open to everyone, in every other database of the server: a login that connects to one of those reads the counts of all statements, but the text of its own only.
- No backup and no restore was ever made with it; what is not built is under [defects](REQUIREMENTS.md#defects-to-fix).
- The superseded source under [`infra/platform/postgres/`](../../../platform/postgres/README.md) is not retired yet ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
