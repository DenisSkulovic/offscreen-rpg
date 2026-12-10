# Workloads

The Helm chart that deploys the Web and API applications and the migration Job to the release environment ([`chart/`](chart/)); its source tests run with `pnpm workload:check`.

## Requirements

### Purpose

Deploy the Web and API applications on the release environment, with an explicit migration step, from immutable images built by [infra/images](../images/README.md#requirements).

### Required behavior

- **Bounded, safe workloads.** Each application runs with health probes, resource bounds and nonroot execution, and drains gracefully on shutdown. Health is internal.
- **One route.** API paths go to the API and everything else to Web. The edge does not rewrite API paths; the API admits its own endpoints and methods.
- **Explicit migration step.** The migration Job runs from the same immutable API image, is rendered separately and is created before the application upgrade; the application release excludes it ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)).
- **The chart is the render authority.** Rendering is not a second deployment controller. Image references, namespaces, selectors, service accounts, ports, resource limits and migration ordering stay consistent across the chart's inputs.

### Invariants

- Removing a template from the chart is not authorization to delete the resources it already created.
- Application identities that the chart no longer deploys are not reintroduced as workloads without an explicit design decision.

### Not required

- A Worker workload: there is none until a real Worker workload exists ([Worker](../../apps/worker/README.md)).
