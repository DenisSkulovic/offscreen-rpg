# @offscreen/observability

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Shared application observability for Node processes: a Pino logger, one OpenTelemetry Node SDK per process, database pool and query metrics, and a separate, default-off metadata tracer for the Storyteller's agent traces. API, Web and Worker compose it; each application owns what it logs, measures and traces.

## Source map

| Export | Module | Holds |
| --- | --- | --- |
| `.` | `src/index.ts` | `createLogger`: Pino with `service`, level names and ISO time, writing to a stdout destination that drops lines instead of waiting |
| `./config` | `src/config.ts` | `readTelemetryConfig(env)`: `LOG_LEVEL`, `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `DEPLOYMENT_ENVIRONMENT` |
| `./startup` | `src/startup.ts`, `src/postgres-metrics.ts` | `startTelemetry`: the native `NodeSDK` with OTLP/gRPC exporters for logs, metrics and admitted spans; Pino and runtime instrumentation; with `postgres: true`, the `pg` instrumentation reduced by views to one duration histogram and no spans |
| `./pool-metrics` | `src/pool-metrics.ts` | `withPoolMetrics`: observable gauges read from the `pg` pool's own counts at each export |
| `./agent-tracing` | `src/agent-tracing.ts` | `startAgentTracing`: a private `BasicTracerProvider` with an OTLP/HTTP protobuf exporter and bearer key; `record` validates against the caller's vocabulary and builds the span itself |
| — | `src/shutdown.ts` | The shutdown bound shared by both providers |

## Using it

- Call `startTelemetry` before the first import of Pino or a framework: it registers the ESM import hook that makes Pino instrumentation work (`esmHook: false` skips it for a bundled host that does not log through Pino from ESM, such as Next standalone).
- With `traces: true`, `admitSpan` drops spans before export and `spanAttributes` exports only the listed attribute keys, without events or status descriptions: a host whose framework emits its own spans (Web, with Next's) uses both. `fetch: true` adds a client span per `fetch`, carrying its trace context; its own metric is dropped.
- `withPoolMetrics(database, name)` takes what `@offscreen/db`'s `createDatabase` returns; call it after `startTelemetry`. The SDK keeps exporting the last value of a series it has seen, so a process that closes a pool and lives on still shows that pool's last counts.
- `startAgentTracing` takes the Storyteller vocabulary from `@offscreen/story-play/activities` (`storyTraceVocabulary`); the Worker decides when to start it and supplies the endpoint and key.

## Tests

- `pnpm test:unit --filter=@offscreen/observability`: the specification tests, offline, over `dist/`. Each file runs in its own process because telemetry is process-global; export tests read the bytes a fake OTLP endpoint receives (`test/otlp-receivers.mjs`).
- `pnpm test:integration --filter=@offscreen/observability`: needs one disposable PostgreSQL in `DB_TEST_ADMIN_URL`.

## Known gaps

- Database failure metrics (OBS-16, OBS-17) are not built. `@opentelemetry/instrumentation-pg` 0.79.1 records `error.type` but needs the OpenTelemetry API 1.10 line; refused or never-acquired connections have no demonstrated mechanism.
- Telemetry's overhead on the application is not measured.
