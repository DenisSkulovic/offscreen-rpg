# Temporal platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The values and release of Temporal in the [release definition](../../README.md): the upstream chart 1.8.0 with Temporal 1.32.2, on the [PostgreSQL platform](../postgres/README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `temporal.values.yaml` | What is the same in every environment; the rest is in the release `temporal` of [`helmfile.yaml.gotmpl`](../../helmfile.yaml.gotmpl) |
| `worker-controller.values.yaml` | The same for Temporal's Worker Controller 1.16.0 (chart 0.35.0), installed with its CRDs where there is a Worker, also beside an attached Temporal |
| `tests/temporal.integration.ts` | Its specification tests, rendered offline through the release definition |

## Operate

Every task queue has one partition, with fairness on (TMP-9). The price is a ceiling on the tasks per second of one queue, which [#649](https://github.com/DenisSkulovic/offscreen-rpg/issues/649) measures before it is raised. On a server that already has a backlog, lower the write partitions first, and the read partitions once the queue is empty. A Temporal attached from outside needs the same three settings for the task queue of the Worker; this definition sets nothing there.

Tools are in a Pod of their own: `kubectl exec -n temporal deploy/temporal-admintools -- temporal workflow list --namespace storyhand`. The web interface is off; where the values turn it on, `kubectl port-forward -n temporal svc/temporal-web 8080` opens it on this machine.
