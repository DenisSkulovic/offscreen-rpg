# @offscreen/worker

`apps/worker` is the generic composition root for background processing. It owns no business work: one compiled workload role per process. Story Play on Temporal is the sole compiled workload. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Requirements

The requirement set of this application, in the [requirement-set shape](../../.agents/rules/documentation.md#requirement-sets). How health reports the process's own state is a system requirement in [observability and operability](../../docs/system/observability-and-operability.md#health); what telemetry may contain is in [privacy and data lifecycle](../../docs/system/privacy-and-data-lifecycle.md#invariants).

### Purpose

Host one compiled background workload per process, today Story Play on durable execution, from validated configuration, with a lifecycle and health that an operator can rely on. Consumers: the durable-execution service that dispatches to it, and operators.

### Required behavior

- A process runs exactly one role. An unknown role or invalid configuration is refused before any connection, naming variables, never values.
- One owner handles termination signals for the process.
- Shutdown intent makes readiness false at once. The process then drains admitted work within a bounded time and forces stop after a further bounded time. A forced stop is a failure, not a clean drain.
- An unexpected end of the running workload, whether it resolves or rejects, is a failure. There is no restart loop inside the process.
- Cleanup never masks the primary failure. The process exits nonzero on a fatal error, a failed cleanup or a missed deadline.
- Telemetry is shut down after the host settles, including when the host fails to load, and only then does the process exit.
- The process reports its database pool and, in development, its query durations. Its log records are fixed messages with bounded fields, and never carry an error's name, message, stack or cause.

> **Needs clarification.** The shutdown, drain and failure rules above were written for the retired agent worker; whether each applies to this Worker as built, where durable execution handles signals and draining, is for the owner to confirm.

### Not required

- Business work: the workload's owning package.
- Admission of funded work from an environment setting: funding comes from the database-backed payer and account rules.
- A deployed Worker workload, image or sizing: none exists.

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
- Activities: `activity started`, `activity completed`, `activity cancelled` (info) and `activity failed` (error), with the fields listed under [Story Play activity diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). Severity follows only whether the Activity returned: a held settlement, a refusal or a reconcile pass with failed rows is `activity completed` at info, told apart by its `outcome`, `reason` and counts.

Not done yet: activity records carry no per-attempt or per-execution identifier, so a record cannot be tied to one attempt and concurrent runs of one Activity cannot be told apart. Holds that persist are not reported again; see the [limits of the diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). The outcome, reason and count fields have not been seen delivered from a running Worker. A Collector that admits the activity fields must validate them itself rather than trust the sender.

 A configuration refusal also prints its variable names to stderr, which is not exported. Export is off by default and takes the settings of [`@offscreen/observability/config`](../../packages/foundation/observability/src/config.ts), with service name `game-worker` and no traces. `main.ts` shuts telemetry down after the host settles, including when the host fails to load (reported on stderr as `Worker host could not start`), and only then exits 1 on a failure. Temporal alone handles signals and draining. The role also reports its database pool as `runtime`, and in `development` the process records its query durations ([database metrics](../../packages/foundation/observability/README.md)).

Agent tracing is separate from that export and off by default. With `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`, which the [development launcher](../../docs/guides/development-observability.md#agent-metadata-tracing-phoenix-ingest-obs-03) sets, and a `development-poc` deployment, the role records one metadata span per story Activity through [`@offscreen/observability/agent-tracing`](../../packages/foundation/observability/README.md). Each span is its own trace, grouped by attempt, and spans can be lost; they carry no story text. Tracing starts after the reconcile schedule exists, and a start failure leaves it off. Shutdown follows the rest of the role's cleanup and is abandoned after 3 seconds.

`TEMPORAL_CLI=<path> node --test test/agent-tracing-lifecycle.test.mjs` checks that lifecycle against a disposable local Temporal server; without the variable it is skipped.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline refusal tests
```

No Worker image or Deployment exists.