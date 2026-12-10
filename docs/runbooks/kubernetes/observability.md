# Kubernetes observability

Selected **native platform** path for optional Prometheus, Loki, Tempo, OpenTelemetry Collector, and Grafana on the release Kind cluster. Daily development uses the [Compose observability group](../../guides/development-observability.md) instead. Canonical contract: [Native observability infrastructure](../../system/platform/observability-native-infrastructure.md). This is not the game, not Compose, and not [First hosted deployment](../../system/platform/deployment-and-compatibility.md#deployment-sequencing-and-database-compatibility). Application enrollment remains unselected. Release E1 live mutation and certification remain separately gated.

The workstation Python observer in `infra/monitoring/` is separate. [Workstation observability](../workstation-observability.md) records host-level measurement only.

## What the selected native platform is

Five pinned Helm releases (`obs-prometheus`, `obs-loki`, `obs-tempo`, `obs-collector`, `obs-grafana`) in namespace `offscreen-observability` (artifact `release-e1`). Ordinary ensure installs only on clean absence or no-ops exact current; it does not upgrade or repair. There is no connection, upgrade or synthetic proof command. See canonical contract for qualification limits.

## Read-only status and offline render

```bash
pnpm infra:status --env release --services observability --json
```

The generic `pnpm infra:plan` / `pnpm infra:up` route is retired ([historical procedure](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/kubernetes-observability.md)); direct `node infra/platform/observability/install.mjs` remains exposed but is not an ordinary operation until its B2 group. Release live mutation is separately gated. Render offline manifests:

```bash
node infra/platform/common/cli.mjs render observability release all --format yaml
```

Diagnostic source checks register native inventory/install/render tests via `pnpm infra:verify --suite diagnostic --observability --json`. That is workstation source proof only, not live acceptance.

## Historical single-collector lab proof (retired runnable path)

The former single-chart collector plus two synthetic HTTP hops (`hop-a` / `hop-b`) with `install.sh`, `setup.sh`, and `smoke.sh` is **retired from the runnable tree**. Historical pins, failure semantics, and the 2026-11-19 observed run are preserved in the immutable design dossier at [observability-platform @ 7bbdb6d9](https://github.com/DenisSkulovic/offscreen-rpg/tree/7bbdb6d9a4a0cbe2ad22d74c4a335a57eb7191e3/work/designs/open/observability-platform). That slice recorded one two-hop OTLP trace and one missing-hop failure on a disposable `kind-offscreen-release` cluster; it did not instrument the game.

Do not treat a historical collector proof as coverage of the native five-release platform or of application telemetry.