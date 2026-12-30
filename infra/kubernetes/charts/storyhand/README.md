# Application chart

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Helm chart for Web, API, Worker, the migration Job, the billing repair, the clearing of expired sign-ins and the model stand-in in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the workloads guarantee (`WL`) |
| `tests/chart.integration.ts` | Its specification tests, rendered offline through the release definition |

The chart is installed as `storyhand-migration` with `component: migration` (the migration Job of one API image) and as `storyhand` with `component: applications`, after the migration succeeds. Where the environment names the model stand-in, also as `model-stand-in` with `component: model-stand-in`: development's scripted writer ([`model-stand-in.ts`](../../../development/model-stand-in.ts)), run from the Worker image (WL-46). `environment.values.yaml.gotmpl` maps an environment's values onto the chart's.

## The billing repair

`kubectl get jobs -l app.kubernetes.io/name=billing-repair` lists the last runs, and the log of a run's Pod holds its reports, each line what it had listed, taken and seen fail until then ([BIL-117](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior)). `kubectl create job --from=cronjob/billing-repair <name>` starts one at once.

## Expired sign-ins

`kubectl get jobs -l app.kubernetes.io/name=expired-sign-ins` lists the last runs, and the log of a run's Pod says how many rows it deleted. `kubectl create job --from=cronjob/expired-sign-ins <name>` starts one at once.

## Built-in Storytellers

Each change of the applications first runs the Job `storyteller-publication`, a Helm hook before the install or upgrade (WL-29, WL-45). `kubectl logs job/storyteller-publication` has one line for each Storyteller: `published`, `replayed` (there already) or why not ([publication](../../../../tools/storyteller-publish/README.md)). After a failure nothing of the new version is applied; repeating the `apply` runs the Job again, which replaces the failed one and its log. No removal of the release deletes the Job.

## Story routes and the Worker

Naming `starterContentDir` gives the API the settings of the story routes; the environment then needs Temporal, object storage and Redis, or it does not render (WL-40). The API image holds the directory at `/app/content/starter`. The API and the Worker share one bucket, each with its own login (`object-storage-api`, `object-storage-worker`), and, from `storyhand-worker`, the payload keys and writer routes.

A Worker of the release does not start until it is told how long histories and stored payloads live (WL-24). For Temporal in the cluster the chart tells it the retention of the applications' namespace, the first in `services.temporal.namespaces`. For an attached Temporal the environment says it in `services.temporal.external.historyRetention`, and for the store in `services.objectStorage.external.payloadExpiry`, with the values that the services apply, such as `72h` and `5d`. With a Worker, an environment that does not name what is asked of it does not render.

## Known gaps

- Nothing makes the build of a new Worker the current one (WL-27), so it is given no work until somebody does; the [journey](../../README.md#the-journey) does it for its run.
- Nobody is told when the billing repair or the clearing of expired sign-ins keeps failing: a failed run is only visible as a failed Job.
