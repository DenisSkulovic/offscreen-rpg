# OBS-03 | source map

Inspected 2026-12-09; reconciled with the joined source at `bf6cabcd5dc6e27c8fc66c06ad0a32f556a8c932`. Source reading plus two loopback checks; no OBS-03 source was built or tested.

## Seams

| Where | Fact |
| --- | --- |
| `story-play/src/activities/create-activities.ts` | Twelve Activities, all wrapped by one returned function that already reports `started`, `completed`, `cancelled`, `failed`. `reconcile` returns its report to the wrapper only |
| `activities/types.ts` | `ActivityReport` is written to the logs field by field (`apps/worker/src/host.ts::hostWorker`) |
| `writing/steps/generate-step.ts` | `purposePolicy` has `modelId`, `transport`. `settleAttempt` sees `seen.sent`, `seen.authorized`, `evidence.measurements`, `evidence.amountLexeme`, `settled.value.financialDisposition`. `consume` is a local permit, not proof the provider received anything |
| `ai/models/src/execution/execute-generation.ts::stepOperation` | `settleAttempt` is not called when reservation or authorization comes back `unknown` |
| `ai/agents/src/turn/run-turn.ts` | Step id `<turnId>:s<n>` |
| `story-play/test/unit/writer.test.ts` | Asserts the twelve manifest tool names; `skill`, `skill_read` come from `ai/agents/src/tools/workspace-tools.ts::skillToolBindings` |
| `execution/recovery/schedule.ts` | Reconcile runs every 60 s |
| `apps/worker/src/roles/story-play.ts` | Builds `createActivities`; `close()` runs after `worker.run()` returns |
| `apps/worker/src/main.ts` | General telemetry has `traces: false` |
| `apps/api/src/bootstrap/story-runtime.ts` | Only starts workflows; nothing to record without propagation |
| `infra/development/config.mjs::playWorker`, `scripts/dev-actions.sh::run_worker` | Worker environment. `observability_projection` is the existing optional, fail-open binding pattern |
| `scripts/dev.sh` | Clears the environment before every action |

## Joined predecessors

| Where | Fact |
| --- | --- |
| `scripts/dev-actions.sh::phoenix_state` (OBS-01) | Prints `absent` or `present <phoenixStatus> <phoenixHealth> <haproxyStatus> <haproxyHealth>`; refuses (exits) on anything not owned, including extra network members and changed limits (`infra/development/phoenix-ownership.mjs`). Each Docker command is bounded at 15 s, the whole check is not. Loads its own roles, so call it in a subshell |
| `.env.phoenix.ports`, `.env.phoenix`, role `phoenixPorts` | Port, and the signing secret and admin password. No API key |
| `infra/development/launcher.test.mjs::withPlayWorker` | The fake Worker writes its environment variable names to the receipts |
| `observability/src/agent-tracing.ts` (OBS-02) | Names and kinds in `SPAN_KIND_BY_NAME`, attribute keys in the `switch` of `isValidAttributes`, closed resource and scope checks |
| `ai/models/src/execution/step-invoker.ts::prepareWire` | Whole body runs with tracing suppressed |
| `story-play/test/integration/durable/setup.ts::script` | The scripted completion has tool calls and usage, no reasoning field |
| `story-play/test/integration/durable/` | Not matched by the package's `test:integration` glob; run by file |

## Tracer API

Export `@offscreen/observability/agent-tracing`: `startAgentTracing({ deployment, endpoint, apiKey, onDiagnostic })` returns `{ tracer, rejectedSpanCount(), shutdown() }` or `undefined`; `isAdmittedSpan(span)`. Service name `game-worker`, scope `offscreen-agent-metadata`. The provider and processor are not exposed. The launcher gives the Worker `OTEL_SDK_DISABLED=true` unless Grafana export is on; the agent tracer still exports with it (loopback check 2026-12-09, one request received).

With Grafana export on, the Worker also gets `OTEL_EXPORTER_OTLP_CERTIFICATE`, `_CLIENT_CERTIFICATE`, `_CLIENT_KEY` and `_ENDPOINT`. Checked with the installed exporter 0.223.1 and a loopback server, using unusable certificate files: an explicit `http://` URL and Authorization header still arrive. No headers variable is set by the launcher.

## Temporal plugin 1.24.0

Read from the published package `@temporalio/interceptors-opentelemetry-v2@1.24.0` (integrity `sha512-DVQGRToN5BP0…p0KIQ==`, same as the specimen lock). Not installed in this repository.

- `new OpenTelemetryPlugin({ resource, spanProcessor, tracer? })` (marked experimental). It adds a client workflow interceptor, activity and Nexus interceptors, a workflow module and an `exporter` sink. `new OpenTelemetryWorkflowClientInterceptor({ tracer? })` is also exported.
- Propagation uses header `_tracer-data` and the **global** propagator and context manager. Without them the header is empty. The Node SDK's default propagator also carries baggage.
- Span names are `StartWorkflow:<type>`, `RunWorkflow:<type>`, `StartActivity:<type>`, `RunActivity:<type>` and so on. Attributes include `temporalWorkflowId`, `run_id`, `temporalActivityId`.
- Workflow spans use their own scope and go straight to `spanProcessor.onEnd` after `Object.assign(attributes, workflowInfo)`: task queue, namespace, build ids and whatever else `WorkflowInfo` holds (memo, last failure). Specimen `evidence/run1/temporal-agent-1.json` shows this.
- A failure sets the status message to the error message and records the exception; terminate records the reason.
- Specimen: with the spans sent to the agent provider the tree was connected; with the parents sent elsewhere, children appeared with missing parents.
- A workflow bundle built ahead of time needs the workflow module added at bundling time.

Specimen `/home/dskul/offscreen-eval-specimens/obs-native-1/`: `app/temporal.mjs`, `app/workflows.js`, `app/instrumentation.mjs`. It made the Phoenix system key through an admin secret (`app/auth.mjs`), which OBS-01's service does not set.

## Unjoined work seen

| Branch | Overlap |
| --- | --- |
| `change/temporal-ops-01-operator-visibility` (`336eb6d38`, 86 behind) | Adds `activities/report.ts`, `writing/steps/settlement-report.ts`, a `settled` report event, `reportSettlement` on `GenerateStepContext`; `abandon` returns the close result; edits the attempt workflow and dev scripts. Conflicts with `main` in `create-activities.ts`, `types.ts`, `dev-actions.sh`, two READMEs |
| `change/dwb-e3-01-embedded-workbench` | `config.mjs`, `dev-actions.sh` |

Older worktrees with edits to these paths are far behind `main` and were not assessed.
