# OBS-01 | Source map

Inspected main `340b10e3ab932e94dba4aca1bef8eb4c26576991`. Existing source anchors:

| Path | Actual seam |
| --- | --- |
| `scripts/dev.sh` | public scrubbed env launcher; usage header |
| `scripts/dev-actions.sh` | `load_role`, `dk`, `compose_service`, `single_id`, `resource_state`, `service_roles`, `service_state`, service case at ~592–632; existing ownership guard `VERIFY_JS` |
| `infra/development/config.mjs` | `ROLE_FILES`, `SERVICES`, `OPTIONAL_PORT_FILES`, `FILE_KEYS`, `setupService`, `otherOptionalPorts`, `readPrivateNamed`, `readRole`, `emit` |
| `infra/development/docker-identity.mjs` | existing checkout-bound mount/path identity helpers, do not generalize |
| `compose.observability.yaml` | current digest/loopback/log limits conventions only; no modification |
| `.gitignore` | `.env.*` and `.offscreen-dev-runtime/` already ignored |
| `infra/development/{config,compose,launcher}.test.mjs` | existing focused source and launcher proofs |

Upstream exact-tag source inspected via GitHub: [config.py](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v22.1.0/src/phoenix/config.py) blob `5ccb959bcc496ea1b1c9ed5eb88d1aabdebf9`; [Dockerfile](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v22.1.0/Dockerfile) blob `e611229a93dade3a1de919bcdadcddc32c285a49`. Native auth `PHOENIX_ENABLE_AUTH`, independent signing secret and initial admin password, `PHOENIX_ALLOWED_PROVIDERS=NONE` hides provider UI (not an egress boundary), offline resources/telemetry switches, default SQLite. Nonroot distroless entry; no shell/curl assumption inside image. Use one HTTP port only; no gRPC, Prometheus, Docker socket or provider keys. Host private configuration bound to existing checkout, not browser-supplied.

## Bound image

Observed 2026-12-09 on Docker Desktop, engine 29.9.3, `linux/amd64`. `linux/arm64` is published but not qualified.

| Fact | Value |
| --- | --- |
| Index digest | `sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd` (tag `version-22.1.0-nonroot`) |
| Platform manifests | amd64 `sha256:a060b3fc6e86e810e7bdd32bb735182025e09f6946e7312501ac38f326a5e7f9`; arm64 `sha256:4ec01241dc3dd6d946020cdd5bd726508ca11ffb5f7106d6c2d481b23461770d` |
| Image revision label | `686ac9f8b9e2a67acb54d1ff87cef7b669f10bd2`, `arize-phoenix-v22.1.0` |
| User | UID/GID 65532 (`nonroot`) |
| Process | `/usr/bin/python3.13 -m phoenix.server.main serve`, workdir `/phoenix`, no shell, no image healthcheck or volume |
| Size, license | 1.45 GB; Elastic License 2.0 (`arize_phoenix-22.1.0.dist-info/licenses/LICENSE`) |
| Ports | 6006 HTTP; 4317 gRPC also listens inside (never publish it); 9090 not listening |
| Anonymous | `/healthz`, `/readyz`, `/arize_phoenix_version` (`22.1.0`) answer 200; `/v1/projects` and `/v1/traces` 401 |
| Auth | configured initial password logs in (204), `admin` is refused (401), system API key mutation works |
| Retention | the variable above creates policy `Default`, `maxDays 7`, sweep cron `0 0 * * 0` (weekly) |

Container check, synthetic secrets, disposable project, removed afterwards: T01 settings (read-only root, all capabilities dropped, `no-new-privileges`, tmpfs `/data` 192m and `/tmp` 32m, 768M) start healthy in about 2 s with 427 MiB idle and 1.5 MiB in `/data`. NOT RUN: ingest, expiry, saturation, restart, browser.

| Network tried | Host reaches 6006 | Phoenix can reach internet and host |
| --- | --- | --- |
| `internal: true` only (T01) | no (`Ports` is empty) | no |
| bridge with IP masquerade off | yes | **yes** |
| Phoenix internal only, plus a forwarder container on that network and a normal one, publishing loopback | yes (anonymous read still 401) | no |

The forwarder row used a throwaway script as the forwarder; no maintained proxy image was selected or tested.
