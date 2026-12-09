# OBS-03 | task queue

Base `d4f3271df`; recheck source at dispatch. PROPOSED; selected task: none. Contract [CHANGE](CHANGE.md), facts [SOURCE-MAP](SOURCE-MAP.md). T01 → T02 → T03 → T04. T01 and T02 may be built side by side; T02 only needs T01 to type-check the join in T03. T05 is separate and needs only OBS-02 joined. No new dependency in T01–T04.

## T01 | Write admitted spans from a plain record | PLANNER-READY, after OBS-02 T01–T02 join

DEPTH=PATCH. May write `packages/foundation/observability/src/agent-tracing.ts`, `test/unit/agent-tracing.test.mjs`, `README.md`. Read the first two and CHANGE "Spans".

1. Export `AgentSpanRecord`: `span` (the existing `story.*` names), `startedAtMs`, `endedAtMs`, `outcome`, `failed: boolean`, and optional `attemptId`, `step`, `try`, `toolName`, `holdReason`, `modelName`, `transport`, `dispatch`, `settlement`, `inputTokens`, `outputTokens`, `costUsd`.
2. Add `record(record: AgentSpanRecord): void` to `AgentTracing`. It calls `tracer.startSpan(name, { root: true, startTime: startedAtMs })`, sets attributes, sets status `ERROR` with no message when `failed`, then `end(endedAtMs)`. It never throws.
3. Add option `modelNames?: readonly string[]`.
4. Extend admission where it is already decided: one `case` per new key in the `switch` of `isValidAttributes` (its default refuses every other key). Span names and their OpenInference kinds stay in `SPAN_KIND_BY_NAME`. New keys: `session.id` and `offscreen.attempt_id` (same UUID); `tool.name` from `read_file, write_file, edit_file, list_files, delete, move_file, list_changes, discard_change, grep, search_documents, document_history, submit_proposal, skill, skill_read`; `llm.model_name` from `modelNames`; `offscreen.transport` `scripted|live`; `offscreen.dispatch` `not_sent|sent|unknown`; `offscreen.settlement` `compatible|held|unresolved|refused|unacknowledged`; `offscreen.hold_reason` `unsettled_attempt|open_incident|finance_not_cleared|unresolved_tool_effect`; `offscreen.cost_usd` matching `^(0|[1-9]\d{0,8})(\.\d{1,18})?$`.
5. Rename `offscreen.input_tokens` and `offscreen.output_tokens` to `llm.token_count.prompt` and `llm.token_count.completion`; remove the old keys.
6. `record` leaves out an optional value that is not on the list, so an unknown tool name loses the name, not the span. Admission still drops a whole span that carries a bad value by any other route.
7. `offscreen.coverage`, only on `story.generate`: `observed` when `dispatch` is `not_sent`, or `sent` with a `settlement`; otherwise `partial`.
8. The native exporter adds headers from the environment to the explicit ones. Add option `environment` (default `process.env`); when `OTEL_EXPORTER_OTLP_HEADERS` or `OTEL_EXPORTER_OTLP_TRACES_HEADERS` is non-empty there, start nothing and report `agent_tracing_config_invalid`. Never change `process.env` or global telemetry.

Test: `pnpm --filter @offscreen/observability build` then `pnpm --filter @offscreen/observability test`, using the existing loopback collector. Negative: a sentinel as tool name, model name, cost and hold reason never reaches the collector. With a sentinel header or credential in the passed `environment`, no tracer starts and the collector receives nothing.
Stop: the OBS-02 confirmation changes the admission shape in step 4, or OBS-02's joined API differs from [SOURCE-MAP](SOURCE-MAP.md#tracer-api). Receipt: diff, test result.

## T02 | Story Play says what each Activity did | PLANNER-READY

DEPTH=PATCH. May write `packages/domain/story-play/src/activities/{trace.ts (new),create-activities.ts,types.ts,index.ts}`, `src/writing/steps/generate-step.ts`, `test/unit/execution-activities.test.ts` (already drives `generateStep` with faked custody), `README.md`. A comment in `test/unit/writer.test.ts` at the manifest list pointing to T01's tool list. Read `create-activities.ts` (the returned wrapper), `generate-step.ts::generateStep`, CHANGE "Spans".

