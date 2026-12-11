# @offscreen/worker

`apps/worker` is the generic composition root for background processing. It owns no business work: one compiled workload role per process. Story Play on Temporal is the sole compiled workload. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

## Source layout

- **`src/main.ts`** — process entry: starts telemetry, loads and runs the host, shuts telemetry down and sets the exit status.
- **`src/host.ts`** — explicit role selection and lifecycle records. `WORKER_ROLE=story-play` is the only valid role. Unknown roles are refused by the configuration parser before any connection.
- **`src/roles/story-play.ts`** — Story Play workload composition (database, Redis, object storage, models transport, Temporal Client, codec, activities, reconciliation schedule, funding policy, preview and hint publishing, cleanup).
- **`src/transports/temporal.ts`** — native Temporal Worker hosting (connection, `Worker.create`, versioning, slots, bundle vs workflows path, health projection, `run`, cleanup).
- **`src/config/`** — validated configuration for this compiled workload (`env.schema.ts`).
- **`src/health.ts`** — `/livez`, `/startupz`, `/readyz`.

The one role is `story-play`. Admissions made by this process are funded by the database-backed payer, participant and sponsored-account rules, never by an environment setting.

Variables are defined in [`src/config/env.schema.ts`](src/config/env.schema.ts) (database variables in `@offscreen/db`; object storage credentials follow the AWS SDK default chain). A refusal names variables, never values. `WRITER_ROUTES` names the live and/or scripted route; a scripted route requires `OFFSCREEN_DEPLOYMENT=development-poc` and a `MODELS_SCRIPT_MODULE` that exports `script`. Staging and production require a prebuilt `WORKFLOW_BUNDLE_PATH`, built with the `failureConverterPath` of `@offscreen/temporal-payloads`. The bundle is not built by this app; `createDataConverter` supplies the `dataConverter` (including failure converter path metadata) passed to `Worker.create`.

`REDIS_URL` publishes content-free story hints; unset, none are published. `PREVIEW_REDIS_URL` publishes development text previews and is unset by default: it is accepted only under `development-poc`, with an ACL user other than the one in `REDIS_URL`, and is to be set only once that user's isolation is proven. Previews also need a designated story and an inspector listed in `DEV_INSPECTORS`.

## Logs and telemetry

stdout carries these fixed records, none holding an error's name, message, stack or cause:

- Lifecycle: `worker starting`, `worker stopped`, `worker failed`.
- Role diagnostics, at error level: `database connection error`, `redis error`, `redis connection error`, `story play opening start failed; left to the reconciler`, `story play reconciliation of a row failed`, `story play attempt start failed; left to the reconciler`, `agent_tracing_config_invalid`, `agent_tracing_span_rejected`, `agent_tracing_shutdown_failed`, `agent_tracing_start_failed`. Any other message from the role is written as `worker diagnostic`.
- Activities: `activity started`, `activity completed`, `activity cancelled` (info) and `activity failed` (error), with the fields listed under [Story Play activity diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics), to which the host adds the unit's `role`, `system` (`temporal`), `source` (the task queue), `unitId` (Workflow ID, run ID and Activity ID) and `attempt`. Severity follows only whether the Activity returned: a held settlement, a refusal or a reconcile pass with failed rows is `activity completed` at info, told apart by its `outcome`, `reason` and counts.

 A configuration refusal also prints its variable names to stderr, which is not exported. Export is off by default and takes the settings of [`@offscreen/observability/config`](../../packages/foundation/observability/src/config.ts), with service name `game-worker`. Each Activity runs in one span, `process <task queue>` in scope `offscreen.worker`. The span continues the trace carried in Temporal's `_tracer-data` header, or starts a new trace, and is the only span the process exports. Records written during the Activity carry its trace and span ids. Metrics, labelled with `messaging.system`, `messaging.destination.name` and `offscreen.worker.role`:

