# Temporal platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The values and release of Temporal in the [release definition](../../README.md): the upstream chart 1.8.0 with Temporal 1.32.2, on the [PostgreSQL platform](../postgres/README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `temporal.values.yaml` | What is the same in every environment; the rest is in the release `temporal` of [`helmfile.yaml.gotmpl`](../../helmfile.yaml.gotmpl) |
| `tests/temporal.integration.ts` | Its specification tests, rendered offline through the release definition |

## Operate

Tools are in a Pod of their own: `kubectl exec -n temporal deploy/temporal-admintools -- temporal workflow list --namespace storyhand`. The web interface is off; where the values turn it on, `kubectl port-forward -n temporal svc/temporal-web 8080` opens it on this machine.
