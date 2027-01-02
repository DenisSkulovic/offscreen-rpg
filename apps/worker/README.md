# @offscreen/worker

`apps/worker` is the generic composition root for background processing. It owns no business work: a process runs the compiled roles that `WORKER_ROLES` names, a comma-separated list or `all`: `story-play` on Temporal and `billing` on RabbitMQ. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

## Role

Which services and folders the app has: [requirements](REQUIREMENTS.md#folders).

Beside the process stand three commands of one pass each, which a release runs as CronJobs ([commands](REQUIREMENTS.md#commands)): `reconcile-costs`, `clear-pictures` and `erase-accounts`, scripts of this package after its build.

The role `billing` takes the ids of stored Stripe events from the queue `billing.stripe-events` and needs `RABBITMQ_URL`, `DATABASE_URL`, `STRIPE_SECRET_KEY` (test mode) and `STRIPE_MEMBERSHIP_PRICE_ID` (WRK-108). The API sends them ([BIL-199](../../packages/commerce/billing/REQUIREMENTS.md#events-handed-over-by-message)). Development runs the role where payment is set up with a test key, and the release where billing is on. The rest of this section is about `story-play`.

Admissions made by this process are funded by the database-backed payer, participant and sponsored-account rules, never by an environment setting.

Variables are defined in [`src/config/env.schema.ts`](src/config/env.schema.ts) (database variables in `@offscreen/db`; object storage credentials follow the AWS SDK default chain). A refusal names variables, never values. `WRITER_ROUTES` names the live and/or scripted route; a scripted route requires `OFFSCREEN_DEPLOYMENT=development-poc` and a `MODELS_SCRIPT_MODULE` that exports `script` and `generation`. Staging and production require a prebuilt `WORKFLOW_BUNDLE_PATH`. `node dist/bundle-workflows.entry.js <file>` writes it from the built packages, and the [Worker image](../../infra/images/README.md) does so and names the file itself; `createDataConverter` supplies the `dataConverter` (including failure converter path metadata) passed to `Worker.create`.

Staging and production also need `TEMPORAL_HISTORY_RETENTION` and `TEMPORAL_PAYLOAD_EXPIRY`, the periods that the Temporal namespace and the payload bucket really apply, each a whole number followed by `s`, `m`, `h` or `d`, such as `3d` and `5d` (WRK-67 to WRK-70). The retention is checked against what Temporal reports at start; nothing reads the bucket's rule yet ([OS-10](../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)). Together with the longest execution that Story Play starts, an illustration's 20 minutes, and one day for the deletion they stay within 7 days: neither is longer than 6 days less 20 minutes, and the payload expiry is more than 20 minutes longer than the retention.

The question to Temporal needs read access to the namespace (its reader role) and no more, and is waited for `HEALTH_READY_TIMEOUT_MS`. To change a retention, roll out the new declaration and then change the namespace: the new Pods are refused until the namespace agrees, while the old ones keep running. An old Pod that restarts after the change is refused until it is replaced, so change the namespace while the rollout waits.

`REDIS_URL` publishes content-free story hints; unset, none are published. `PREVIEW_REDIS_URL` publishes development text previews and is unset by default: it is accepted only under `development-poc`, with an ACL user other than the one in `REDIS_URL`, and is to be set only once that user's isolation is proven. `STORYTELLER_REVISION_CACHE=off` stops the process from keeping built-in storytellers in memory (WRK-66); the API has the same setting. Previews also need a designated story and an inspector listed in `DEV_INSPECTORS`.

## Logs and telemetry

stdout carries these fixed records, none holding an error's name, message, stack or cause:

- Lifecycle: `worker starting`, `worker stopped`, `worker failed`, and `work source failed` with the `role` whose source stopped for good.
- Role diagnostics, each with its `role`, at error level: `database connection error`, `redis <commands|previews> connection <unreachable|rejected|silent|lost|restored>`, `agent_tracing_config_invalid`, `agent_tracing_span_rejected`, `agent_tracing_shutdown_failed`, `agent_tracing_start_failed`. At info level: `agent_tracing_off`. Any other message from the role is written as `worker diagnostic`.
- Billing: `rabbitmq connection lost` and `restored`, `rabbitmq intake paused` and `resumed`, `rabbitmq message rejected` (each with `role`), and `stripe event failed` with `eventId` and `code`.
- Units: `activity started`, `activity completed`, `activity cancelled`, `activity deferred` (info) and `activity failed` (error), written for every unit with `activity` (the Activity type, or `stripeEvent`), `role`, `system` (`temporal` or `rabbitmq`), `source` (the task queue or queue), `unitId` (Workflow ID, run ID and Activity ID, or the Stripe event id), `attempt` and, at the end, `durationMs`. Severity is error only for `activity failed`; a `BENIGN` failure that will be offered again is `activity deferred`.
- Storyteller attempts: `story attempt ended`, one record each time an attempt is published (info) or failed (warn), with the fields of [Story Play SP-224](../../packages/domain/story-play/REQUIREMENTS.md#attempt-telemetry).

A configuration refusal also prints its variable names to stderr, which is not exported. Export is off by default and takes the settings of [`@offscreen/observability/config`](../../packages/foundation/observability/src/telemetry/telemetry-config.rules.ts), with service name `game-worker`. Each Activity runs in one span, `process <task queue>` in scope `offscreen.worker`. The span continues the trace carried in Temporal's `_tracer-data` header, or starts a new trace. Under it the process exports the attempt, tool and model-call spans of Story Play and model execution (scopes `offscreen.story-play`, `offscreen.model-execution`), and no other scope. Records written during the Activity carry its trace id and the span id active when written. Metrics, labelled with `messaging.system`, `messaging.destination.name` and `offscreen.worker.role`:

- per unit kind: `messaging.process.duration` by `offscreen.worker.outcome` (`completed`; `cancelled` only for a requested cancellation the Activity honoured; `deferred` for a `BENIGN` failure that will be offered again; otherwise `retried` or `dead_lettered`, the last when the failure is non-retryable, its type is one the retry policy lists, its attempt is the last the policy allows, or the next attempt could not start before its schedule-to-close deadline; a drain, a reset or a pause counts as a retryable failure, as the SDK reports it), `offscreen.worker.unit.wait.duration`, `offscreen.worker.unit.active`, `offscreen.worker.drain.units_stopped`, and `offscreen.worker.unit.unstarted` for a unit the SDK could not run: an Activity whose input did not decode or whose handler is not registered, which the SDK fails as retryable and only its logger reports; and a failed Workflow task, for any reason including an input that did not decode, which Temporal retries until the Workflow's run timeout and which the host reads, by Workflow type, from Temporal Core's `workflow_task_execution_failed` metric, buffered and read once a second;
- per source: `offscreen.worker.unit.limit` (the Activity slots), `offscreen.worker.source.state` (1 for the Temporal Worker's state), `offscreen.worker.source.connected` (1 while the Temporal frontend serves, asked at each export within the readiness bound) and `offscreen.worker.drain.duration`, from the shutdown signal until the source and its resources stopped.

The process shuts telemetry down after the host settles, including when the host fails to load (reported on stderr as `Worker host could not start`), and only then exits 1 on a failure. The entry listens for SIGTERM and SIGINT before it loads anything else, and on a signal the host asks the Temporal Worker to drain; the SDK's own signal handling is off. A signal during the start ends it with exit status 0 once the step in hand has returned (WRK-76). Closing the role's resources and connections is given up after `WORKER_SHUTDOWN_CLEANUP_MS`, 20 s unless set, and the process then exits 1 (WRK-77). The role also reports its database pool as `runtime`, and the process records its query durations, in every deployment ([database metrics](../../packages/foundation/observability/README.md)).

Agent tracing to Phoenix is separate from that export (WRK-54, WRK-55). In development, with `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`, which the [development launcher](../../docs/guides/agent-tracing.md) sets, the Worker sends the trace of each attempt that it ends; without them it writes `agent_tracing_off` and sends none.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm test:unit --filter=@offscreen/worker   # builds, then runs the unit tests, which open no socket
pnpm test:integration --filter=@offscreen/worker      # the real process, beside a real Temporal, database and broker; needs Docker
```

The Kubernetes [chart](../../infra/kubernetes/charts/storyhand/README.md) gives the Worker its settings and runs it on the Kind environment.

## Known gaps

- Not built: WRK-59, WRK-80, WRK-81 and WRK-86 ([open defects](REQUIREMENTS.md#defects-to-fix)). The chart gives the Worker a 420 s grace period ([WL-17](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#workloads-and-rollout)), and no Worker has run under it. The Worker's panels in Grafana have not been shown with a running Worker's data ([GRF-11](../../infra/platform/observability/dashboards/REQUIREMENTS.md#the-worker)). How often a failed unit is offered again is bounded by its role's retry policy; Story Play bounds every policy.
- `offscreen.worker.unit.unstarted` counts every failed attempt or Workflow task, retries included; whether the last one ended the unit is not reported. The SDK's own record of such a start goes to stderr (not exported) without the error's text.
- The unit metrics and spans are proven against in-memory OpenTelemetry providers and a stand-in Activity context. Their delivery through the Collector from a running Worker is NOT RUN.
- Why a unit handed out after the signal is normally not begun (WRK-73): the SDK (Core 1.24) waits for the requests for work that are still open only if the server announces it; Temporal 1.32.2 does not by default.
- The Temporal frontend health check behind readiness (WRK-14) is proven beside a Temporal dev server in one started process; the SDK's forced stop (WRK-21) only against a fake SDK.
- A Workflow bundle that fails to build is reported without its reason (WRK-75): build it with `pnpm --filter @offscreen/worker build` to see the errors. The SDK's records are held for 100 ms to be ordered, so an exit inside that time loses the last ones; an unhandled rejection the SDK ties to no Workflow run is printed by the SDK itself.
- Attempt records and spans have not been seen delivered from a running Worker, neither to the Collector nor to Phoenix.
- Shown only by demonstration or inspection and not demonstrated: competing processes (WRK-5), redelivery after a lost process (WRK-7) and cancellation reaching a handler (WRK-11) on a real Temporal server; the memory and event-loop objective has no numbers.
