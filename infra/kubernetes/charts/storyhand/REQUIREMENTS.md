# Application workloads requirements

Component requirements of `infra/kubernetes/charts/storyhand/`, ID prefix `WL`. **Owns:** how Web, API, Worker, the migration Job and the applications' scheduled commands run on Kubernetes and how traffic reaches them. **Does not own:** what every workload meets ([release definition](../../REQUIREMENTS.md): images by digest, probes, resources, Pod Security, default-deny, PodDisruptionBudgets, secrets by name); migration order and coexistence of versions ([compatibility and delivery](../../../../docs/system/compatibility-and-delivery.md)); the edge ([gateway](../../platform/gateway/REQUIREMENTS.md)); what the applications do ([apps](../../../../apps/)). The source map is in the [README](README.md).

## Purpose

Run the Storyhand applications in the release environment from their immutable images ([infra/images](../../../images/REQUIREMENTS.md)), with the explicit migration step a release uses ([environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity)).

## Required behavior

**Workloads.**

- **WL-1** Web and API each run as a Deployment whose replica count is a value.
- **WL-2** The Worker runs as a Deployment whose replica count is a value, so story writing runs in the release environment.
- **WL-3** Rolling updates never take a ready replica away before its replacement is ready, so the old and new versions serve together during a rollout ([rollout](../../../../docs/system/compatibility-and-delivery.md#rollout)).
- **WL-4** Liveness and readiness are separate probes; liveness checks only the process ([health](../../../../docs/system/observability-and-operability.md#health)).
- **WL-5** No application Pod mounts a Kubernetes service account token; the applications never call the Kubernetes API.
- **WL-16** Each application Pod is taken out of routing before its process receives `SIGTERM`: a pre-stop delay longer than endpoint propagation runs inside the termination grace period, and the grace period minus the delay still holds the application's own drain deadline ([Web shutdown](../../../../apps/web/REQUIREMENTS.md)). Policy: a 5 s delay inside a 30 s grace period.
- **WL-17** The Worker's termination grace period exceeds its drain deadline, its cancellation time and its cleanup together, and the chart sets the first two in the Worker's environment, so the kubelet never kills the Worker before it exits ([Worker WRK-21, WRK-58](../../../../apps/worker/REQUIREMENTS.md)). Policy: a 420 s grace period with `WORKER_SHUTDOWN_GRACE_MS` 360000 and `WORKER_SHUTDOWN_CANCEL_MS` 30000, leaving 30 s for cleanup.
- **WL-18** The Worker's startup, liveness and readiness probes call its `/startupz`, `/livez` and `/readyz`, and the chart sets `HEALTH_HOST` so that its health listens on the Pod's address, where the kubelet reaches it ([Worker WRK-27 to WRK-29](../../../../apps/worker/REQUIREMENTS.md)).
- **WL-24** The chart tells the Worker how long execution histories are kept and when stored payloads expire, from the same values that [TMP-3](../../platform/temporal/REQUIREMENTS.md#required-behavior) and [OS-8](../../platform/object-storage/REQUIREMENTS.md#required-behavior) apply, or from the environment's own where the service is external (KUB-4), which it then requires. (not built: in the cluster)
  Without it, the Worker would check periods that nobody applies ([WRK-67 to WRK-69](../../../../apps/worker/REQUIREMENTS.md#roles)).

**Routing.**

- **WL-6** One HTTPRoute, attached to the Gateway named in values on the host named in values, sends paths under `/api` to the API and every other path to Web, without rewriting the path. The API's Service is `game-api` on port 3001, the one in-cluster origin Web accepts as its `API_INTERNAL_URL` ([Web](../../../../apps/web/README.md)), and Web receives that origin.
- **WL-14** The route sends no `/healthz` path to either application; only the kubelet reaches the probes.
- **WL-15** The route removes `traceparent`, `tracestate` and `baggage` from every request it forwards, so a browser cannot set the trace an application request joins ([Web WEB-41](../../../../apps/web/REQUIREMENTS.md), [API request telemetry](../../../../apps/api/REQUIREMENTS.md#required-behavior)).
- **WL-19** The API trusts exactly one proxy hop, the Gateway, so the client address it uses is the one the Gateway adds (`API_TRUSTED_PROXY_HOPS` 1, [API-30](../../../../apps/api/REQUIREMENTS.md)).
- **WL-20** Where the environment names the directory of the starter content release in one value, `starterContentDir`, the API receives it ([API configuration](../../../../apps/api/REQUIREMENTS.md)). Where it names none, which is the default, the API receives no story setting and starts without the story routes: a part of the story settings refuses its startup, so the directory is named only together with the others, which the chart does not give yet ([API-7](../../../../apps/api/REQUIREMENTS.md#required-behavior)).

**Billing.** Off unless the environment turns it on with one value, `billing.enabled`. Constrained by [customer payments](../../../../docs/system/financial-integrity.md#required-behavior).

- **WL-21** Where billing is on, the API and the billing repair receive Stripe's secret key, webhook secret and membership Price from one Secret named in values. No other workload receives them. Where billing is off, no workload receives them and there is no billing repair.
- **WL-22** The billing repair is a CronJob that runs the `reconcile` command of the API image named for the release ([BIL-25](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior)), with the runtime database credential. A run that fails is not retried; the next run takes the same items again. The last three failed runs stay visible as failed Jobs.
- **WL-23** A scheduled run of the billing repair is over before the next is due: it starts on time or is skipped, it is stopped at its time limit, and none starts while another is going. An outage of the cluster's scheduler, however long, does not stop later runs. Should two runs overlap after all, as a CronJob allows in rare cases, nothing is done twice ([BIL-14](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior)). Policy: every 5 minutes, started within 30 s, stopped after 4 minutes and gone 10 s later.

**Migration step.** Constrained by [schema changes](../../../../docs/system/compatibility-and-delivery.md#schema-changes).

- **WL-7** The migration Job is a separate release from the applications, runs the migration command of the API image named for the release, and the applications' release contains no migration resources.
- **WL-8** The migration Job is never retried automatically: a failed or interrupted run stays failed until it is inspected.

**Bindings.** Constrained by [least secret per process](../../../../docs/system/security-boundaries.md#invariants).

- **WL-9** The API and the Worker receive each backing service they use through Secrets named in values, with the same keys whether the service is in the cluster or external (KUB-4).
- **WL-10** Only the migration Job receives the migration database credential; the API and the Worker receive the runtime credential only, and so does the billing repair.
- **WL-11** Web receives no backing-service credential.
- **WL-12** Where the environment sets a telemetry endpoint, every application exports to it; where it sets none, the applications run with export off ([optional activation](../../../../docs/system/observability-and-operability.md#telemetry)).

**Network.**

- **WL-13** Web and the API accept ingress only from the Gateway; the Worker accepts no ingress.

## Not required

- Horizontal autoscaling: replica counts are values.
- An Ingress resource: routing uses the Gateway API.
- A development mode: development runs the applications on the host ([deployment](../../../../docs/architecture/deployment.md#development)).
