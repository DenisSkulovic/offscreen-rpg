# @offscreen/observability

Shared application observability for Node processes: a native Pino logger and one OpenTelemetry Node SDK. API, Web and a future Worker compose it; operations own what they log and measure.

- `createLogger({ serviceName, level })` returns a native Pino `Logger`. Output goes to a write-only stdout destination that drops lines when stdout fails or backs up past 64 KiB; there is no retry, queue or flush.
- `startTelemetry({ serviceName, endpoint, enabled, traces, sampleRatio, deployment })` from `@offscreen/observability/startup` starts the SDK: Pino log correlation and export, Node runtime metrics (15 s), and optional spans. Export is **off unless `enabled: true`**. An enabled but invalid configuration throws without echoing values. A collector outage is best-effort loss and never an application failure. `shutdown()` is idempotent.
- Call `startTelemetry` before the first import of Pino or a framework. Web keeps `traces: false`.

Log source privacy is a caller rule: static messages and small bounded primitive fields only. Never raw requests, headers, paths, queries, payloads, prompts, SQL, user or tenant identifiers.

Transport is plaintext OTLP/gRPC on the trusted local lab network. Central collection is separately activated by infrastructure; this package does not require it.

`@offscreen/runtime-logging` was retired when API moved here (API-D01 O1-01).
