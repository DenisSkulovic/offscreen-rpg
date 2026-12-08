# Kubernetes observability

Selected **native platform** path for optional local Prometheus, Loki, Tempo, OpenTelemetry Collector, and Grafana on dev or release Kind targets. Canonical contract: [Native observability infrastructure](../technical/platform/observability-native-infrastructure.md). This is not the game, not Compose, and not [First hosted deployment](../technical/platform/deployment-and-compatibility.md#deployment-sequencing-and-database-compatibility). Application enrollment remains unselected. Occupied dev E2 is owner-accepted at bounded native scope; release E1 and residual certification remain separately gated.

The workstation Python observer in `infra/monitoring/` is separate. [Workstation observability](workstation-observability.md) records host-level measurement only.

## What the selected native platform is

Five pinned Helm releases (`obs-prometheus`, `obs-loki`, `obs-tempo`, `obs-collector`, `obs-grafana`), dev namespace `offscreen-dev-observability`, release `offscreen-observability`. Dev desired `dev-e2` includes KSM, authenticated kubelet resources, bounded fixed service metrics and eight provisioned dashboards; release remains E1. Exact E1 developer remains connectable but requires explicit upgrade for desired convergence. Ordinary ensure installs only on clean absence or no-ops exact current; it does not upgrade or repair. The occupied dev E2 transition and repeat passed at `9526c86bdc9df044f5e2c0ce29da0b66dfd50aee`; fresh/alternate histories remain NOT RUN. See canonical contract for qualification limits.

## Read-only status and offline render

```bash
pnpm infra:status --env dev --services observability --json
```

Release profile substitutes `release` for `dev`. The generic `pnpm infra:plan` / `pnpm infra:up` route is retired ([historical procedure](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/kubernetes-observability.md)); direct `node infra/platform/observability/install.mjs` remains exposed but is not an ordinary operation until its B2 group. Dev is the primary target for optional structural support; release live mutation remains separately gated. Render offline manifests:

```bash
node infra/platform/common/cli.mjs render observability dev all --format yaml
```

## Collector upgrade and local connection

Explicit dev-only operations require owner approval of the exact candidate, quiescence of incompatible mutators and forwards, clear pending, correct context and capacity. No release operation. Historical no-argument transition upgrades only the E1 Collector from exact base to developer. Explicit E2 transition upgrades Prometheus then Grafana from exact developer history; same-custody positive marker, preservation and exact final verification precede clearing pending. Exact E2 repeat is nonmutating. Neither command installs missing releases, rolls back or retries. On failure or ambiguity stop, preserve pending/evidence, seek owner-directed recovery.

```bash
# Historical E1-only transition (only when explicitly authorized)
OFFSCREEN_OBSERVABILITY_UPGRADE=authorized node infra/platform/observability/upgrade.mjs
# Occupied dev E2 transition (only when explicitly authorized)
OFFSCREEN_OBSERVABILITY_UPGRADE=authorized node infra/platform/observability/upgrade.mjs --evolution e2
```

Connection is read-only forwarding. It does not need the upgrade authorization variable and it does not enroll the application. The only accepted forms are no arguments, or one `--queries` argument. Other arguments exit 2 before target access. Fixed ports are bound on `127.0.0.1` only:

| Key | Local port | With |
| --- | ---: | --- |
| developerHttp | 14318 | always |
| developerGrpc | 14317 | always |
| grafana | 13000 | always |
| prometheus | 19090 | `--queries` |
| loki | 13100 | `--queries` |
| tempo | 13200 | `--queries` |

The command prints those `key 127.0.0.1:port` lines and stays in the foreground until SIGINT (clean shutdown) or a failure. It never prints credentials. SIGTERM and an unexpected child exit are failures. Native E2 connection and Grafana access were observed and owner-accepted; full developer retained-store proof remains NOT RUN.

```bash
pnpm obs:connect
pnpm obs:connect --queries
# Equivalent normal operator route without pnpm dependency machinery
node scripts/repo-tools/offscreen.mjs obs connect --queries
```

Open `http://127.0.0.1:13000`; use the existing admin Secret credentials (owner only, never paste into chat, Git, logs or command arguments). Browser password manager may retain them. Eight dashboards appear under Offscreen; overview separates scrape availability from inventory/readiness and backend health. Missing KSM list success means Unknown for applicable component rows; use native kubectl as decisive cross-check. Optional absent/unsupported series are not zero. CPU/RAM totals require both nodes. The native report observed 1w/3GiB metrics retention, not guaranteed history.

## Authorized synthetic proof (not default verification)

Proof requires explicit authorization and a prepared target. It does not mutate the platform inventory namespace. Entrypoints:

```bash
OFFSCREEN_OBSERVABILITY_PROOF=authorized node infra/verification/smoke/observability/proof.mjs health dev kind-offscreen-dev
OFFSCREEN_OBSERVABILITY_PROOF=authorized node infra/verification/smoke/observability/proof.mjs signals dev kind-offscreen-dev
```

E2 refuses the historical resources, persistence, and outage proofs; do not run them on E2. Full developer retained-store proof is NOT RUN (fail-closed placeholder). Separate live proof requires explicit authorization; no automatic proof namespace deletion.

Diagnostic source checks register native inventory/install/render tests via `pnpm infra:verify --suite diagnostic --observability --json`. That is workstation source proof only, not live acceptance.

## Historical single-collector lab proof (retired runnable path)

The former single-chart collector plus two synthetic HTTP hops (`hop-a` / `hop-b`) with `install.sh`, `setup.sh`, and `smoke.sh` is **retired from the runnable tree**. Historical pins, failure semantics, and the 2026-11-19 observed run are preserved in the immutable design dossier at [observability-platform @ 7bbdb6d9](https://github.com/DenisSkulovic/offscreen-rpg/tree/7bbdb6d9a4a0cbe2ad22d74c4a335a57eb7191e3/work/designs/open/observability-platform). That slice recorded one two-hop OTLP trace and one missing-hop failure on a disposable `kind-offscreen-release` cluster; it did not instrument the game.

Do not treat a historical collector proof as coverage of the native five-release platform or of application telemetry. Historical lab proof remains distinct from the accepted occupied dev E2 evidence and unrun residual qualification.