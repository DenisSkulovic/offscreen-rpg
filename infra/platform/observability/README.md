# Observability platform

Requirements: development group [dev/REQUIREMENTS.md](dev/REQUIREMENTS.md); its dashboards [dashboards/REQUIREMENTS.md](dashboards/REQUIREMENTS.md); Phoenix [phoenix/REQUIREMENTS.md](phoenix/REQUIREMENTS.md); the release stack's target set is [release observability](../../kubernetes/platform/observability/REQUIREMENTS.md), and conformance replaces its source here.

The telemetry backends: the optional checkout-local development group (Collector, Prometheus, Loki, Tempo, Grafana) and the cluster observability stack of the `release` profile (the release stack). Development operation: [development observability guide](../../../docs/guides/development-observability.md); release operation is [below](#operating). The application SDK is [`@offscreen/observability`](../../../packages/foundation/observability/README.md).

## Source map

| Path | Holds |
| --- | --- |
| `dashboards/` | The [source of the dashboards](dashboards/REQUIREMENTS.md) in `src/`, and in `shared/` the files generated from it, which Grafana loads. After a change of the source: `pnpm --filter @offscreen/infra-dashboards generate` |
| `dev/` | Development group configuration (Collector admission, backends, provisioning); the group is defined in the root `compose.observability.yaml` and launched through [infra/development](../../development/README.md); its release instance adds `compose.observability.release.yaml` and is launched through [infra/kind](../../kind/README.md) |
| `phoenix/haproxy.cfg` | The relay in front of Phoenix; the service is defined in the root `compose.phoenix.yaml` and launched through [infra/development](../../development/README.md) |
| `values/` | Base values of the five release charts |
| `locks/charts.yaml`, `locks/images.tsv` | Chart pins and image digests |
| `vendor/` | The pinned chart archives |
| `expected-inventory.json` | The frozen inventory of the release render |
| `artifacts.mjs`, `artifact-history.mjs` | Release descriptors shared by render and install |
| `identity.mjs`, `custody.mjs`, `forward.mjs`, `exec-owned.py` | Target identity, lock and pending fence, owned child processes |
| `install.mjs`, `inventory.mjs`, `readiness.mjs`, `receipt.mjs` | Release install, structural inventory, readiness and the ensure receipt |
| `tests/` | Release source tests; the development services are tested in [`infra/development/tests`](../../development/README.md) |

## Operating

The installer targets `offscreen-release` and namespace `offscreen-observability`. Create the cluster first ([clusters](../../clusters/README.md#create-check-and-delete-offscreen-release)). Run these commands from the repository root.

```bash
node infra/platform/observability/install.mjs plan release kind-offscreen-release
OFFSCREEN_OBSERVABILITY_ENSURE=authorized node infra/platform/observability/install.mjs ensure release kind-offscreen-release
node infra/platform/observability/install.mjs status release kind-offscreen-release
```

`plan` and `status` are read-only. `ensure` installs the five pinned Helm releases (`obs-prometheus`, `obs-loki`, `obs-tempo`, `obs-collector`, `obs-grafana`) only when they are absent, and does nothing when they exactly match. It never upgrades or repairs.

Render the manifests offline, and run the source checks:

```bash
node infra/platform/common/cli.mjs render observability release all --format yaml
pnpm exec vitest run infra/platform/observability/tests/*.{test,integration}.mjs
```
