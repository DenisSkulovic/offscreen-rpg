# OBS-D01 | consumer expectations from API-D01

**Author:** ChatGPT, API-D01 design lead. **Date:** 2026-12-03. **Evidence baseline:** `c645866b12d8459ee14f837e81715f9e55903532`. **Standing:** proposed consumer input, not a ratified counterpart contract or construction commission. The receiving designer owns implementation, package layout and library selection; record accepted, modified or rejected expectations with reasons in its own dossier. [API-D01](../api-app-foundation/README.md).


## API needs

- One process-scoped standard logging/tracing/metrics setup, initialized once before instrumented imports where required; consistent resource identity (`game-api`, deployment environment, instance identity). API config selects enablement and passes deployment values; no app-specific exporter/transport implementation. Provide either directly usable mainstream SDK facilities or a minimal reusable binding, not a new logger/meter/tracer abstraction hierarchy.
- Structured startup/fatal/request/shutdown logging with sanitized errors and request/trace correlation; a way to connect Nest's logger without logging secrets or duplicate request events. Native HTTP/Express instrumentation should cover early rejects and 404, plus normalized route templates when resolved. Avoid raw URLs/query strings, payloads, headers, cookies, tokens, user IDs as labels, prompt content, and arbitrary exception messages/stack exports. Error and log policy is reusable; API owns route mapping and the local Nest adapter.
- HTTP count, duration and in-flight observations, process RSS/heap/event-loop signals, readiness and shutdown outcome; DB package owns its own pool/admission/transaction signals. Use bounded cardinality, distinguish absence from zero. Trace context uses standard propagation across HTTP and later Temporal; no user-supplied correlation is authority. Avoid duplicate counting between middleware and auto-instrumentation.
- Standard configuration and deadline-bound flush/shutdown; no exporter required for local/provider-free execution. A collector outage cannot block requests, startup or liveness, grow queues without limit or prevent termination. Invalid telemetry config must be detected rather than silently misrepresenting enrollment. Document intentional best-effort loss.

## API owns versus consumes

API owns Nest logger binding, HTTP routing context, HTTP exception/status mapping, health endpoint semantics and shutdown phase ordering. OBS owns common SDK setup, context/log correlation, redaction, exporters and their lifecycle. Infra owns collection admission, dashboards, retention and network policies. Do not introduce a mandatory `@offscreen/observability` import before the package owner selects an actual public surface. No custom API OTel SDK bootstrap in parallel; runtime foundation may use existing safe logging temporarily, with full telemetry milestone dependency-gated.

## Acceptance request

Provide selected package/export paths, initialization order, configuration and resource names, safe log interface or SDK usage, metric naming/attributes, trace propagation, disabled/test setup, shutdown contract and actual collection prerequisites. Prove a normal and early rejected HTTP request with log/trace correlation; backend down/disabled with bounded queue and successful HTTP/liveness; no sensitive data in emitted or collected signals; shutdown within configured budget. Cross-check at least one Worker or Web server consumer to avoid Nest-only abstractions. Current base collector's synthetic filter and existing stderr-only app logger must be reconciled, not bypassed.