1. In `types.ts` declare `ActivityTrace`, field for field the record in T01 step 1. Export it from `index.ts`. Add `traceActivity?: (trace: ActivityTrace) => void` to the Activity dependencies.
2. `trace.ts`: one function from activity name, input, result or thrown failure, and times to `ActivityTrace | undefined`, following CHANGE "Spans". `undefined` for `recordNotInvoked` and an idle reconcile. `attemptId` from input; `step` from `request.stepId` or `stepId` (`:s<n>`); `try` from input, or from the `recoverStep` result; `toolName` from `input.call.toolName`.
3. In the wrapper, make one mutable `details` object per execution, pass it as an optional second argument to the implementation, and merge it into the trace. Emit next to `report`, inside its own `try/catch`. Return values, thrown failures and `report` records stay unchanged.
4. `GenerateStepContext` gets `observeStep?: (facts) => void`; `generateStep` passes `(facts) => Object.assign(details, facts)`. It is plain assignment: a throw inside `settleAttempt` would mark the step unacknowledged.
5. Call it: after `purposePolicyForStep` with `modelName`, `transport`; in `settleAttempt` when `!seen.sent` with `dispatch: seen.authorized ? 'unknown' : 'not_sent'`; on the sent path first with `dispatch: 'sent'`; after `settleStep` with `settlement` (`unacknowledged`, `refused`, or `financialDisposition`), token counts from `evidence.measurements`, and `costUsd` from `evidence.amountLexeme` only when `compatible`.

Test: `pnpm exec turbo run build --filter='@offscreen/story-play^...'` then `pnpm --filter @offscreen/story-play test`. Cases: a normal step, a refused-before-send step, a thrown tool. Negative: a throwing `traceActivity` changes nothing; no input, result or error text appears in a trace.
Stop: permit, reservation, settlement or retry behavior would have to change. Receipt: diff, test result.

## T03 | Worker connects the two | PLANNER-READY, after T01 and T02

DEPTH=PATCH. May write `apps/worker/src/config/env.schema.ts`, `src/roles/story-play.ts`, `src/host.ts`, `test/start.test.mjs`, `test/host.test.mjs`, `README.md`. Must not write `main.ts` or `transports/temporal.ts`.

1. Schema: optional `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`, plain strings, no rule that can refuse startup.
2. In `createStoryPlayRole`: `startAgentTracing({ deployment: config.OFFSCREEN_DEPLOYMENT, endpoint, apiKey, modelNames: [route.modelId], onDiagnostic: (code) => log(code) })`. Pass `traceActivity: (trace) => tracing.record(trace)` to `createActivities` only when it started. `await tracing?.shutdown()` first in `close()`, which runs after the Worker has drained.
3. Add the three diagnostic codes to `ROLE_DIAGNOSTICS`.
4. README: the two variables, what is recorded, that spans can be lost.

Test: `pnpm exec turbo run test --filter=@offscreen/worker`. Cases: absent and malformed values still start; the codes are logged as written. The wiring itself is a source check; behavior is proved in OBS-06.
Stop: shutdown could block draining or settlement. Receipt: diff, test result.

## T04 | Launcher supplies the endpoint and key | PLANNER-READY, after OBS-01 and T03 join

DEPTH=PATCH. May write `infra/development/config.mjs`, `config.test.mjs`, `launcher.test.mjs`, `scripts/dev-actions.sh`, `.gitignore` only if `.env.phoenix.ingest` is not already ignored, `docs/runbooks/development-observability.md`, `infra/development/README.md`. Read `config.mjs::emit`, `readPrivateNamed`, `readRole`; `dev-actions.sh::run_worker`, `observability_projection`, `phoenix_state`, `load_role`; `launcher.test.mjs::withPlayWorker`.

1. `.env.phoenix.ingest`: written by the operator, mode 0600, exactly one key `PHOENIX_API_KEY`.
2. `config.mjs`: `emit agentTracing` reads that file with `readPrivateNamed` and the port with `readRole(root, 'phoenixPorts')`, and emits exactly `AGENT_TRACING_ENDPOINT=http://127.0.0.1:<PHOENIX_PORT>/v1/traces` and `AGENT_TRACING_API_KEY`. The `worker` role does not carry them.
3. `dev-actions.sh`: `agent_tracing_ready` returns false silently when the file is absent (a dangling link counts as present). Otherwise, in one child with output discarded and one overall `timeout` (the shape `observability_capture` uses, because `timeout` cannot run a shell function), `phoenix_state` must print the five fields `present running <health> running <health>` and `load_role agentTracing` must succeed. The bounds inside `phoenix_state` are per command and do not replace this one. If not, print one fixed line, `dev: agent tracing is off (Phoenix is not running or its configuration is invalid); starting without it`, and return false. Nothing from the check is exported into the caller, and no refusal inside it stops the Worker.
4. `run_worker` calls it before `load_role worker`, so the Docker calls never see the Worker's secrets, and runs `load_role agentTracing` only just before `exec`, only when it returned true. No other action asks for the role.

