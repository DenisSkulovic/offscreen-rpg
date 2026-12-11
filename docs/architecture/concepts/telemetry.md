# Telemetry

**Type:** cross-cutting concept view. **Concern:** how does every process report what it did, without leaking story text?

**Requirements it satisfies:** [telemetry](../../system/observability-and-operability.md#telemetry) and [observability invariants](../../system/observability-and-operability.md#invariants); [no protected content in telemetry](../../system/privacy-and-data-lifecycle.md#invariants).

## How it works

- **One library.** Web, API and Worker compose [observability](../../../packages/foundation/observability/README.md): a Pino logger and one OpenTelemetry Node SDK exporting logs, traces and metrics over OTLP to a collector. Export is off unless configured.
- **Operations own their signals.** Each operation decides what it logs and measures. Story Play reports each activity's start and end with its outcome, as metadata only: no story text and no identifiers in activity records.
- **Agent traces are separate.** A separate, default-off tracer sends the Storyteller's agent traces to Phoenix, which keeps them out of the general telemetry backends.
- **Backends are replaceable.** The collector, Prometheus, Loki, Tempo and Grafana run beside the applications in development ([deployment](../deployment.md)); applications only know the OTLP endpoint.
