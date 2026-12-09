# @offscreen/observability

Shared application observability for Node processes: a native Pino logger and one OpenTelemetry Node SDK. API, Web and Worker compose it; operations own what they log and measure.

- `createLogger({ serviceName, level })` returns a native Pino `Logger`. Output goes to a write-only stdout destination that drops lines when stdout fails or backs up past 64 KiB; there is no retry, queue or flush.
- `startTelemetry({ serviceName, endpoint, enabled, traces, sampleRatio, admitSpan, deployment })` from `@offscreen/observability/startup` starts the SDK: Pino log correlation and export, Node runtime metrics (15 s), and optional spans. Export is **off unless `enabled: true`**. An enabled but invalid configuration throws without echoing values. A collector outage is best-effort loss and never an application failure. `shutdown()` is idempotent. With `admitSpan`, a span it does not return `true` for, or throws on, is dropped before the export queue.
- `readTelemetryConfig(env)` from `@offscreen/observability/config` reads `LOG_LEVEL`, `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` and `DEPLOYMENT_ENVIRONMENT` for API and Worker. A refusal names variables only.
- Call `startTelemetry` before the first import of Pino or a framework. Web and Worker keep `traces: false`. The API traces only in the `development` deployment, with `sampleRatio: 1`, and admits only its [request and operation spans](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07).

Log source privacy is a caller rule: static messages and small bounded primitive fields only. Never raw requests, headers, paths, queries, payloads, prompts, SQL, user or tenant identifiers.

Retained lab transport is plaintext OTLP/gRPC on its trusted network. The [ratified D1 native-host target](../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) selects checkout-exclusive OTLP/gRPC mutual TLS using native exporter certificate-file settings, explicit UUID resource identity, no auto resource detection and 3000 ms exporter timeout. The SDK source sets the identity (`service.instance.id`, new per start), disables detection and passes the timeout to each exporter; mutual TLS trust and the real application lifecycle are not yet qualified. Central collection is optional; no app dependency or release enablement. The API request and operation spans are the only application spans enabled; D2 owns any further trace admission.

`@offscreen/runtime-logging` was retired when API moved here (API-D01 O1-01).
