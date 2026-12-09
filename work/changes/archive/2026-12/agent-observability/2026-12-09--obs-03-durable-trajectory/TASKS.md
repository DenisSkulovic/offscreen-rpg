# OBS-03 | task queue

Contract [CHANGE](CHANGE.md), facts [SOURCE-MAP](SOURCE-MAP.md); recheck source at dispatch. T01, T02, T04 and T05 can be built side by side; T03 needs the T01 and T02 interfaces. T04 needs only the two variable names. T02 and T05 compile into the same `packages/domain/story-play/build`: use separate worktrees or run them one after the other.

## T01 | Write admitted spans from a plain record

May write `packages/foundation/observability/src/agent-tracing.ts`, `test/unit/agent-tracing.test.mjs`, `README.md`.

**Built** (`d7421f687`, `15e6a8c90`). The core: `AgentSpanRecord`, `record()`, the new keys and their value lists, `llm.token_count.*` replacing the old token keys, bad optional values omitted. And:

1. Option `modelNames?: readonly string[]`, passed into the admission processor itself and into `isAdmittedSpan`. `llm.model_name` is admitted only when it is one of them and at most 256 bytes. Record field `modelName`.
2. Cross-field admission: `session.id` and `offscreen.attempt_id` are both present and equal, or both absent; `llm.model_name`, `llm.token_count.*`, `offscreen.transport`, `offscreen.dispatch`, `offscreen.settlement`, `offscreen.cost_usd` and `offscreen.coverage` only on `story.generate`; `offscreen.cost_usd` only with `offscreen.settlement=compatible`. `record` omits what would break a rule; admission drops a raw span that does.
3. `record` derives `offscreen.coverage` as in CHANGE "What a generation span claims". If raw generation spans carry coverage, reject a value inconsistent with those same facts.
4. Before the exporter is built, a non-empty `process.env.OTEL_EXPORTER_OTLP_HEADERS` or `OTEL_EXPORTER_OTLP_TRACES_HEADERS` starts nothing and reports `agent_tracing_config_invalid`. No injected environment; never change `process.env` or global telemetry.
5. Fold the single-use value-check helpers into the one attribute switch.

