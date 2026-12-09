# @offscreen/worker

`apps/worker` is the generic composition root for background processing. It owns no business work: one compiled workload role per process. Story Play on Temporal is the sole compiled workload. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Source layout

- **`src/main.ts`** — process entry: starts telemetry, loads and runs the host, shuts telemetry down and sets the exit status.
- **`src/host.ts`** — explicit role selection and lifecycle records. `WORKER_ROLE=story-play` is the only valid role. Unknown roles are refused by the configuration parser before any connection.
- **`src/roles/story-play.ts`** — Story Play workload composition (database, Redis, object storage, models transport, Temporal Client, codec, activities, reconciliation schedule, funding policy, preview and hint publishing, cleanup).
- **`src/transports/temporal.ts`** — native Temporal Worker hosting (connection, `Worker.create`, versioning, slots, bundle vs workflows path, health projection, `run`, cleanup).
- **`src/config/`** — validated configuration for this compiled workload (`env.schema.ts`).
- **`src/health.ts`** — `/livez`, `/startupz`, `/readyz`.

The one role is `story-play`. No real funding provider is wired, so admissions made by this process are refused unless test-only synthetic funding is explicitly enabled. `readWorkerConfig` calls `readSyntheticFunding`: `STORY_SYNTHETIC_FUNDING=enabled` with `STORY_SYNTHETIC_FUNDING_ACCOUNTS`, and only when `OFFSCREEN_DEPLOYMENT=development-poc` and `MODELS_TRANSPORT=scripted`.

Variables are defined in [`src/config/env.schema.ts`](src/config/env.schema.ts) (database variables in `@offscreen/db`; object storage credentials follow the AWS SDK default chain). A refusal names variables, never values. `MODELS_TRANSPORT` has no default; `scripted` requires `OFFSCREEN_DEPLOYMENT=development-poc` and a `MODELS_SCRIPT_MODULE` that exports `script`. Staging and production require a prebuilt `WORKFLOW_BUNDLE_PATH`, built with the `failureConverterPath` of `@offscreen/temporal-payloads`. The bundle is not built by this app; `createDataConverter` supplies the `dataConverter` (including failure converter path metadata) passed to `Worker.create`.

`REDIS_URL` publishes content-free story hints; unset, none are published. `PREVIEW_REDIS_URL` publishes development text previews and is unset by default: it is accepted only under `development-poc`, with an ACL user other than the one in `REDIS_URL`, and is to be set only once that user's isolation is proven. Previews also need a designated story and an inspector listed in `DEV_INSPECTORS`.

## Logs and telemetry

stdout carries these fixed records, none holding an error's name, message, stack or cause:

- Lifecycle: `worker starting`, `worker stopped`, `worker failed`.
- Role diagnostics, at error level: `database connection error`, `redis error`, `redis connection error`, `story play opening start failed; left to the reconciler`, `story play reconciliation of a row failed`, `story play attempt start failed; left to the reconciler`, `agent_tracing_config_invalid`, `agent_tracing_span_rejected`, `agent_tracing_shutdown_failed`, `agent_tracing_start_failed`. Any other message from the role is written as `worker diagnostic`.
- Activities: `activity started`, `activity completed`, `activity cancelled` (info) and `activity failed` (error), with the fields listed under [Story Play activity diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). Severity follows only whether the Activity returned: a held settlement, a refusal or a reconcile pass with failed rows is `activity completed` at info, told apart by its `outcome`, `reason` and counts.

Not done yet: activity records carry no per-attempt or per-execution identifier, so a record cannot be tied to one attempt and concurrent runs of one Activity cannot be told apart. Holds that persist are not reported again; see the [limits of the diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). The outcome, reason and count fields have not been seen delivered from a running Worker. A Collector that admits the activity fields must validate them itself rather than trust the sender.

 A configuration refusal also prints its variable names to stderr, which is not exported. Export is off by default and takes the settings of [`@offscreen/observability/config`](../../packages/foundation/observability/src/config.ts), with service name `game-worker` and no traces. `main.ts` shuts telemetry down after the host settles, including when the host fails to load (reported on stderr as `Worker host could not start`), and only then exits 1 on a failure. Temporal alone handles signals and draining. The role also reports its database pool as `runtime`, and in `development` the process records its query durations ([database metrics](../../packages/foundation/observability/README.md)).

Agent tracing is separate from that export and off by default. With `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`, which the [development launcher](../../docs/runbooks/development-observability.md#agent-metadata-tracing-phoenix-ingest-obs-03) sets, and a `development-poc` deployment, the role records one metadata span per story Activity through [`@offscreen/observability/agent-tracing`](../../packages/foundation/observability/README.md). Each span is its own trace, grouped by attempt, and spans can be lost; they carry no story text. Tracing starts after the reconcile schedule exists, and a start failure leaves it off. Shutdown follows the rest of the role's cleanup and is abandoned after 3 seconds.

`TEMPORAL_CLI=<path> node --test test/agent-tracing-lifecycle.test.mjs` checks that lifecycle against a disposable local Temporal server; without the variable it is skipped.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline refusal tests
```

No Worker image or Deployment exists.