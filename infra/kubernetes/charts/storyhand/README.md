# Application chart

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Helm chart for Web, API, Worker, the migration Job, the billing repair and the clearing of expired sign-ins in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the workloads guarantee (`WL`) |
| `tests/chart.integration.ts` | Its specification tests, rendered offline through the release definition |

The chart is installed twice: as `storyhand-migration` with `component: migration` (the migration Job of one API image) and as `storyhand` with `component: applications`, after the migration succeeds. `environment.values.yaml.gotmpl` maps an environment's values onto the chart's.

## The billing repair

`kubectl get jobs -l app.kubernetes.io/name=billing-repair` lists the last runs, and the log of a run's Pod holds its reports, each line what it had listed, taken and seen fail until then ([BIL-117](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior)). `kubectl create job --from=cronjob/billing-repair <name>` starts one at once.

## Expired sign-ins

`kubectl get jobs -l app.kubernetes.io/name=expired-sign-ins` lists the last runs, and the log of a run's Pod says how many rows it deleted. `kubectl create job --from=cronjob/expired-sign-ins <name>` starts one at once.

## Expiry periods of the Worker

A Worker of the release does not start until it is told how long histories and stored payloads live (WL-24). For external services an environment says it in `services.temporal.external.historyRetention` and `services.objectStorage.external.payloadExpiry`, with the values that the services apply, such as `72h` and `5d`. With a Worker, an environment that names neither does not render.

## Known gaps

- For Temporal or object storage in the cluster the chart tells the Worker neither period, because no platform applies one yet (TMP-3, OS-8), so such a Worker does not start.
- The API runs without its story routes: the chart cannot give it the other story settings yet (Temporal, payload keys, writer routes, Redis, object storage), and the image does not carry `content/starter`.
- The API does not receive the address of Redis, also where there is one, so each of its copies counts the limits by itself (WL-35).
- No image carries `content/storyteller` or the command that publishes it, so an environment has no built-in Storyteller (STL-P4).
- Nobody is told when the clearing of expired sign-ins keeps failing either.
- Nobody is told when the billing repair keeps failing: a failed run is only visible as a failed Job.

- No Worker image is published yet (IMG-7), so environments run without a Worker (`replicas.worker: 0`).
