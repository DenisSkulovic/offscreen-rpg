# @offscreen/observability

Shared application observability for Node processes: a native Pino logger, one OpenTelemetry Node SDK and a separate, default-off agent metadata tracer. API, Web and Worker compose it; operations own what they log and measure. Its [requirements](#requirements) come first; the rest of this page is the source map and known gaps. Platform guarantees shared with the Collector, dashboards and Phoenix are in the [platform requirements](../../../docs/technical/platform/observability-native-infrastructure.md#requirements).

## Requirements

### Purpose

Give every Node application process one way to write local structured logs and, when enabled, to export logs, runtime metrics, database diagnostics and admitted spans to the common observability architecture, without letting telemetry affect what the application does. Consumers: `apps/api`, `apps/web`, `apps/worker`.

### Required behavior

- **Local logs.** `createLogger` gives a process structured JSON logs on stdout that are useful with central export off.
- **One SDK per process, off by default.** `startTelemetry` starts nothing unless explicitly enabled. Enabled, it exports logs with trace correlation, Node runtime metrics and, only when the caller asks, spans. An enabled but invalid configuration refuses at startup, naming variables or the fault, never values. `readTelemetryConfig` reads the standard variables and refuses the same way.
- **Caller-owned span admission.** With an admission function, a finished span is exported only if the function returns `true`; a span it rejects or throws on is dropped before the export queue.
- **Database diagnostics.** On request, query durations from the native `pg` instrumentation (no `pg` spans) and the native pool's own counts per named pool. Database failure metrics are required too (not built; [known gaps](#known-gaps)).
- **Agent metadata tracer.** `startAgentTracing` starts a provider separate from the process SDK, only in the `development-poc` deployment with a valid loopback endpoint and key, and records one metadata span per story Activity from plain fields ([agent observability](../../../docs/technical/platform/observability-native-infrastructure.md#agent-observability)). An invalid partial configuration reports a fixed diagnostic and tracing stays off.
- **Shutdown.** `shutdown()` of either provider is idempotent and its failure never fails the caller.

### Invariants

- **Telemetry never changes the application.** Export failure, collector or Phoenix outage, queue overflow, a blocked or failed stdout and a span rejection never throw into, delay without bound, retry or alter business code, execution or settlement.
- **No content.** Logs and exported telemetry carry static messages and small bounded typed fields only: never raw requests, headers, paths, queries, payloads, prompts, model output, SQL text or parameters, credentials, or user or tenant identifiers. Log privacy is a caller rule; span privacy is enforced by admission.
- **Explicit identity.** The resource is the explicit service name, a new per-start `service.instance.id` and the optional deployment name; no detected host, process or environment attributes.
- **The agent tracer is not global and not content-capable.** It is never registered as the global provider, never changes the process SDK, and admits by closed default deny: only its fixed span names, attribute keys with typed bounded values, resource and scope. A span with anything else is dropped whole, never trimmed and exported. A rejected span reaches neither exporter nor logger. `record` never throws. Startup refuses ambient OTLP header variables that would add credentials to its exporter.

### Bounds

Selected policy, not contractual limits; change with evidence through this package:

| Value | Policy |
| --- | --- |
| Process SDK batching (logs, spans) | queue 512, batch 128, export timeout 3000 ms |
| Metric export interval | 15 s; runtime monitoring precision 5 s |
| Unsent stdout log data | 64 KiB, then lines are dropped |
| Agent tracer batching | queue 128, batch 16 |

Process SDK default span sample ratio 0.1; the API passes 1 in `development`.

### Best effort

Export is attempted through bounded native queues and timeouts. Overflow, timeout and outage lose telemetry and nothing else: no retry, persistence, flush guarantee or delivery claim. The agent tracer's rejected-span count is a local diagnostic, not a measure of export loss or trace coverage.

### Not required

- What each producer logs, measures and traces, and what the Collector admits: the producers and the [platform contract](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07).
- Content capture of any kind in ordinary runtime. Synthetic-content inspection runs in isolated test fixtures, not through this package's runtime exports.
- Being an authoritative record, and platform-wide guarantees such as signal coverage, trust and erasure: the [platform requirements](../../../docs/technical/platform/observability-native-infrastructure.md#invariants).

## Source map

- `createLogger({ serviceName, level })` returns a native Pino `Logger`. Output goes to a write-only stdout destination that drops lines when stdout fails or backs up past 64 KiB; there is no retry, queue or flush.
- `startTelemetry({ serviceName, endpoint, enabled, traces, sampleRatio, admitSpan, postgres, deployment })` from `@offscreen/observability/startup` starts the SDK: Pino log correlation and export, Node runtime metrics (15 s), and optional spans. Export is **off unless `enabled: true`**. An enabled but invalid configuration throws without echoing values. A collector outage is best-effort loss and never an application failure. `shutdown()` is idempotent. With `admitSpan`, a span it does not return `true` for, or throws on, is dropped before the export queue.
- With `postgres: true`, which API and Worker set in `development`, `pg` query durations are recorded by `@opentelemetry/instrumentation-pg` with the database system as the only attribute, no `pg` spans and no pool metrics of its own (`src/postgres-metrics.ts`). It does not say whether a query failed. `startTelemetry` must run before `pg` is loaded. Its test needs the same disposable PostgreSQL as the pool test.
- `withPoolMetrics(database, name)` from `@offscreen/observability/pool-metrics` reports the native `pg` pool at `database.db.$client` until `close`, which it also passes on. `name` is `runtime` or `admin`. It reads the pool's own counts at each export: no SQL, no query instrumentation. Call it after `startTelemetry`. The SDK keeps exporting the last value of a series it has seen, so a process that closes a pool and lives on still shows it. No pool does that today; replacing a pool or closing one in a surviving process is when this must be corrected. What is exported is in the [platform contract](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07). Its connection test needs a disposable PostgreSQL: `DB_TEST_ADMIN_URL=… pnpm test:integration`.
- `readTelemetryConfig(env)` from `@offscreen/observability/config` reads `LOG_LEVEL`, `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` and `DEPLOYMENT_ENVIRONMENT` for API and Worker. A refusal names variables only.
- Call `startTelemetry` before the first import of Pino or a framework. Web and Worker keep `traces: false`. The API traces only in the `development` deployment, with `sampleRatio: 1`, and admits only its [request and operation spans](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07).

Log source privacy is a caller rule: static messages and small bounded primitive fields only. Never raw requests, headers, paths, queries, payloads, prompts, SQL, user or tenant identifiers.

Retained lab transport is plaintext OTLP/gRPC on its trusted network. The [ratified D1 native-host target](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) selects checkout-exclusive OTLP/gRPC mutual TLS using native exporter certificate-file settings, explicit UUID resource identity, no auto resource detection and 3000 ms exporter timeout. The SDK source sets the identity (`service.instance.id`, new per start), disables detection and passes the timeout to each exporter; mutual TLS trust and the real application lifecycle are not yet qualified. Central collection is optional; no app dependency or release enablement. The API request and operation spans are the only application spans enabled; D2 owns any further trace admission.

`@offscreen/runtime-logging` was retired when API moved here (API-D01 O1-01).

## Agent metadata tracing (`@offscreen/observability/agent-tracing`)

`startAgentTracing` is a separate, default-off `BasicTracerProvider` for bounded story metadata spans. It only starts when `deployment` is `development-poc` and both a valid loopback `http://127.0.0.1:<port>/v1/traces` endpoint and API key are present; otherwise it returns `undefined` (invalid partial configuration reports `agent_tracing_config_invalid` without echoing values). Export uses an explicit `Authorization: Bearer <apiKey>` header on the native OTLP/HTTP proto exporter. A drop-only `isAdmittedSpan` check runs synchronously on every finished span before `BatchSpanProcessor` (queue 128, batch 16). Admission is default-deny for span names (one fixed name-to–OpenInference-kind map), allowed attribute keys (switch-validated), resource fields, and instrumentation scope surfaces that OTLP would serialize (name, empty version/schemaUrl, no scope attributes, zero scope dropped-attribute count, no extra scope fields). Trace and span IDs use the API’s `isSpanContextValid`; trace flags, remote parent and nonempty trace state are checked explicitly. Policy throws count as rejects with the same one-time `agent_tracing_span_rejected` diagnostic; exporter/queue failures never reach callers. Rejected spans are counted locally and are not authoritative for end-to-end trace coverage. Native batch export loss or queue overflow is best-effort loss only, distinct from admission rejects, and is not a measured SLO. Host shutdown is idempotent; export hang or collector outage must not fail application code. Native resource proof on exported payloads is deferred to OBS-06. The endpoint and key come only from the options. The native exporter also reads `OTEL_EXPORTER_OTLP_*` variables from the process: header variables are refused at startup (below), while certificate and endpoint variables are not, because the Grafana group may legitimately give the same Worker its own exporter certificate settings. The explicit `http://` endpoint and Authorization header were observed to win over them with exporter 0.223.1 and unusable certificate files; joint Phoenix and Grafana behavior is qualified in OBS-06.

When tracing is active, `AgentTracing.record` admits one finished root span from a plain `AgentSpanRecord`: `span` (a fixed `story.*` name), `startedAtMs`, `endedAtMs`, `outcome`, `failed`, and optional `attemptId`, `step`, `try`, `toolName`, `holdReason`, `modelName`, `transport`, `dispatch`, `settlement`, `inputTokens`, `outputTokens`, and `costUsd`. The helper maps those fields to the same attribute keys admission already validates (`session.id` and `offscreen.attempt_id` from `attemptId`; `tool.name`; `llm.model_name` only when listed in `modelNames`; `offscreen.transport`; `offscreen.dispatch`; `offscreen.settlement`; `offscreen.hold_reason`; `llm.token_count.prompt` / `llm.token_count.completion`; `offscreen.cost_usd` as a decimal string, never a number). Generation-only attributes apply only on `story.generate`; `offscreen.cost_usd` is emitted only with `offscreen.settlement=compatible`; `session.id` and `offscreen.attempt_id` appear together with the same value or not at all. On `story.generate`, `record` derives `offscreen.coverage` (`partial` when dispatch is `unknown`, settlement is `unacknowledged`, or dispatch is `sent` without settlement; otherwise `observed`). Invalid optional values are omitted so the span can still export; invalid span names, outcomes, or attributes set any other way still drop the whole span. `failed: true` sets `ERROR` status with no message. `record` never throws.

`startAgentTracing` accepts optional `modelNames` for `llm.model_name` admission. Before constructing the exporter, a non-empty process `OTEL_EXPORTER_OTLP_HEADERS` or `OTEL_EXPORTER_OTLP_TRACES_HEADERS` refuses startup with `agent_tracing_config_invalid` (the Worker must not pass those through).

## Known gaps

- **Database failure metrics** are required and not built (owner, 2026-12-09): failed statements inside transactions and on held connections, errors without a code, and connections refused or never acquired. See [open work](../../../work/open/grafana-observability/implementation/EPIC.md).
- Mutual TLS trust and the real application lifecycle are not qualified (GRAF-D01-04 G1).
- Effective queue, drop, byte and headroom behavior of both providers is not measured (M01; OBS-06 and GRAF-D01-04 G4).
- Agent tracer resource and export proof on real Phoenix is NOT RUN (OBS-06).
