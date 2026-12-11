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
- Activities: `activity started`, `activity completed`, `activity cancelled` (info) and `activity failed` (error), with the fields listed under [Story Play activity diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). Severity follows only whether the Activity returned: a held settlement, a refusal or a reconcile pass with failed rows is `activity completed` at info, told apart by its `outcome`, `reason` and counts.

 A configuration refusal also prints its variable names to stderr, which is not exported. Export is off by default and takes the settings of [`@offscreen/observability/config`](../../packages/foundation/observability/src/config.ts), with service name `game-worker` and no traces. `main.ts` shuts telemetry down after the host settles, including when the host fails to load (reported on stderr as `Worker host could not start`), and only then exits 1 on a failure. Temporal alone handles signals and draining. The role also reports its database pool as `runtime`, and in `development` the process records its query durations ([database metrics](../../packages/foundation/observability/README.md)).

Agent tracing is separate from that export and off by default. With `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`, which the [development launcher](../../docs/guides/agent-tracing.md) sets, and a `development-poc` deployment, the role records one metadata span per story Activity through [`@offscreen/observability/agent-tracing`](../../packages/foundation/observability/README.md). Each span is its own trace, grouped by attempt, and spans can be lost; they carry no story text. Tracing starts after the reconcile schedule exists, and a start failure leaves it off. Shutdown follows the rest of the role's cleanup and is abandoned after 3 seconds.

`TEMPORAL_CLI=<path> node --test test/agent-tracing-lifecycle.test.mjs` checks that lifecycle against a disposable local Temporal server; without the variable it is skipped.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline tests
```

No Worker image or Deployment exists.

## Known gaps

- Not built: dead-lettered units are not counted (WRK-13); readiness does not check object storage (WRK-14) and has no time bound (WRK-30); the SDK's force time after the drain deadline is unset, so a stuck unit has no further bound (WRK-21) and a forced stop is not told apart from a clean drain (WRK-24); a Temporal Worker whose run ends without a shutdown signal exits zero (WRK-26); unit records lack role, source, identity and attempt (WRK-38); there are no per-source or lifecycle metrics (WRK-39, WRK-40) and no traces (WRK-42); no deployment sets a termination grace period to check WRK-58 against.
- Holds that persist are not reported again; see the [limits of the diagnostics](../../packages/domain/story-play/README.md#activity-diagnostics). The outcome, reason and count fields have not been seen delivered from a running Worker. A Collector that admits the activity fields must validate them itself rather than trust the sender.
- Shown only by demonstration or inspection and not demonstrated: competing processes (WRK-5), redelivery after a lost process (WRK-7) and cancellation reaching a handler (WRK-11) on a real Temporal server; the memory and event-loop objective has no numbers.