The ownership check matters: otherwise whatever listens on that port receives the key.

Test: `node --test infra/development/config.test.mjs infra/development/launcher.test.mjs`. Cases: no file means no Phoenix Docker call and no new variable; owned running pair gives the Worker exactly the two variables; stopped, foreign or half pair, a hung Docker, wrong mode and extra key each start the Worker without them and print the line. Negative: the key never appears in stdout, stderr, a Docker argument or the API's or Web's environment.

Runbook steps: `phoenix up`; sign in as `admin@localhost` with the initial password; set a new password when asked (Phoenix marks the initial one for reset); create a system API key in Settings; save it as `PHOENIX_API_KEY=…` in `.env.phoenix.ingest` with `chmod 600`; restart `pnpm dev`. Stop or restart of Phoenix loses the key, so repeat.

The Worker's environment contains neither `OTEL_EXPORTER_OTLP_HEADERS` nor `OTEL_EXPORTER_OTLP_TRACES_HEADERS`, even when the caller's shell sets them.

Stop: `phoenix_state`'s output differs from step 3 after the OBS-01 confirmation. Receipt: diff, test result.

## T05 | Synthetic connected tree | PLANNER-READY, after OBS-02 joins

DEPTH=PATCH. A test, never part of application startup. May write `packages/domain/story-play/test/integration/durable/traced-tree.integration.ts` (new), `packages/domain/story-play/package.json` (development dependencies and one script), `pnpm-lock.yaml`. Read `test/integration/durable/setup.ts`, the first case of `attempt.integration.ts`, [SOURCE-MAP](SOURCE-MAP.md#temporal-plugin-1240) and `packages/ai/models/test/integration/step-invoker-tracing.test.ts`.

Development dependencies, at the pins already locked or in the source map: `@temporalio/interceptors-opentelemetry-v2@1.24.0`, `@ai-sdk/otel@1.0.183`, `@arizeai/openinference-vercel@3.3.7`, `@opentelemetry/api@1.9.1`, `core`, `context-async-hooks` and `sdk-trace-base` at 2.12.1, `@opentelemetry/exporter-trace-otlp-proto@0.223.1`. No product source changes.

1. In this file only (its own process): register `AsyncLocalStorageContextManager` and `W3CTraceContextPropagator` globally, one `BasicTracerProvider` with an in-memory exporter, and the AI SDK integration on its tracer with `providerMetadata: false`.
2. Give the same `OpenTelemetryPlugin` to the Client and the Worker, then run the funded opening of `attempt.integration.ts` with the scripted transport and synthetic content.
3. When both `OBS_FIXTURE_ENDPOINT` and `OBS_FIXTURE_API_KEY` are set, also export to that disposable Phoenix. The endpoint must be `http://127.0.0.1:<port>/v1/traces`; anything else fails the test before a span is made. Never point it at a Phoenix that holds ordinary application traces. Absent, the test needs no Phoenix. Reading it back in the Phoenix UI is OBS-06.

**Isolation.** Provider-free: the transport is the test's `script`, with no provider key or network model call. Synthetic story content in the disposable database only. This registration records inputs and outputs, so nothing from a real story or host may enter it.

**Reasoning stays out.** The test's scripted completion contains no reasoning field; that is the exclusion here, because the ordinary step invoker gives a test no place to add OBS-02's `dropReasoningMiddleware`. Do not add reasoning to this fixture. A case that needs reasoning belongs in the Models test that has the filter.

4. Script `test:traced-tree`: `tsc -p tsconfig.test.json && node --test build/test/integration/durable/traced-tree.integration.js`, with `DB_TEST_ADMIN_URL` and `TEMPORAL_CLI` as for the other durable tests.

Assert: the attempt publishes; every span from workflow start through the Activities and model steps has one trace id; every parent id is a span that was recorded; the model span sits under its `generateStep` Activity span; no exported span has a reasoning part or `reasoning` attribute. Negative: without the plugin on the Worker the one-trace assertion fails (run once while building and note it in the receipt).

Stop: a peer conflict from the interceptor package, a change to Story Play or Worker source would be needed, or the tree is not connected. Receipt: actual pins, test result.