- per unit kind: `messaging.process.duration` by `offscreen.worker.outcome` (`completed`; `cancelled` only for a requested cancellation the Activity honoured; otherwise `retried` or `dead_lettered`, the last when the failure is non-retryable, its type is one the retry policy lists, its attempt is the last the policy allows, or the next attempt could not start before its schedule-to-close deadline; a drain, a reset or a pause counts as a retryable failure, as the SDK reports it), `offscreen.worker.unit.wait.duration`, `offscreen.worker.unit.active`, `offscreen.worker.drain.units_stopped`, and `offscreen.worker.unit.unstarted` for a unit the SDK could not run outside any handler: an Activity whose input did not decode or whose handler is not registered, which the SDK fails as retryable, and a Workflow task whose codec could not decode it, which Temporal retries until the Workflow's run timeout, counted once per retry and, because the SDK has evicted the Workflow by then, with unit kind `unknown` (the host counts both from the SDK's logger);
- per source: `offscreen.worker.unit.limit` (the Activity slots), `offscreen.worker.source.state` (1 for the Temporal Worker's state), `offscreen.worker.source.connected` (1 while the Temporal frontend serves, asked at each export within the readiness bound) and `offscreen.worker.drain.duration`, from the shutdown signal until the source and its resources stopped.

`main.ts` shuts telemetry down after the host settles, including when the host fails to load (reported on stderr as `Worker host could not start`), and only then exits 1 on a failure. The host owns SIGTERM and SIGINT and asks the Temporal Worker to drain; the SDK's own signal handling is off. The role also reports its database pool as `runtime`, and in `development` the process records its query durations ([database metrics](../../packages/foundation/observability/README.md)).

Agent tracing is separate from that export and off by default. With `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`, which the [development launcher](../../docs/guides/agent-tracing.md) sets, and a `development-poc` deployment, the role records one metadata span per story Activity through [`@offscreen/observability/agent-tracing`](../../packages/foundation/observability/README.md). Each span is its own trace, grouped by attempt, and spans can be lost; they carry no story text. Tracing starts after the reconcile schedule exists, and a start failure leaves it off. Shutdown follows the rest of the role's cleanup and is abandoned after 3 seconds.

`TEMPORAL_CLI=<path> node --test test/agent-tracing-lifecycle.test.mjs` checks that lifecycle against a disposable local Temporal server; without the variable it is skipped.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline tests
```

No Worker image or Deployment exists.

## Known gaps

- Not built: a Workflow task whose input the payload converter cannot decode fails inside the SDK's sandbox and is not counted; Temporal retries it until the Workflow's run timeout, which bounds it (WRK-13). Counting it needs the SDK's own Workflow task failure metric. No deployment sets a termination grace period to check WRK-58 against. No dashboard shows the unit metrics yet ([OBG-32](../../infra/platform/observability/dev/REQUIREMENTS.md#required-behavior)). How often a failed unit is offered again is bounded by its role's retry policy; Story Play bounds every policy.
- `offscreen.worker.unit.unstarted` counts every failed attempt, retries included; whether the last one ended the unit is not reported. The SDK's own error record for such a start, written to stderr (not exported), carries the error text and the task with its encrypted payloads.
- The unit metrics and spans are proven against in-memory OpenTelemetry providers and a stand-in Activity context. Their delivery through the Collector from a running Worker is NOT RUN.
- The Temporal frontend health check behind readiness (WRK-14) and the SDK's forced stop (WRK-21) are proven only against a fake SDK, not against a Temporal server.
- Holds that persist are not reported again; see the [limits of the diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). The outcome, reason and count fields have not been seen delivered from a running Worker. A Collector that admits the activity fields must validate them itself rather than trust the sender.
- Shown only by demonstration or inspection and not demonstrated: competing processes (WRK-5), redelivery after a lost process (WRK-7) and cancellation reaching a handler (WRK-11) on a real Temporal server; the memory and event-loop objective has no numbers.
