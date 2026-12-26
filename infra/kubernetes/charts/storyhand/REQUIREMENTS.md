# infra/kubernetes/charts/storyhand requirements

- **ID prefix:** `WL`
- **Kind:** infrastructure unit
- **Owns:** how Web, API, Worker, the migration Job and the applications' scheduled commands run on Kubernetes, what each of them is given, and how traffic reaches them.
- **Does not own:** what every workload meets ([release definition](../../REQUIREMENTS.md): images by digest, probes, resources, Pod Security, default-deny, PodDisruptionBudgets, secrets by name), migration order and coexistence of versions ([compatibility and delivery](../../../../docs/system/compatibility-and-delivery.md)), the edge ([gateway](../../platform/gateway/REQUIREMENTS.md)), what the applications do ([apps](../../../../apps/)).

## Purpose

The chart runs the Storyhand applications in a released environment from their immutable images ([infra/images](../../../images/REQUIREMENTS.md)), with the explicit migration step that a release uses.
Nothing is released today, and the chart is checked by rendering only ([README](../../README.md)).
Consumers: the [release definition](../../REQUIREMENTS.md), which installs it twice, and through it the [API](../../../../apps/api/REQUIREMENTS.md), [Web](../../../../apps/web/REQUIREMENTS.md), the [Worker](../../../../apps/worker/REQUIREMENTS.md) and [Billing's repair](../../../../packages/commerce/billing/REQUIREMENTS.md).

## Promises

- **WL-P1** **A new version cuts nobody off.** A copy that serves people is taken away only when its replacement is ready. It gets no new requests before it is told to stop, and then has the time to finish what it began, also a passage that is being written. That new stories go to the new version is not built yet, nor that a turn which outlives that time is finished.
  For: [rollout](../../../../docs/system/compatibility-and-delivery.md#rollout), [durable execution](../../../../docs/system/compatibility-and-delivery.md#durable-execution), [the API](../../../../apps/api/REQUIREMENTS.md) (API-57), [Web](../../../../apps/web/REQUIREMENTS.md) (WEB-37), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-21).
- **WL-P2** **Each program holds only its own keys.** Only the step that changes the structure of the data may change it. The program that talks to browsers holds no password at all, and the payment service's keys go only where payments are handled. One key too many is left: the repair of payments still gets one that it never uses.
  For: [least secret per process](../../../../docs/system/security-boundaries.md#invariants), [secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials), [db](../../../../packages/foundation/db/REQUIREMENTS.md) (DB-P4).
- **WL-P3** **One address, and behind it only what is meant for people.** People find the pages and what these ask for at one address. Nothing else of the applications can be reached from outside, and a browser can pretend neither to come from elsewhere nor to belong to somebody else's request.
  For: [trust boundaries](../../../../docs/system/security-boundaries.md#trust-boundaries), [expensive work is limited per network origin](../../../../docs/system/performance-and-capacity.md#admission-and-bounds), [Web](../../../../apps/web/REQUIREMENTS.md) (WEB-6), [the API](../../../../apps/api/REQUIREMENTS.md) (API-30, API-51).
- **WL-P4** **Stories can be told in a release.** This is not built yet: signing in and the pages work, and everything around a story says that it is not available. What is missing is the program that writes, what the others need to know about it, and the ready-made Storytellers and prompts.
  For: [beginning a story](../../../../docs/product/experience/story-creation.md#beginning), [Storyteller](../../../../packages/domain/storyteller/REQUIREMENTS.md) (STL-P4), [Content Packages](../../../../packages/domain/content-packages/REQUIREMENTS.md) (CPK-P1), [the Worker](../../../../apps/worker/REQUIREMENTS.md).
- **WL-P5** **The structure of the data changes in one step of its own, once.** It comes before the new version, and from the same build. When it fails, nothing tries it again by itself, and a person can look at what happened. After a week that trace is still deleted, which is a defect.
  For: [schema changes](../../../../docs/system/compatibility-and-delivery.md#schema-changes), [unknown outcomes are inspected](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [db](../../../../packages/foundation/db/REQUIREMENTS.md) (DB-P4).
- **WL-P6** **A lost message about a payment is made good within minutes.** Where payments are on, a repair looks every few minutes, whatever happened before, and one run is over before the next begins. A run that failed can be seen; nobody is told of it yet.
  For: [customer payments](../../../../docs/system/financial-integrity.md#required-behavior), [only the payment service says it is paid](../../../../docs/product/policies/membership-and-payments.md#invariants), [Billing](../../../../packages/commerce/billing/REQUIREMENTS.md) (BIL-P4).
- **WL-P7** **The operator can run more copies, and sees how each one is.** A program that hangs is started again, and one that only waits for its database is not. Where the environment has a place for them, all programs send their records there.
  For: [health](../../../../docs/system/observability-and-operability.md#health), [telemetry](../../../../docs/system/observability-and-operability.md#telemetry), [more processes carry more load](../../../../docs/system/performance-and-capacity.md#design-load).
- **WL-P8** **What a person erased does not live on unnoticed.** The program that writes is told how long the copies of its work are kept, so that it can refuse to start where that is too long. For services inside the cluster this is not built yet.
  For: [the bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-67 to WRK-69).

## Interface

### Offers

| Name                                                       | Kind    | Statements                 |
| ---------------------------------------------------------- | ------- | -------------------------- |
| `component: applications`: Web, API, Worker, route, repair | release | WL-1 to WL-3, WL-6, WL-22  |
| `component: migration`: the migration Job of one API image | release | WL-7, WL-8, WL-30          |
| `game-api` on port 3001                                    | Service | WL-31                      |
| `billing-repair`                                           | CronJob | WL-22, WL-23, WL-33, WL-34 |

### Errors

Each of these stops the rendering, so nothing is applied.

| Error                                                                | Means                                         | What changed | Statements |
| -------------------------------------------------------------------- | --------------------------------------------- | ------------ | ---------- |
| `images.<name> is required`, `images.<name> must be a sha256 digest` | An image is not named by its content          | Nothing      | WL-7       |
| `services.temporal.external.historyRetention is required`            | The external service's period is not declared | Nothing      | WL-24      |
| `services.objectStorage.external.payloadExpiry is required`          | The external store's period is not declared   | Nothing      | WL-24      |

### Configuration

[`environment.values.yaml.gotmpl`](environment.values.yaml.gotmpl) maps an environment's values onto these; the defaults are in [`values.yaml`](values.yaml).

| Setting                                         | Required      | Checked by                 | Statements    |
| ----------------------------------------------- | ------------- | -------------------------- | ------------- |
| `hostname`, `gateway`, `images`                 | Yes           | Rendering                  | WL-6, WL-7    |
| `replicas`                                      | No            | Nothing                    | WL-1, WL-2    |
| `database`, `secrets`: the names of the Secrets | No            | Nothing                    | WL-9 to WL-11 |
| `billing.enabled`                               | No            | Nothing                    | WL-21, WL-22  |
| `starterContentDir`                             | No            | The API, at its start      | WL-20, WL-32  |
| `temporal`: address, queue and the two periods  | With a Worker | Rendering, then the Worker | WL-24, WL-26  |
| `telemetry.endpoint`                            | No            | Nothing                    | WL-12         |

## Required behavior

### Workloads and rollout

- **WL-1** Web and API each run as a Deployment whose replica count is a value. (for WL-P7)
- **WL-2** The Worker runs as a Deployment whose replica count is a value, so that story writing runs in the released environment. (for WL-P4, WL-P7)
- **WL-3** Rolling updates never take a ready replica away before its replacement is ready, so the old and new versions serve together during a rollout. (for WL-P1)
- **WL-16** Each Web and API Pod is taken out of routing before its process receives `SIGTERM`: a pre-stop delay longer than endpoint propagation runs inside the termination grace period.
  The grace period minus the delay still holds the application's own drain deadline. (for WL-P1)
- **WL-17** The Worker's termination grace period exceeds its drain deadline, its cancellation time and its cleanup together, and the chart sets the first two in the Worker's environment.
  Without it, the kubelet would kill the Worker in the middle of a passage. (for WL-P1)
- **WL-27** Once the new Worker is ready, new work goes to its build; work begun on an earlier build stays with a Worker of that build until it has ended. (not built)
  Without it, no turn would be written at all, because a pinned build gets no work until it is made the current one. (for WL-P1, WL-P4)
- **WL-4** Liveness and readiness are separate probes; liveness checks only the process.
  Without it, a short outage of the database would restart every copy. (for WL-P7)
- **WL-18** The Worker's startup, liveness and readiness probes call its `/startupz`, `/livez` and `/readyz`, on the Pod's address, where the kubelet reaches them.
  Without it, a Worker that works would be restarted again and again. (for WL-P7)

### Routing

- **WL-6** One HTTPRoute, attached to the Gateway named in values on the host named in values, sends paths under `/api` to the API and every other path to Web, without rewriting the path. (for WL-P3)
- **WL-31** The API's Service is `http://game-api:3001`, the one in-cluster origin that Web accepts as its `API_INTERNAL_URL` ([WEB-6](../../../../apps/web/REQUIREMENTS.md)), and Web receives that origin.
  Without it, Web does not start. (for WL-P3)
- **WL-14** The route sends no `/healthz` path to either application; only the kubelet reaches the probes. (for WL-P3)
- **WL-15** The route removes `traceparent`, `tracestate` and `baggage` from every request it forwards, so a browser cannot set the trace an application request joins. (for WL-P3)
- **WL-19** The API trusts exactly one proxy hop, the Gateway, so the client address it uses is the one the Gateway adds ([API-30](../../../../apps/api/REQUIREMENTS.md)).
  Without it, everybody would share one limit, or a caller could escape it by naming another address. (for WL-P3)
- **WL-13** Web and the API accept ingress only from the Gateway; the Worker accepts no ingress. (for WL-P3)

### What each program is given

Constrained by [least secret per process](../../../../docs/system/security-boundaries.md#invariants). A service has the same keys whether it runs in the cluster or outside ([KUB-4](../../REQUIREMENTS.md)).

- **WL-9** The API and the Worker receive the credential of each backing service they use from Secrets named in values. (for WL-P2)
- **WL-10** Only the migration Job receives the migration database credential; the API and the Worker receive the runtime credential only, and so does the billing repair. (for WL-P2)
- **WL-11** Web receives no Secret: no credential of the database, of signing in, of payments, of storage or of any other backing service. (for WL-P2)
- **WL-5** No application Pod mounts a Kubernetes service account token; the applications never call the Kubernetes API.
  Without it, whoever broke into one could also speak to the cluster in its name. (for WL-P2)
- **WL-12** Where the environment sets a telemetry endpoint, every application exports to it; where it sets none, the applications run with export off. (for WL-P7)

### Telling stories

- **WL-20** Where the environment names the directory of the starter content release in one value, `starterContentDir`, the API receives it, and no other application does. (for WL-P4)
- **WL-32** Where the environment names no such directory, which is the default, the API receives no story setting and starts without the story routes.
  Without it, one story setting without the others would keep the whole API from starting ([API-7](../../../../apps/api/REQUIREMENTS.md)). (for WL-P4)
- **WL-28** Where the environment has the services that a story needs, the API receives every setting of the story routes, and accepts them. (not built)
  These are the addresses of Temporal, Redis and object storage, the keys of the stored payloads and the writer routes. (for WL-P4)
- **WL-26** The Worker accepts the settings that the chart gives it together with its Secret, the path of its prebuilt Workflows among them. (not built)
  Without the path, the Worker of a release refuses to start ([WRK-48](../../../../apps/worker/REQUIREMENTS.md)). (for WL-P4)
- **WL-29** Before people can use a new version, the built-in Storytellers of its revision are published in the environment. (not built)
  Without it, nobody could begin a story, because there would be no Storyteller to choose. (for WL-P4)
- **WL-24** The chart tells the Worker how long execution histories are kept and when stored payloads expire, from the values that the platform applies ([TMP-3](../../platform/temporal/REQUIREMENTS.md#required-behavior), [OS-8](../../platform/object-storage/REQUIREMENTS.md#required-behavior)). (not built: in the cluster)
  Where a service is external, the environment's own value is required and used.
  Without it, the Worker would check periods that nobody applies. (for WL-P8)

### Billing

Off unless the environment turns it on with one value, `billing.enabled`. Constrained by [customer payments](../../../../docs/system/financial-integrity.md#required-behavior).

- **WL-21** Where billing is on, the API and the billing repair receive Stripe's settings from one Secret named in values, and no other workload receives them.
  Where billing is off, no workload receives them and there is no billing repair. (for WL-P2, WL-P6)
- **WL-25** The billing repair does not receive the secret that proves that a message comes from Stripe. (not built)
  It never uses it, and whoever broke into the repair could forge such messages. (for WL-P2)
- **WL-22** The billing repair runs periodically the `reconcile` command of the API image named for the release ([BIL-25](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior)).
  A run that fails is not retried; the next run takes the same items again. (for WL-P6)
- **WL-23** A scheduled run of the billing repair is over before the next is due: it starts on time or is skipped, it is stopped at its time limit, and none starts while another is going.
  A CronJob can rarely start two all the same; that nothing is then done twice is Billing's (BIL-14). (for WL-P6)
- **WL-34** An outage of the cluster's scheduler, however long, does not stop later runs.
  Without it, a repair that missed a hundred runs would never start again. (for WL-P6)
- **WL-33** The last three failed runs stay visible as failed Jobs. (for WL-P6)

### The migration step

Constrained by [schema changes](../../../../docs/system/compatibility-and-delivery.md#schema-changes).

- **WL-7** The migration Job is a separate release from the applications, runs the migration command of the API image named for the release, and the applications' release contains no migration resources.
  Without it, every start of a new copy could change the structure of the data. (for WL-P5)
- **WL-8** The migration Job is never retried automatically: a failed or interrupted run, one stopped at its time limit included, stays failed until it is inspected. (for WL-P5)
- **WL-30** A failed migration Job and its log stay until the operator removes them. (not built)
  Without it, whoever comes back after a holiday could no longer see what happened. (for WL-P5)

## Services

None: the unit is a Helm chart, and holds no server-side logic.

## Files

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                                         | Kept until                                                             | Erased by                   | Statements  |
| -------------------------------------------- | ---------------------------------------------------------------------- | --------------------------- | ----------- |
| The migration Job and its log                | The next image's Job replaces it, or 7 days have passed since it ended | Helm, or the cluster itself | WL-8, WL-30 |
| The last runs of the billing repair, as Jobs | One newer successful run, or three newer failed ones                   | The cluster itself          | WL-33       |

The applications' own data is in the services that they use.

## Invariants

None: every rule that always holds stands under Required behavior, beside the program it binds.

## Bounds

| Policy value          | Value                                                                                                            | Serves       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------ |
| Web and API, stopping | A 5 s delay inside a 30 s grace period, which leaves 25 s for their drain deadline of 20 s                       | WL-16        |
| Worker, stopping      | A 420 s grace period: `WORKER_SHUTDOWN_GRACE_MS` 360000, `WORKER_SHUTDOWN_CANCEL_MS` 30000, and 30 s for cleanup | WL-17        |
| Trusted proxies       | `API_TRUSTED_PROXY_HOPS` 1                                                                                       | WL-19        |
| Billing repair        | Every 5 minutes, started within 30 s, stopped after 4 minutes and gone 10 s later                                | WL-22, WL-23 |
| Migration Job         | Stopped after 5 minutes                                                                                          | WL-8         |

## Best effort

None: each workload here runs or is reported as failed; the loss of telemetry is described by [Observability](../../../../packages/foundation/observability/REQUIREMENTS.md).

## Concerns

| Concern                   | Answer                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the chart decides what can be reached (WL-13, WL-14); who may do something is the [API's](../../../../apps/api/REQUIREMENTS.md). |
| Untrusted input           | WL-14, WL-15, WL-19                                                                                                                    |
| Secrets and personal data | WL-5, WL-9 to WL-11, WL-21, WL-25                                                                                                      |
| Concurrent calls          | WL-3, WL-23, WL-27                                                                                                                     |
| Repetition and retry      | WL-8, WL-22                                                                                                                            |
| A dependency fails        | WL-4, WL-34                                                                                                                            |
| Atomicity                 | None: each workload is applied by itself; that a failed one stops what follows is the [release definition's](../../REQUIREMENTS.md).   |
| Retention and erasure     | WL-24, WL-30, WL-33                                                                                                                    |
| Telemetry                 | WL-12, WL-15                                                                                                                           |
| Paid or external calls    | WL-21 to WL-23: the repair asks Stripe, in test mode only (BIL-37); the Worker's model calls are held to once by its own packages.     |

## Not required

- Horizontal autoscaling: replica counts are values.
- An Ingress resource: routing uses the Gateway API.
- A development mode: development runs the applications on the host ([deployment](../../../../docs/architecture/deployment.md#development)).
- Encryption, certificates and what a browser is told about them: the [gateway](../../platform/gateway/REQUIREMENTS.md).

## Open questions

### Defects to fix

- **WL-26:** a Worker of the chart does not start. The chart calls every environment a release, a release asks for `WORKFLOW_BUNDLE_PATH`, the chart does not set it, and nothing builds such a bundle ([IMG-11](../../../images/REQUIREMENTS.md)). The code was read and the chart rendered.
- **WL-27:** nothing in the release makes the build of a new Worker the current one. The [development start](../../../../scripts/dev-actions.sh) and the end-to-end tests do it themselves. The Worker before is replaced after its time to stop (WL-17), while the execution of a turn, which stays with its build, may last up to a day. Temporal's own [controller for Worker versions](https://docs.temporal.io/production-deployment/worker-deployments/kubernetes-controller) does both. Decides: the tech lead, how.
- **WL-28, WL-29:** the API gets no story setting but the directory, and no step publishes the Storytellers; no image carries either content ([IMG-12](../../../images/REQUIREMENTS.md)).
- **WL-30:** the cluster deletes the migration Job, failed or not, 7 days after it ended.
- **WL-25:** Billing [refuses to run](../../../../packages/commerce/billing/REQUIREMENTS.md#defects-to-fix) with only a part of the three settings (BIL-36), so it is changed first.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** who is told when the billing repair keeps failing? A failed run is only visible to somebody who looks. Recommended: once the [release observability](../../platform/observability/REQUIREMENTS.md) exists, an alert on two failed runs in a row. Decides: the tech lead. Waits: WL-P6.
- **Needs clarification:** what does a released environment call itself to its Worker? The chart says `staging` everywhere, also where people would use it. Nothing behaves differently today, because both names count as a release. Recommended: a value of the environment, like the name that its telemetry carries. Decides: the tech lead. Waits: nothing.
