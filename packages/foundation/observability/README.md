# @offscreen/observability

Shared application observability for Node processes: a native Pino logger and one OpenTelemetry Node SDK. API, Web and Worker compose it; operations own what they log and measure.

- `createLogger({ serviceName, level })` returns a native Pino `Logger`. Output goes to a write-only stdout destination that drops lines when stdout fails or backs up past 64 KiB; there is no retry, queue or flush.
- `startTelemetry({ serviceName, endpoint, enabled, traces, sampleRatio, deployment })` from `@offscreen/observability/startup` starts the SDK: Pino log correlation and export, Node runtime metrics (15 s), and optional spans. Export is **off unless `enabled: true`**. An enabled but invalid configuration throws without echoing values. A collector outage is best-effort loss and never an application failure. `shutdown()` is idempotent.
- `readTelemetryConfig(env)` from `@offscreen/observability/config` reads `LOG_LEVEL`, `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` and `DEPLOYMENT_ENVIRONMENT` for API and Worker. A refusal names variables only.
- Call `startTelemetry` before the first import of Pino or a framework. Web keeps `traces: false`.

Log source privacy is a caller rule: static messages and small bounded primitive fields only. Never raw requests, headers, paths, queries, payloads, prompts, SQL, user or tenant identifiers.

Retained lab transport is plaintext OTLP/gRPC on its trusted network. The [ratified D1 native-host target](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) selects checkout-exclusive OTLP/gRPC mutual TLS using native exporter certificate-file settings, explicit UUID resource identity, no auto resource detection and 3000 ms exporter timeout. The SDK source sets the identity (`service.instance.id`, new per start), disables detection and passes the timeout to each exporter; mutual TLS trust and the real application lifecycle are not yet qualified. Central collection is optional; no app dependency or release enablement. D1 enables no app spans; D2 owns real trace admission.

`@offscreen/runtime-logging` was retired when API moved here (API-D01 O1-01).

## Agent metadata tracing (`@offscreen/observability/agent-tracing`)

`startAgentTracing` is a separate, default-off `BasicTracerProvider` for bounded story metadata spans. It only starts when `deployment` is `development-poc` and both a valid loopback `http://127.0.0.1:<port>/v1/traces` endpoint and API key are present; otherwise it returns `undefined` (invalid partial configuration reports `agent_tracing_config_invalid` without echoing values). A drop-only `isAdmittedSpan` check runs synchronously on every finished span before `BatchSpanProcessor` (queue 128, batch 16); rejected spans are counted locally and are not authoritative for end-to-end trace coverage. Native batch export loss or queue overflow is best-effort DEBUG diagnostics only, distinct from admission rejects, and is not a measured SLO. Host shutdown is idempotent; export hang or collector outage must not fail application code. Native resource proof on exported payloads is deferred to OBS-06. Open gap: the endpoint and key come only from the options, but the native exporter still reads `OTEL_EXPORTER_OTLP_*` header and certificate variables; the host that binds this tracer (OBS-03) must not pass them through.