Test: `pnpm --filter @offscreen/observability build && pnpm --filter @offscreen/observability test`. Negatives: each cross-field rule and a model name off the list, structured and raw; for each header variable a **subprocess** started with it set: no tracer, and the loopback collector receives nothing.
Stop: the tracer API differs from [SOURCE-MAP](SOURCE-MAP.md#tracer-api).

## T02 | Story Play says what each Activity did

**Built** (`05f95aff7`).

May write `packages/domain/story-play/src/activities/{trace.ts (new),create-activities.ts,types.ts,index.ts}`, `src/writing/steps/{generate-step.ts,step-facts.ts (new)}`, `test/unit/execution-activities.test.ts`, `README.md`, and a comment at the manifest list in `test/unit/writer.test.ts` pointing to T01's tool list. Read the Activity wrapper, `generateStep`, `binding.ts::settlementObservationKind`, CHANGE "Spans" and "What a generation span claims".

1. `types.ts`: `ActivityTrace`, field for field the T01 record (declared here; no OpenTelemetry import). Export it. Optional dependency `traceActivity?: (trace: ActivityTrace) => void`.
2. `step-facts.ts`: `StepFacts`, a plain mutable record (`modelName`, `transport`, `dispatch`, `settlement`, `inputTokens`, `outputTokens`, `costUsd`), starting as `{ dispatch: 'unknown' }`. `generateStep` takes it as an optional third argument and assigns to it in its existing branches. No callback, no new `await`, no new read.
   - after `purposePolicyForStep`: `modelName`, `transport`.
   - `authorizeStep` returns `refused`: `dispatch: 'not_sent'`. `no_permit`: `settlement: 'unresolved'`. `commit_unknown`, `not_reserved` or a throw: `settlement: 'unacknowledged'`. The same for an unknown or thrown reservation.
   - unsent branch of `settleAttempt`: committed `released` → `dispatch: 'not_sent'`, no settlement. `seen.authorized` → `settlement: 'unresolved'`. Otherwise `unacknowledged`, unless an acknowledged authorization refusal already proved release: retain `not_sent`, omit settlement and cost even when the existing redundant release causes an unacknowledged Activity failure. Trace the actual thrown outcome, do not fix execution here.
   - first effect identity → `dispatch: 'sent'`; a conflicting one → `unknown`, and no later fact turns it back. A native `ok` result → `sent` unless conflicting.
   - sent branch: set `settlement: 'unacknowledged'` on entry; token counts from `evidence.measurements`, except in the identity-conflict and contradictory-receipt branches; after `settleStep`: `refused`, or the `financialDisposition`; `costUsd` under the four conditions in CHANGE.
3. `trace.ts`: one pure function from activity name, input, result or thrown failure, and times to `ActivityTrace | undefined`, an explicit case per Activity following CHANGE "Spans". `attemptId` from input, or from the `admitOpening` result; `step` from `request.stepId` or `stepId` (`:s<n>`), never from a tool's `effectKey`; `try` from input or the `recoverStep` result; `toolName` from `input.call.toolName`; `holdReason` from a held close.
4. The wrapper makes one `StepFacts` per `generateStep` execution and **copies** its fields into the trace when the Activity returns or throws. Emit beside `report`, in its own `try/catch` that also covers building the trace. Return values, thrown failures and `report` records are unchanged.

Test: `pnpm exec turbo run build --filter='@offscreen/story-play^...' && pnpm --filter @offscreen/story-play test`. Table test of the mapping, including abandon no-op, opening attempt id, failed-only reconcile and a thrown publish. Step cases with faked custody: normal; denied reservation; authorize refusal; unknown commit; native throw; hang; identity conflict; settlement refused, held, unacknowledged; live evidence qualified and not; contradictory and absent counts. Negative: a throwing `traceActivity` changes nothing; no input, result, error text, free reason or provider id appears in a trace.
Stop: permit, reservation, settlement, retry or an Activity's return would have to change.

## T03 | Worker connects the two

**Built** (`30951b290`).

May write `apps/worker/src/config/env.schema.ts`, `src/roles/story-play.ts`, `src/host.ts`, `test/` (new `agent-tracing-lifecycle.test.mjs`, `start.test.mjs`, `host.test.mjs`), `README.md`. Not `main.ts` or `transports/temporal.ts`.

1. Schema: optional `AGENT_TRACING_ENDPOINT`, `AGENT_TRACING_API_KEY`, plain strings, no rule that can refuse startup.
2. `createStoryPlayRole` holds `let tracing: AgentTracing | undefined` and gives `createActivities` `traceActivity: (trace) => tracing?.record(trace)`. It takes `startTracing = startAgentTracing` as a last parameter, replaced only by tests.
3. `start()`: after `ensureReconcileSchedule`, `try { tracing = startTracing({ deployment: config.OFFSCREEN_DEPLOYMENT, endpoint, apiKey, modelNames: [route.modelId], onDiagnostic: log }) } catch { log('agent_tracing_start_failed') }`.
4. `close()`: the existing cleanup in `try`; in `finally`, shut tracing down with an overall 3 s best-effort deadline that covers a synchronous throw, a rejection and a promise that never settles; log `agent_tracing_shutdown_failed`; clear the timer.
5. Add the four `agent_tracing_*` codes to `ROLE_DIAGNOSTICS`. README: the two variables, what is recorded, that spans are separate traces and can be lost.

Test: `pnpm exec turbo run test --filter=@offscreen/worker`, then `TEMPORAL_CLI=/home/dskul/.local/opt/temporal-cli-1.10.1/temporal node --test apps/worker/test/agent-tracing-lifecycle.test.mjs`: the real role against a disposable local Temporal server (`temporal server start-dev --headless` on a free port; skipped without `TEMPORAL_CLI`). Cases: absent and malformed values start; construction throw; shutdown that throws, rejects, never settles; core cleanup runs in every case; no database, Redis or object store is contacted.
Stop: shutdown could block draining or settlement, or `main.ts` would have to change.

## T04 | Launcher supplies the endpoint and key

**Built** (`f3723b7f5`).

May write `infra/development/config.mjs`, `config.test.mjs`, `launcher.test.mjs`, `scripts/dev-actions.sh`, `scripts/dev.sh` only if it lists actions, `docs/runbooks/development-observability.md`, `infra/development/README.md`. Read `observability_capture`, `observability_projection`, `observability_export`, `phoenix_state`, `run_worker`, the `observability-client` action. Frozen interface: `AGENT_TRACING_ENDPOINT`, `AGENT_TRACING_API_KEY`.

1. `.env.phoenix.ingest` (already ignored by `.env.*`): written by the operator, mode 0600, exactly one key `PHOENIX_API_KEY`, 1–512 printable ASCII characters without spaces. Only the `agentTracingClient` projection reads it, with `readPrivateNamed`. The `worker` role does not carry it.
2. Split `phoenix_state` so the inspection can run on roles already loaded; its output is unchanged.
3. Private action `agent-tracing-client`: load the Phoenix roles **once**, require an owned pair with both members `running`, emit `agentTracingClient` with that already loaded port, which prints exactly `AGENT_TRACING_ENDPOINT=http://127.0.0.1:$PHOENIX_PORT/v1/traces`, `AGENT_TRACING_API_KEY=…`, `OFFSCREEN_CONFIG_OK`, NUL-framed. The port that was checked is the port that is emitted, and neither side reads it again.
4. `agent_tracing_projection`, shaped like `observability_projection`: nothing when the key file is absent (a dangling link counts as present); otherwise one clean child through `dev.sh`, one private scratch file capped at 16 KiB, one overall 9 s limit with kill-after, exact three records and byte equality, endpoint and key checked against their grammar once, scratch removed on every path. Failure prints one fixed line, `dev: agent tracing is off (Phoenix is not running or its configuration is invalid); starting without it`, and continues.
5. `run_worker` calls it before `load_role worker`, so Docker never sees the Worker's secrets, and exports the two captured values only next to `observability_export`, immediately before `exec`. Nothing is read again.

Test: `node --test infra/development/config.test.mjs infra/development/launcher.test.mjs`. Cases: no file → no Phoenix Docker call and no variable; owned running pair → exactly the two variables, Worker only; stopped, foreign, half pair, hung Docker, hung config read, wrong mode, symlink, extra or duplicate key, bad framing → Worker starts without them, fixed line; key file changed or deleted after capture → the captured value is used; ambient `OTEL_EXPORTER_OTLP_HEADERS` and `_TRACES_HEADERS` do not reach the Worker. Negative: the key never appears in stdout, stderr, a Docker argument, or the API's or Web's environment. Existing Grafana and Temporal launcher cases stay green.

Runbook: `phoenix up`; sign in as `admin@localhost` with the initial password; set a new password when asked; create a system API key in Settings; save it as `PHOENIX_API_KEY=…` in `.env.phoenix.ingest`, `chmod 600`; restart `pnpm dev`. Stop or restart of Phoenix loses the key. The ownership check is a startup observation, not a guarantee about the port later.
Stop: `phoenix_state`'s printed answer would have to change.

## T05 | Synthetic connected tree

**Built** (`a179f5679`).

Independent of T01–T04. A test, never part of application startup. May write `packages/domain/story-play/test/integration/durable/{traced-tree.integration.ts,run-traced-tree.sh}` (new), `packages/domain/story-play/package.json` (dev dependencies, one script), `pnpm-lock.yaml`. Read `durable/setup.ts`, the first case of `attempt.integration.ts`, [SOURCE-MAP](SOURCE-MAP.md#t05-bindings).

1. Dev dependencies exactly as in [SOURCE-MAP](SOURCE-MAP.md#t05-bindings). `@opentelemetry/api` is **1.10.0** here: 1.9.1 splits `drizzle-orm` and Story Play stops compiling.
2. Wiring, in this file only: `context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())`, `propagation.setGlobalPropagator(new W3CTraceContextPropagator())`; one `resource`; one processor, `OpenInferenceSimpleSpanProcessor({ exporter: new InMemorySpanExporter() })`; one `BasicTracerProvider({ resource, spanProcessors: [processor] })`; `registerTelemetry(new OpenTelemetry({ tracer, enrichSpan: enrichSpanWithOpenInference, providerMetadata: false }))`, once; one `new OpenTelemetryPlugin({ resource, spanProcessor: processor, tracer })` given to both Client and Worker, so workflow-sink, Activity and model spans end in the same processor.
3. Run the funded opening of `attempt.integration.ts` with the scripted transport. Order: workflow result and `worker.runUntil` done → `env.teardown()` → `provider.forceFlush()` → read the spans → `provider.shutdown()` (which empties the in-memory exporter). Teardown in `finally`.
4. Assert: the attempt publishes; the selected attempt's trace is non-empty and contains its workflow, Activity and model spans; every span in it reaches the root through recorded parents; a model (`LLM`) span is a descendant of the `generateStep` Activity span; no span has a reasoning part or attribute. The fixed completion has no reasoning, so this proves nothing about filtering; Models' `step-invoker-tracing.test.ts` owns that.
5. Negative, run once while building and noted in the receipt: without the plugin on the Worker the hierarchy assertion fails (not a compile or setup failure).
6. `run-traced-tree.sh` and script `test:traced-tree`: compile on the host, then one disposable container as in [SOURCE-MAP](SOURCE-MAP.md#t05-bindings): `--network none`, fresh PostgreSQL server and Temporal server inside it, clean Change worktree with needed code/dependencies and binaries mounted read-only, no host story data or live service mounts, `env -i` with only `HOME`, `DB_TEST_ADMIN_URL`, `TEMPORAL_CLI`, 300 s limit with kill-after, `--rm` and exact owned container cleanup on timeout/failure (unique container identity recorded by the launcher; never clean foreign resources). No fallback to a host server or ordinary environment: `--pull=never`, missing image or binary fails. Refuse a checkout with private runtime data or any `.env*` file other than `.env.example`. Verify only loopback and the admitted environment before capture.

No exporter to Phoenix, no endpoint or key from the environment. Native readback is OBS-06.
Stop: a change to Story Play or Worker source would be needed, a second copy of a global registry breaks the tree, or the container cannot run it.
