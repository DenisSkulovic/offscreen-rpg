# RabbitMQ platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The values and release of RabbitMQ in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `chart/definitions/topology.json` | The virtual host `billing`: exchanges, queues, policies and rights. Development and the tests load it; the release is to |
| `tests/topology.integration.ts` | The topology on a real broker |
| `tests/management.fixture.ts` | How a test reaches the management interface, shared with the development tests |
| `tests/rabbitmq.test.ts` | A todo for each statement of the release's broker, which is not built |

## Known gaps

- The broker of a release is not built here yet: today's source is under [`infra/platform/rabbitmq/`](../../../platform/rabbitmq/README.md) until conformance replaces it ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
