# OBS-03 | task queue

Base `d4f3271df`; recheck source at dispatch. PROPOSED; selected task: none. Contract [CHANGE](CHANGE.md), facts [SOURCE-MAP](SOURCE-MAP.md). T01 → T02 → T03 → T04. T01 and T02 may be built side by side; T02 only needs T01 to type-check the join in T03. T05 is separate. No new dependency in T01–T04.

## T01 | Write admitted spans from a plain record | PLANNER-READY, after OBS-02 T01–T02 join

DEPTH=PATCH. May write `packages/foundation/observability/src/agent-tracing.ts`, `test/unit/agent-tracing.test.mjs`, `README.md`. Read the first two and CHANGE "Spans".

1. Export `AgentSpanRecord`: `span` (the existing `story.*` names), `startedAtMs`, `endedAtMs`, `outcome`, `failed: boolean`, and optional `attemptId`, `step`, `try`, `toolName`, `holdReason`, `modelName`, `transport`, `dispatch`, `settlement`, `inputTokens`, `outputTokens`, `costUsd`.
2. Add `record(record: AgentSpanRecord): void` to `AgentTracing`. It calls `tracer.startSpan(name, { root: true, startTime: startedAtMs })`, sets attributes, sets status `ERROR` with no message when `failed`, then `end(endedAtMs)`. It never throws.
3. Add option `modelNames?: readonly string[]`.
4. Extend the admission list: `session.id` and `offscreen.attempt_id` (same UUID); `tool.name` from `read_file, write_file, edit_file, list_files, delete, move_file, list_changes, discard_change, grep, search_documents, document_history, submit_proposal, skill, skill_read`; `llm.model_name` from `modelNames`; `offscreen.transport` `scripted|live`; `offscreen.dispatch` `not_sent|sent|unknown`; `offscreen.settlement` `compatible|held|unresolved|refused|unacknowledged`; `offscreen.hold_reason` `unsettled_attempt|open_incident|finance_not_cleared|unresolved_tool_effect`; `offscreen.cost_usd` matching `^(0|[1-9]\d{0,8})(\.\d{1,18})?$`.
5. Rename `offscreen.input_tokens` and `offscreen.output_tokens` to `llm.token_count.prompt` and `llm.token_count.completion`; remove the old keys.
6. `record` leaves out an optional value that is not on the list, so an unknown tool name loses the name, not the span. Admission still drops a whole span that carries a bad value by any other route.
7. `offscreen.coverage`, only on `story.generate`: `observed` when `dispatch` is `not_sent`, or `sent` with a `settlement`; otherwise `partial`.

Test: `pnpm --filter @offscreen/observability build` then `pnpm --filter @offscreen/observability test`, using the existing loopback collector. Negative: a sentinel as tool name, model name, cost and hold reason never reaches the collector.
Stop: OBS-02's joined API differs from [SOURCE-MAP](SOURCE-MAP.md#tracer-api). Receipt: diff, test result.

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

## T04 | Launcher supplies the endpoint and key | PLANNER-BLOCKED (OBS-01 T03 not built)

Settled: a new private file `.env.phoenix.ingest` (mode 0600) holding only `PHOENIX_API_KEY`, written by the operator; `config.mjs` emits a new role from it with `AGENT_TRACING_ENDPOINT=http://127.0.0.1:<PHOENIX_PORT>/v1/traces` and `AGENT_TRACING_API_KEY`. Only `run_worker` asks for it, in a subshell, and exports it just before `exec`. The `worker` role itself does not carry it. No file: do nothing. Invalid file, or Phoenix not owned and running: print one fixed line and start without tracing. The ownership check matters: otherwise whatever listens on that port receives the key.

Blocked: the ownership check comes from OBS-01 T03 (both members, Phoenix and HAProxy, owned and running), which is not built, so its function cannot be named. Then write the exact function, tests (`node --test infra/development/config.test.mjs infra/development/launcher.test.mjs`) and the runbook steps for creating the key.

## T05 | Synthetic connected tree | PLANNER-BLOCKED

A fixture entry, never part of application startup, that runs a scripted durable attempt with `OpenTelemetryPlugin` on the client and Worker and synthetic content, against its own disposable Phoenix. `@temporalio/interceptors-opentelemetry-v2@1.24.0` would be a development dependency only. Facts: [SOURCE-MAP](SOURCE-MAP.md#temporal-plugin-1240).

Blocked: OBS-02 T03 (reasoning exclusion, correction awaiting confirmation), the fixture Phoenix, the fixture's location and write list, and whether it is built here or inside OBS-06.
