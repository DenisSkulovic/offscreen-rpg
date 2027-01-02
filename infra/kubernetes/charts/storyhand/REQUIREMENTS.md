# infra/kubernetes/charts/storyhand requirements

- **ID prefix:** `WL`
- **Kind:** infrastructure unit
- **Owns:** how Web, API, Worker, the migration Job, the publication of the built-in Storytellers and the applications' scheduled commands run on Kubernetes, what each of them is given, and how traffic reaches them.
- **Does not own:** what every workload meets ([release definition](../../REQUIREMENTS.md): images by digest, probes, resources, Pod Security, default-deny, PodDisruptionBudgets, secrets by name), migration order and coexistence of versions ([compatibility and delivery](../../../../docs/system/compatibility-and-delivery.md)), the edge ([gateway](../../platform/gateway/REQUIREMENTS.md)), what the applications do ([apps](../../../../apps/)).

## Purpose

The chart runs the Storyhand applications in a released environment from their immutable images ([infra/images](../../../images/REQUIREMENTS.md)), with the explicit migration step that a release uses.
Nothing is released today, and the chart is checked by rendering; what a run on a cluster showed, and what it left out, is in the [README](../../README.md).
Consumers: the [release definition](../../REQUIREMENTS.md), which installs it twice, and through it the [API](../../../../apps/api/REQUIREMENTS.md), [Web](../../../../apps/web/REQUIREMENTS.md), the [Worker](../../../../apps/worker/REQUIREMENTS.md), [Billing's repair](../../../../packages/commerce/billing/REQUIREMENTS.md) and [the clearing of expired sign-ins](../../../../packages/platform/authn/REQUIREMENTS.md).

## Promises

- **WL-P1** **A new version cuts nobody off.** A copy that serves people is taken away only when its replacement is ready. It gets no new requests before it is told to stop, and then has the time to finish what it began, also a passage that is being written. New work goes to the new version, and a turn that takes longer is still finished by the old one.
  For: [rollout](../../../../docs/system/compatibility-and-delivery.md#rollout), [durable execution](../../../../docs/system/compatibility-and-delivery.md#durable-execution), [the API](../../../../apps/api/REQUIREMENTS.md) (API-57), [Web](../../../../apps/web/REQUIREMENTS.md) (WEB-37), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-21).
- **WL-P2** **Each program holds only its own keys.** Only the step that changes the structure of the data may change it. The program that talks to browsers holds no password at all, and the payment service's keys go only where payments are handled, each program there getting only those it uses.
  For: [least secret per process](../../../../docs/system/security-boundaries.md#invariants), [secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials), [db](../../../../packages/foundation/db/REQUIREMENTS.md) (DB-P4).
- **WL-P3** **One address, and behind it only what is meant for people.** People find the pages and what these ask for at one address. Nothing else of the applications can be reached from outside, and what a browser says about itself on the way is not believed.
  For: [trust boundaries](../../../../docs/system/security-boundaries.md#trust-boundaries), [expensive work is limited per network origin](../../../../docs/system/performance-and-capacity.md#admission-and-bounds), [Web](../../../../apps/web/REQUIREMENTS.md) (WEB-6), [the API](../../../../apps/api/REQUIREMENTS.md) (API-30, API-51).
- **WL-P4** **Stories can be told in a release.** The program that writes runs and each new version of it is given work, the ready-made Storytellers are published and the pages that ask about stories are answered. On the local cluster a stand-in writes, at no cost.
  For: [beginning a story](../../../../docs/product/experience/story-creation.md#beginning), [Storyteller](../../../../packages/domain/storyteller/REQUIREMENTS.md) (STL-P4), [Story Starters](../../../../packages/domain/story-starters/REQUIREMENTS.md) (CPK-P1), [the Worker](../../../../apps/worker/REQUIREMENTS.md).
- **WL-P5** **The structure of the data changes in one step of its own, once.** It comes before the new version, and from the same build. When it fails, nothing tries it again by itself, and a person can look at what happened. That trace can still be deleted before anybody looked, which is a defect.
  For: [schema changes](../../../../docs/system/compatibility-and-delivery.md#schema-changes), [unknown outcomes are inspected](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [db](../../../../packages/foundation/db/REQUIREMENTS.md) (DB-P4).
- **WL-P6** **A lost message about a payment is made good within minutes.** Where payments are on, a repair looks every few minutes, whatever happened before, and one run is over before the next begins. A run that failed can be seen; nobody is told of it yet.
  For: [customer payments](../../../../docs/system/financial-integrity.md#required-behavior), [only the payment service says it is paid](../../../../docs/product/policies/membership-and-payments.md#invariants), [Billing](../../../../packages/commerce/billing/REQUIREMENTS.md) (BIL-P4).
- **WL-P7** **The operator can run more copies, and sees how each one is.** A program that hangs is started again, and one that only waits for its database is not. Where the environment has a place for them, Web, the API and the Worker send their records there. That a limit still counts once when there are more copies is not built yet.
  For: [health](../../../../docs/system/observability-and-operability.md#health), [telemetry](../../../../docs/system/observability-and-operability.md#telemetry), [more processes carry more load](../../../../docs/system/performance-and-capacity.md#design-load).
- **WL-P8** **What a person erased does not live on unnoticed.** While a passage is written, copies of the text lie in other services for a while. The program that writes is told for how long, so that it can refuse to start where that is too long.
  For: [the bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-67 to WRK-69).
- **WL-P9** **Sign-ins that have expired do not stay.** Every hour they are cleared away, apart from anybody's sign-in, and one run is over before the next begins. A run that failed can be seen; nobody is told of it yet.
  For: [privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md), [authn](../../../../packages/platform/authn/REQUIREMENTS.md) (AN-P9).
- **WL-P10** **A deleted account does not stay.** Where a Worker runs, the accounts deleted more than 30 days ago are erased every hour, and one run is over before the next begins. A run that failed can be seen; nobody is told of it yet.
  For: [erasure](../../../../docs/system/privacy-and-data-lifecycle.md#erasure), [Account Erasure](../../../../packages/domain/account-erasure/REQUIREMENTS.md) (AE-P1, AE-P5).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `component: applications`: Web, API, Worker, route, repair, clearing, chores | release | WL-1 to WL-3, WL-6, WL-22, WL-27, WL-29, WL-36, WL-38, WL-45, WL-48 to WL-51, WL-55, WL-60, WL-61, WL-63, WL-64 |
| `component: migration`: the migration Job of one API image | release | WL-7, WL-8 |
| `component: model-stand-in`: the model stand-in | release | WL-46, WL-47 |
| `model-stand-in` on port 8080 | Service | WL-46, WL-47 |
| `game-api` on port 3001 | Service | WL-13, WL-31, WL-37 |
| `billing-repair` | CronJob | WL-22, WL-23, WL-59 |
| `expired-sign-ins` | CronJob | WL-38, WL-39, WL-59 |
| `reconcile-costs` | CronJob | WL-50, WL-52 to WL-54, WL-59 |
| `clear-pictures` | CronJob | WL-51 to WL-54, WL-59 |
| `erase-accounts` | CronJob | WL-52 to WL-54, WL-59, WL-65, WL-66 |

### Errors

Each of these stops the rendering, so nothing is applied.

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| `images.<name> is required`, `images.<name> must be a sha256 digest` | An image is not named by its content | Nothing | WL-7 |
| `services.temporal.external.historyRetention is required` | The external service's period is not declared | Nothing | WL-24 |
| `services.objectStorage.external.payloadExpiry is required` | The external store's period is not declared | Nothing | WL-24 |
| `starterContentDir needs <service>: …` | Story routes without a service that they need | Nothing | WL-40 |
| `workers: …` | The list of Workers cannot run the release's roles | Nothing | WL-58, WL-62 |

### Configuration

[`environment.values.yaml.gotmpl`](environment.values.yaml.gotmpl) maps an environment's values onto these; the defaults are in [`values.yaml`](values.yaml).

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| `hostname`, `gateway`, `images` | Yes | Rendering | WL-6, WL-7 |
| `replicas`; a Worker count above 0 also installs the controller of Worker versions ([KUB-38](../../REQUIREMENTS.md)) | No | Nothing | WL-1 |
| `workers`: the Workers, each with its name, roles, resources and, where it differs, its count | No | Rendering | WL-55, WL-58, WL-62 |
| `database`, `secrets`: the names of the Secrets | No | Nothing | WL-9 to WL-11 |
| `billing.enabled` | No | Rendering (the list of Workers) | WL-21, WL-22, WL-55, WL-60, WL-62, WL-64 |
| `starterContentDir`: the story routes | No | Rendering, then the API | WL-20, WL-40 |
| `temporal`: address, queue and the two periods | With a Worker | Rendering, then the Worker | WL-24, WL-26 |
| `telemetry.endpoint` | No | Nothing | WL-12 |
| `modelStandIn` | No | Rendering (KUB-34) | WL-46 |

## Required behavior

### Workloads and rollout

- **WL-1** Web and the API each run as a Deployment, and the Worker with `story-play` as one Deployment for each build that still has work; the replica count of each is a value. (for WL-P7)
- **WL-3** Rolling updates never take a ready replica away before its replacement is ready, so the old and new versions serve together during a rollout. (for WL-P1)
- **WL-16** Each Web and API Pod is taken out of routing before its process receives `SIGTERM`: before the signal, a delay runs that is longer than the cluster needs to stop sending it requests.
  The grace period minus the delay still holds the time that the application gives its open requests. (for WL-P1)
- **WL-17** The Worker's termination grace period exceeds its drain deadline, its cancellation time, cleanup and sending of telemetry together, and the chart sets the first three in the Worker's environment.
  Without it, the kubelet would cut off a step in the middle, such as a model call that is being paid for. (for WL-P1)
- **WL-27** Once the new Worker is ready, and not before, new work goes to its build.
  Without it, no turn would be written at all, because a build gets no work until it is made the current one. (for WL-P1, WL-P4)
- **WL-36** A Worker of an earlier build stays until the work begun on that build has ended.
  A changed setting of the Worker's Pods counts as a new build, so a passage ends with the settings it began with.
  Without it, a turn that outlives the time to stop would wait for a build that no longer runs. (for WL-P1)
- **WL-48** The Pods of an earlier build are gone within 30 minutes after another build became the current one.
  Without it, every update would leave a Worker behind that holds memory and database connections. (for WL-P7)
- **WL-49** When an update is put back, new work goes to the build before again, and what was begun on the failed build is still finished by it. (demonstration)
  Without it, a failed update would break the passages begun during it. (for WL-P1)
- **WL-4** Liveness and readiness are separate probes, and liveness checks only the process; the Worker's startup, liveness and readiness probes call its `/startupz`, `/livez` and `/readyz` on the Pod's address, where the kubelet reaches them.
  Without it, a short outage of the database would restart every copy, and a Worker that works would be restarted again and again. (for WL-P7)

- **WL-55** The value `workers` lists the Workers, each with its name, roles, resources and, optionally, its own `replicas`.
  `roles` lists names, or is `all`: `story-play`, and `billing` where billing is on.
  By default one Worker has `all`; `replicas.worker` 0 means no Worker.
  Each Worker receives its role names as `WORKER_ROLES`. (for WL-P7)
- **WL-58** Rendering refuses a list that leaves a role of the release in no Worker, or `story-play` outside exactly one Worker named `worker`.
  Otherwise passages could wait for ever: Temporal gives new work of a versioned queue to one deployment, known by its name. (for WL-P4, WL-P6)
- **WL-62** Rendering refuses two Workers of one name, and a Worker without a role, with an unknown or repeated one, or with `billing` where billing is off.
  It refuses `story-play` without resources.
  Each refusal of the list says what to change. (for WL-P7)
- **WL-61** A Worker without `story-play` runs as a Deployment of its own, `worker-<name>`, outside Temporal's Worker Controller.
  That is also its Pods' `app.kubernetes.io/name`, by which no network rule admits them.
  It receives no setting of Temporal, of a model, of object storage or of Redis. (for WL-P2)

### Routing

- **WL-6** One HTTPRoute, attached to the Gateway named in values on the host named in values, sends paths under `/api` to the API and every other path, except `/healthz` (WL-14), to Web, without rewriting the path. (for WL-P3)
- **WL-31** Web receives the API's address inside the cluster, `http://game-api:3001`, as its `API_INTERNAL_URL` ([WEB-6](../../../../apps/web/REQUIREMENTS.md)).
  Without it, Web does not start. (for WL-P3)
- **WL-14** The route sends no `/healthz` path to either application; only the kubelet reaches the probes. (for WL-P3)
- **WL-15** The route removes `traceparent`, `tracestate` and `baggage` from every request it forwards, so a browser cannot set the trace an application request joins. (for WL-P3)
- **WL-19** The API trusts one proxy hop, the Gateway, so for a request from outside it uses the address the Gateway adds ([API-30](../../../../apps/api/REQUIREMENTS.md)).
  It believes that header from anyone admitted, so only the Gateway and Web are.
  Without it, a caller could escape every limit by naming another address, or all would share the Gateway's. (for WL-P3)
- **WL-13** Web accepts ingress only from the Gateway; the API only from the Gateway and, at its port, from Web; the Worker accepts no ingress.
  Without the way from Web, no page of a signed-in person could be shown. (for WL-P3)
- **WL-37** Where the chart gives a program the address of a workload that this chart deploys, its rules let that program reach it at that port.
  Without it, a program would be told an address that refuses it. (for WL-P3)

### What each program is given

Constrained by [least secret per process](../../../../docs/system/security-boundaries.md#invariants). A service has the same keys whether it runs in the cluster or outside ([KUB-4](../../REQUIREMENTS.md)).

- **WL-9** The API and the Worker receive the credential of each backing service they use from Secrets named in values. (for WL-P2)
- **WL-10** Only the migration Job receives the migration database credential; the API and the Worker receive the runtime credential only, and so do the billing repair, the cost correction, the picture clearing and the erasure of accounts (WL-54), and the publication of the Storytellers and the clearing of expired sign-ins, which receive no other. (for WL-P2)
- **WL-11** Web receives no Secret: no credential of the database, of signing in, of payments, of storage or of any other backing service. (for WL-P2)
- **WL-5** No application Pod mounts a Kubernetes service account token; the applications never call the Kubernetes API.
  Without it, whoever broke into one could also speak to the cluster in its name. (for WL-P2)
- **WL-12** Where the environment sets a telemetry endpoint, Web, the API and the Worker export to it; where it sets none, they run with export off. (for WL-P7)

### Telling stories

- **WL-20** Naming the directory of the starter content release in one value, `starterContentDir`, turns the story routes on; the API alone receives it.
  By default none is named, and the API receives no story setting: a part of them would keep it from starting ([API-7](../../../../apps/api/REQUIREMENTS.md)). (for WL-P4)
- **WL-28** With that directory the API receives every other story setting too, and accepts them: the addresses of Temporal and object storage, and a login of its own to the Worker's bucket.
  Of the Worker's Secret it receives the payload keys and the writer routes (`WRITER_ROUTES`) alone. (for WL-P4, WL-P2)
- **WL-40** Where the environment names that directory and has no Temporal, object storage or Redis, rendering fails and names the service.
  Without it, the API would be installed with a part of its story settings and would not start. (for WL-P4)
- **WL-35** Where the environment has Redis, the API and the Worker with `story-play` each receive its address with a user of their own, the API also without the story settings.
  Without it, each further copy of the API would multiply every limit ([API-29](../../../../apps/api/REQUIREMENTS.md)). (for WL-P7)
- **WL-26** The Worker accepts the settings that its image, the chart and its Secret give it together, the path of its prebuilt Workflows among them ([IMG-7](../../../images/REQUIREMENTS.md)).
  Without any one of them, the Worker of a release refuses to start ([WRK-2](../../../../apps/worker/REQUIREMENTS.md)). (for WL-P4)
- **WL-29** Before people can use a new version, a Job publishes the built-in Storytellers of its revision in the environment, with the command that development uses ([publication](../../../../tools/storyteller-publish/REQUIREMENTS.md)).
  Without it, nobody could begin a story, because there would be no Storyteller to choose. (for WL-P4)
- **WL-45** When that publication fails, the new version is not brought in, and its Job stays until the next attempt.
  Publishing the same Storytellers again changes nothing ([STL-23](../../../../packages/domain/storyteller/REQUIREMENTS.md)). (for WL-P4)
- **WL-24** The chart tells the Worker how long Temporal keeps finished work and when the texts beside it expire, as applied ([TMP-3](../../platform/temporal/REQUIREMENTS.md#required-behavior), [OS-8](../../platform/object-storage/REQUIREMENTS.md#required-behavior)).
  In the cluster that is the applications' retention; for an external service, the environment's required value.
  Without it, the Worker would check periods that nobody applies. (for WL-P8)
- **WL-46** Where the environment names the model stand-in (KUB-34), the release `model-stand-in` serves development's scripted writer as the Service `model-stand-in` on port 8080, from the Worker image, and receives no Secret.
  It answers paths ending `/chat/completions` and `/generation`.
  Without it, a release could be tried only with a paid supplier. (for WL-P4)
- **WL-47** The stand-in accepts ingress from the Worker and the cost correction (WL-50) alone, at its port.
  Without it, the Worker could not reach it, or anybody else could. (for WL-P4, WL-P3)

### Billing

Off unless the environment turns it on with one value, `billing.enabled`. Constrained by [customer payments](../../../../docs/system/financial-integrity.md#required-behavior).

- **WL-21** Where billing is on, the API receives Stripe's settings from one Secret named in values; the billing repair and a Worker with the role `billing` only those they use ([BIL-166](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior), [WRK-108](../../../../apps/worker/REQUIREMENTS.md)); nobody else any.
  Where billing is off, nobody does, and no repair exists.
  Without it, a break-in at the repair could forge Stripe's messages. (for WL-P2, WL-P6)
- **WL-22** The billing repair runs periodically the `reconcile` command of the API image named for the release ([BIL-25](../../../../packages/commerce/billing/REQUIREMENTS.md#required-behavior)).
  A run that fails is not retried, because the next reads the same list and stored events again, and the last three failed runs stay visible as failed Jobs. (for WL-P6)
- **WL-23** A scheduled run of the billing repair is over before the next is due: it starts on time or is skipped, it is stopped at its time limit, and none starts while another is going.
  A CronJob can rarely start two all the same; that nothing is then done twice is Billing's (BIL-14). (for WL-P6)

- **WL-60** A Worker with the role `billing` receives, one Secret key at a time, `RABBITMQ_URL` (Secret `rabbitmq-billing-worker`, key `uri`), Stripe's settings (WL-21), the runtime database credential and its drain deadline.
  A Worker without the role receives neither Stripe's settings nor the broker's. (for WL-P2, WL-P6)
- **WL-64** Where billing is on, the API receives `RABBITMQ_URL` from the Secret `rabbitmq-api`, key `uri`; where it is off, it does not ([API-134](../../../../apps/api/REQUIREMENTS.md)).
  Without it, the API would refuse to start. (for WL-P2, WL-P6)
- **WL-63** The Pods of a Worker with the role `billing`, and no others, carry the label `storyhand.io/role-billing: "true"`, by which the broker, the database and the Collector admit them. (for WL-P2, WL-P6)

### Expired sign-ins

- **WL-38** Every hour, in every environment, a job runs the `clear-expired` command of the API image named for the release ([AN-51, AN-52](../../../../packages/platform/authn/REQUIREMENTS.md#best-effort)).
  A run that fails is not retried, because the next removes the same rows, and the last three failed runs stay visible as failed Jobs. (for WL-P9)
- **WL-39** A scheduled run of that job is over before the next is due: it starts on time or is skipped, it is stopped at its time limit, and none starts while another is going. (for WL-P9)
- **WL-50** Where a Worker runs, a job runs the `reconcile-costs` command of the Worker image ([WRK-97](../../../../apps/worker/REQUIREMENTS.md)) every 5 minutes. (for WL-P9)
- **WL-51** Where a Worker runs, a job runs the `clear-pictures` command of the Worker image ([WRK-98](../../../../apps/worker/REQUIREMENTS.md)) every 15 minutes. (for WL-P9)
- **WL-65** Where a Worker runs, a job runs the `erase-accounts` command of the Worker image ([WRK-113](../../../../apps/worker/REQUIREMENTS.md)) every hour. (for WL-P10)
- **WL-66** A run of that job is stopped only after the 10 minutes in which it begins something ([AE-10](../../../../packages/domain/account-erasure/REQUIREMENTS.md#bounds)), and before the 30 minutes for which it holds an account ([AN-124](../../../../packages/platform/authn/REQUIREMENTS.md#a-deleted-account)).
  Without it, its last step would be cut off, or a second run would take the same account. (for WL-P10)
- **WL-52** A scheduled run of each is over before the next is due: it starts on time or is skipped, it is stopped at its time limit, and none starts while another is going. (for WL-P9, WL-P10)
- **WL-53** A run of any of them that fails is not retried: the next one takes what is still due. (for WL-P9, WL-P10)
- **WL-59** No two of the scheduled jobs of this chart are due in the same minute.
  Without it, all of them would start at once at the full hour and compete for the node and the database. (for WL-P9)
- **WL-54** Each receives only the settings that its command asks (WRK-99), one Secret key at a time, and those of telemetry: the cost correction the writer routes and the models key of the Worker's Secret, the picture clearing its login to object storage, the erasure of accounts nothing beside the database. (for WL-P2)

### The migration step

Constrained by [schema changes](../../../../docs/system/compatibility-and-delivery.md#schema-changes).

- **WL-7** The migration Job is a separate release from the applications, runs the migration command of the API image named for the release, and the applications' release contains no migration resources.
  Without it, the new version could start before the structure it needs is there. (for WL-P5)
- **WL-8** The migration Job is never retried automatically: a failed or interrupted run, one stopped at its time limit included, stays failed, and it and its log stay until the operator removes them. (not built: that they stay)
  Without it, whoever comes back after a holiday could no longer see what happened. (for WL-P5)

## Services

None: the unit is a Helm chart, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| The migration Job and its log | 7 days after it ended; one that succeeded goes with the next image | Helm, or the cluster itself | WL-8 |
| The publication Job of the last attempt, and its log | The next apply that changes the applications | Helm | WL-45 |
| The last runs of the billing repair, as Jobs | One newer successful run, or three newer failed ones | The cluster itself | WL-22 |
| The last runs of the clearing of expired sign-ins, as Jobs | One newer successful run, or three newer failed ones | The cluster itself | WL-38 |
| The last runs of the correction of costs, the picture clearing and the erasure of accounts, as Jobs | One newer successful run, or three newer failed ones | The cluster itself | WL-50, WL-51, WL-65 |

The applications' own data is in the services that they use.

## Invariants

None: every rule that always holds stands under Required behavior, beside the program it binds.

## Bounds

| Policy value | Value | Serves |
| --- | --- | --- |
| Web and API, stopping | A 5 s delay inside a 30 s grace period, which leaves 25 s for their drain deadline of 20 s | WL-16 |
| Worker, stopping | A 420 s grace period: `WORKER_SHUTDOWN_GRACE_MS` 360000, `WORKER_SHUTDOWN_CANCEL_MS` 30000, `WORKER_SHUTDOWN_CLEANUP_MS` 20000, 5 s for telemetry and 5 s to spare | WL-17 |
| Worker without `story-play`, stopping | A 120 s grace period: `BILLING_WORKER_DRAIN_MS` 60000, `WORKER_SHUTDOWN_CANCEL_MS` 30000, `WORKER_SHUTDOWN_CLEANUP_MS` 20000, 5 s for telemetry and 5 s to spare | WL-17 |
| Worker without `story-play`, resources where its entry names none | Requests 50m and 192Mi, limit 512Mi | WL-61, WL-62 |
| Worker of an earlier build | Scaled to zero as soon as Temporal reports it drained; its empty Deployment is deleted 1 hour later, so a version put back within that hour is found | WL-48, WL-49 |
| Trusted proxies | `API_TRUSTED_PROXY_HOPS` 1 | WL-19 |
| Billing repair | Every 5 minutes from minute 0, started within 30 s, stopped after 4 minutes and gone 10 s later | WL-22, WL-23, WL-59 |
| Clearing of expired sign-ins | Every hour at minute 1, started within 5 minutes, stopped after 10 minutes and gone 10 s later | WL-38, WL-39, WL-59 |
| Correction of estimated costs | Every 5 minutes from minute 2, started within 30 s, stopped after 4 minutes and gone 10 s later | WL-50, WL-52, WL-59 |
| Clearing of discarded pictures | Every 15 minutes from minute 4, started within 60 s, stopped after 12 minutes and gone 10 s later | WL-51, WL-52, WL-59 |
| Erasure of deleted accounts | Every hour at minute 13, started within 5 minutes, stopped after 20 minutes and gone 10 s later | WL-52, WL-59, WL-65, WL-66 |
| Migration Job | Stopped after 5 minutes | WL-8 |
| Publication of Storytellers | Stopped after 5 minutes | WL-29 |

## Best effort

None: each workload here runs or is reported as failed; the loss of telemetry is described by [Observability](../../../../packages/foundation/observability/REQUIREMENTS.md).

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | None: the chart decides what can be reached (WL-13, WL-14); who may do something is the [API's](../../../../apps/api/REQUIREMENTS.md). |
| Untrusted input | WL-14, WL-15, WL-19 |
| Secrets and personal data | WL-5, WL-9 to WL-11, WL-21, WL-60, WL-61, WL-63, WL-64 |
| Concurrent calls | WL-3, WL-23, WL-27, WL-36, WL-39, WL-48, WL-49, WL-59 |
| Repetition and retry | WL-8, WL-22, WL-38, WL-45 |
| A dependency fails | WL-4, WL-23, WL-39 |
| Atomicity | None: each workload is applied by itself; that a failed one stops what follows is the [release definition's](../../REQUIREMENTS.md). |
| Retention and erasure | WL-8, WL-22, WL-24, WL-38, WL-45 |
| Telemetry | WL-12, WL-15 |
| Paid or external calls | WL-21 to WL-23: the repair asks Stripe, in test mode only (BIL-37); the Worker's model calls are held to once by its own packages. |

## Not required

- Horizontal autoscaling: replica counts are values.
- An Ingress resource: routing uses the Gateway API.
- A development mode: development runs the applications on the host ([deployment](../../../../docs/architecture/deployment.md#development)).
- Encryption, certificates and what a browser is told about them: the [gateway](../../platform/gateway/REQUIREMENTS.md).

## Open questions

### Defects to fix

- **WL-8:** the cluster deletes the migration Job, failed or not, 7 days after it ended. In an environment where no migration ever succeeded, the next image's apply deletes the failed one at once; later, Helm removes only the Job of the last migration that succeeded. This was read in Helm's source.
- The chart tells every Worker that its environment is called `staging`, also one where people tell stories. Nothing behaves differently today, because both names count as a release. Target: the environment's own name, as its telemetry carries it.
- **Defect:** a migration that failed without changing anything, such as one that could not connect, cannot be started again with the same image, so the operator has to make a new build. Decides: the tech lead, how. Waits: WL-P5, WL-8 ([#328](https://github.com/DenisSkulovic/offscreen-rpg/issues/328)).
- **Defect:** nothing measures how long the oldest due row of a scheduled job has waited, so a job that no longer keeps up is not seen: Stripe events, estimated costs, discarded pictures and expired sign-ins. An estimate that waits a day is never corrected. Target: each job reports that age, and an alert follows once there is a common way of raising them ([#313](https://github.com/DenisSkulovic/offscreen-rpg/issues/313)). That number also says when a job needs a queue with several workers. Decides: the tech lead, how. Waits: WL-P9.
- **Defect:** Web, the API and the Worker each run once, their counts are fixed values, and nothing adds or removes a copy when the load changes. One API keeps 500 story pages up to date and one Worker runs 20 steps, where the design load asks for 7,500 and about 500 ([capacity](../../../../docs/architecture/capacity.md#the-design-load-against-what-runs)); the loss of the one copy is an outage. This set still lists horizontal autoscaling as not required, against [growing with the load](../../../../docs/system/performance-and-capacity.md#growing-with-the-load). Decides: the tech lead, how. Waits: WL-P7, WL-1 ([#891](https://github.com/DenisSkulovic/offscreen-rpg/issues/891)).
- **Defect:** the chart sets neither the size of the database pool nor the number of open story pages of a process, so both are the defaults of the programs, and it asks for 384 Mi for the API, where 500 open pages took 479 MB ([#306](https://github.com/DenisSkulovic/offscreen-rpg/issues/306)). What a copy carries is therefore not a decision of the release. Decides: the tech lead, how. Waits: WL-P7 ([#891](https://github.com/DenisSkulovic/offscreen-rpg/issues/891)).

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** who is told when the billing repair keeps failing? A failed run is only visible to somebody who looks. Recommended: once the [release observability](../../platform/observability/REQUIREMENTS.md) exists, an alert on two failed runs in a row. Decides: the tech lead. Waits: WL-P6.
- **Needs clarification:** what does a new Web get from an older API while both are being replaced? One release replaces them at the same time, and API-61 covers only the older Web with the newer API. Recommended: Web is replaced only once the new API is ready. Decides: the tech lead. Waits: WL-P1.
