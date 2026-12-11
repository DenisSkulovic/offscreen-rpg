# OBS-01 | Source map

Inspected main `340b10e3ab932e94dba4aca1bef8eb4c26576991`. Existing source anchors:

| Path                                                   | Actual seam                                                                                                                                                           |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/dev.sh`                                       | public scrubbed env launcher; usage header                                                                                                                            |
| `scripts/dev-actions.sh`                               | `load_role`, `dk`, `compose_service`, `single_id`, `resource_state`, `service_roles`, `service_state`, service case at ~592–632; existing ownership guard `VERIFY_JS` |
| `infra/development/config.mjs`                         | `ROLE_FILES`, `SERVICES`, `OPTIONAL_PORT_FILES`, `FILE_KEYS`, `setupService`, `otherOptionalPorts`, `readPrivateNamed`, `readRole`, `emit`                            |
| `infra/development/docker-identity.mjs`                | existing checkout-bound mount/path identity helpers, do not generalize                                                                                                |
| `compose.observability.yaml`                           | current digest/loopback/log limits conventions only; no modification                                                                                                  |
| `.gitignore`                                           | `.env.*` and `.offscreen-dev-runtime/` already ignored                                                                                                                |
| `infra/development/{config,compose,launcher}.test.mjs` | existing focused source and launcher proofs                                                                                                                           |

Upstream exact-tag source inspected via GitHub: [config.py](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v22.1.0/src/phoenix/config.py) blob `5ccb959bcc496ea1b1c9ed5eb88d1aabdebf9`; [Dockerfile](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v22.1.0/Dockerfile) blob `e611229a93dade3a1de919bcdadcddc32c285a49`. Native auth `PHOENIX_ENABLE_AUTH`, independent signing secret and initial admin password, `PHOENIX_ALLOWED_PROVIDERS=NONE` hides provider UI (not an egress boundary), offline resources/telemetry switches, default SQLite. Nonroot distroless entry; no shell/curl assumption inside image. Forward one HTTP port only; no published gRPC, Prometheus, Docker socket or provider keys. Host private configuration bound to existing checkout, not browser-supplied.

## Bound image

Observed 2026-12-09 on Docker Desktop, engine 29.9.3, `linux/amd64`. `linux/arm64` is published but not qualified.

| Fact                 | Value                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Index digest         | `sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd` (tag `version-22.1.0-nonroot`)                                                         |
| Platform manifests   | amd64 `sha256:a060b3fc6e86e810e7bdd32bb735182025e09f6946e7312501ac38f326a5e7f9`; arm64 `sha256:4ec01241dc3dd6d946020cdd5bd726508ca11ffb5f7106d6c2d481b23461770d` |
| Image revision label | `686ac9f8b9e2a67acb54d1ff87cef7b669f10bd2`, `arize-phoenix-v22.1.0`                                                                                              |
| User                 | UID/GID 65532 (`nonroot`)                                                                                                                                        |
| Process              | `/usr/bin/python3.13 -m phoenix.server.main serve`, workdir `/phoenix`, no shell, no image healthcheck or volume                                                 |
| Size, license        | 1.45 GB; Elastic License 2.0 (`arize_phoenix-22.1.0.dist-info/licenses/LICENSE`)                                                                                 |
| Ports                | 6006 HTTP; 4317 gRPC also listens inside (never publish it); 9090 not listening                                                                                  |
| Anonymous            | `/healthz`, `/readyz`, `/arize_phoenix_version` (`22.1.0`) answer 200; `/v1/projects` and `/v1/traces` 401                                                       |
| Auth                 | configured initial password logs in (204), `admin` is refused (401), system API key mutation works                                                               |
| Retention            | the variable above creates policy `Default`, `maxDays 7`, sweep cron `0 0 * * 0` (weekly)                                                                        |

Container check, synthetic secrets, disposable project, removed afterwards: T01 settings (read-only root, all capabilities dropped, `no-new-privileges`, tmpfs `/data` 192m and `/tmp` 32m, 768M) start healthy in about 2 s with 427 MiB idle and 1.5 MiB in `/data`. NOT RUN: ingest, expiry, saturation, restart, browser.

| Network tried                                                                                                                | Host reaches 6006                                                      | Phoenix can reach internet and host                                                   |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Phoenix on `internal: true` only                                                                                             | no (`Ports` is empty)                                                  | no internet; **can reach the Docker VM at the bridge gateway** (focused confirmation) |
| bridge with IP masquerade off                                                                                                | yes                                                                    | **yes**                                                                               |
| **Selected:** Phoenix on an internal, isolated-gateway network; HAProxy on it and on an ingress network, publishing loopback | yes (anonymous read 401, version 22.1.0, also after `compose restart`) | no                                                                                    |

### HAProxy and the selected topology

| Fact         | Value                                                                                                                                                                                                                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image        | official `haproxy:3.2.28-alpine`, `3.2.28-4a1fa39`; index `sha256:7c37838c41c055e5105217cd118c26274a698c00d4a68c0b26271277f25c6b61`; **pinned** `linux/amd64` manifest `sha256:12f5bd5226e570b7f600a3569406c1a53b000e2359d163d5960b357b92918e82`                                                          |
| Runs as      | UID/GID 99, read-only root, no capabilities; 27 MiB idle; startup logs two notices and nothing per request                                                                                                                                                                                                |
| Listeners    | only `:6006` (plus Docker's own resolver); no admin socket                                                                                                                                                                                                                                                |
| Published    | `127.0.0.1` only (checked from Windows `Get-NetTCPConnection`; the WSL non-loopback address is refused)                                                                                                                                                                                                   |
| From Phoenix | `example.com` and `host.docker.internal` do not resolve; TCP to 1.1.1.1, UDP DNS to 1.1.1.1 and 8.8.8.8, and a host listener by every host address fail; no default route; `ip_forward` 0. A control container on a normal network succeeded for name resolution, internet, UDP DNS and the host listener |
| Relay        | `CONNECT example.com:443` and an absolute-URI `GET` get Phoenix's own 404; Phoenix reaching `haproxy:6006` gets itself back                                                                                                                                                                               |

Not shown: HAProxy itself can reach the internet through the ingress network; its fixed single backend is what keeps it from relaying. `ip_forward` is 1 by default in a normal container, so the sysctl matters. Phoenix used 486 MiB idle in this run (427 MiB earlier).
