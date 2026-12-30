# Redis platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The chart of Redis in the [release definition](../../README.md): one Redis 8.2, as in [development](../../../development/README.md#optional-redis-service), that keeps everything in memory.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `chart/templates/redis.yaml` | The server with its users and what each may do, its Service, and who may connect |
| `chart/templates/test.yaml` | The release test |
| `tests/redis.integration.ts` | Its specification tests: the chart rendered offline, and the rendered server run in a throwaway container |

## Operate

Who may do what is decided at the start, from the Secret `redis-users`. After a password was changed there and in the Secret `redis-api` or `redis-worker`, restart Redis and that program.
