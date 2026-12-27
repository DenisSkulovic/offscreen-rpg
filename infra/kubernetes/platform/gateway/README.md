# Gateway platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The values and release of the Gateway platform in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `traefik.values.yaml` | The Gateway API implementation: Traefik, its image and settings |
| `cert-manager.values.yaml` | cert-manager, which issues and renews the certificate |
| `chart/` | The Gateway, its redirect to HTTPS, its certificate, the local authority and who may reach it |
| `tests/gateway.integration.ts` | Its specification tests, rendered offline through the release definition |

## Known gaps

- What is not built is under [defects](REQUIREMENTS.md#defects-to-fix).
- The superseded source under [`infra/platform/gateway/`](../../../platform/gateway/README.md) is not retired yet ([INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).
