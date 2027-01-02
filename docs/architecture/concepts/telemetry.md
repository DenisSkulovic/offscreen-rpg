# Telemetry

**Type:** cross-cutting concept view. **Concern:** how does every process report what it did, without leaking story text?

**Requirements it satisfies:** [telemetry](../../system/observability-and-operability.md#telemetry) and [observability invariants](../../system/observability-and-operability.md#invariants); [no protected content in telemetry](../../system/privacy-and-data-lifecycle.md#invariants).

## How it works

- **One library.** Web, API and Worker compose [observability](../../../packages/foundation/observability/README.md): a Pino logger and one OpenTelemetry Node SDK exporting logs, traces and metrics over OTLP to a collector. Export is off unless configured.
- **Operations own their signals.** Each operation decides what it logs and measures, as content-free data. A Storyteller attempt is one span with its model-call and tool-call spans inside the Worker's unit trace, and one record when it ends; story and attempt ids are span attributes and log fields, never metric or index labels.
- **Agent traces go to Phoenix through a tracer of their own, in development only.** The Worker starts it when it is given an endpoint and a key ([WRK-54](../../../apps/worker/REQUIREMENTS.md#what-developers-see)), so the two sets of content rules cannot mix.
- **The trace of an attempt is made once, when the attempt ends.** Story Play builds it from the records that the work itself left, and gives it to its host ([SP-481](../../../packages/domain/story-play/REQUIREMENTS.md#the-trace-of-an-ended-attempt)). It is the attempt's first recording, so it is no imported trace.
- **Phoenix may hold the text of evaluation runs, and of no other run.** Their premise is invented and no participant is involved ([privacy](../../system/privacy-and-data-lifecycle.md#invariants), [why](../../decisions/0018-evaluation-text-in-phoenix.md)). Nothing of this is built.
- **Backends are replaceable.** The collector, Prometheus, Loki, Tempo and Grafana run beside the applications in development ([deployment](../deployment.md)); applications only know the OTLP endpoint.
