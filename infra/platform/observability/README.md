# Observability platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The telemetry backends: the optional checkout-local development group (Collector, Prometheus, Loki, Tempo, Grafana) and the observability stack of the release environment. Development operation: [development observability guide](../../../docs/guides/development-observability.md); release operation: [observability runbook](../../../docs/runbooks/kubernetes/observability.md). The application SDK is [`@offscreen/observability`](../../../packages/foundation/observability/README.md).

## Source map

| Path | Holds |
| --- | --- |
| `dev/`, `dashboards/shared/` | Development group configuration (Collector admission, backends, provisioning) and the shared dashboards; the group is defined in the root `compose.observability.yaml` and launched through [infra/development](../../development/README.md) |
| `values/` | Base values of the five release charts |
| `locks/charts.yaml`, `locks/images.tsv` | Chart pins and image digests |
| `vendor/` | The pinned chart archives |
| `expected-inventory.json` | The frozen inventory of the release render |
| `artifacts.mjs`, `artifact-history.mjs` | Release descriptors shared by render and install |
| `identity.mjs`, `custody.mjs`, `forward.mjs`, `exec-owned.py` | Target identity, lock and pending fence, owned child processes |
| `install.mjs`, `inventory.mjs`, `readiness.mjs`, `receipt.mjs` | Release install, structural inventory, readiness and the ensure receipt |
| `tests/` | Source tests |
