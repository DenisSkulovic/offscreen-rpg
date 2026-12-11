# Workloads

The Helm chart that deploys the Web and API applications and the migration Job to the release environment ([`chart/`](chart/)); its source tests run with `pnpm workload:check`.

## Requirements

### Purpose

Deploy the Web and API applications on the release environment, with an explicit migration step, from immutable images built by [infra/images](../images/README.md#requirements).

### Required behavior

- **Bounded, safe workloads.** Each application runs with health probes, resource bounds and nonroot execution, and drains gracefully on shutdown. Health is internal.
- **One route.** API paths go to the API and everything else to Web. The edge does not rewrite API paths; the API admits its own endpoints and methods.
- **Health paths are not routed.** The route sends no `/healthz` path to either application; only the kubelet reaches the probes. (not built: the `/` rule sends `/healthz/*` to Web)
- **Trace context comes only from the applications.** The route removes `traceparent`, `tracestate` and `baggage` from every request it forwards, so a browser cannot set the trace an application request joins ([Web WEB-41](../../apps/web/REQUIREMENTS.md), [API request telemetry](../../apps/api/REQUIREMENTS.md#required-behavior)). (not built)
- **Removed from routing before stopping.** Each application pod is taken out of routing before its process receives `SIGTERM`: a 5 s pre-stop delay, longer than endpoint propagation, inside a 30 s termination grace period; the grace period counts the delay, so the application's own drain deadline (Web: 20 s) fits in what remains ([Web shutdown](../../apps/web/REQUIREMENTS.md)). (not built)
- **Explicit migration step.** The migration Job runs from the same immutable API image, is rendered separately and is created before the application upgrade; the application release excludes it ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)).
- **The chart is the render authority.** Rendering is not a second deployment controller. Image references, namespaces, selectors, service accounts, ports, resource limits and migration ordering stay consistent across the chart's inputs.

### Invariants

- Removing a template from the chart is not authorization to delete the resources it already created.
- Application identities that the chart no longer deploys are not reintroduced as workloads without an explicit design decision.

### Not required

- A Worker workload: there is none until a real Worker workload exists ([Worker](../../apps/worker/README.md)).
