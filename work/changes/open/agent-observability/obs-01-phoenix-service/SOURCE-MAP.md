# OBS-01 | Source map

Inspected main `009a4b7d8a4cb6b62b72cda2b0c65c595b70767c`. Existing source anchors:

| Path | Actual seam |
| --- | --- |
| `scripts/dev.sh` | public scrubbed env launcher; usage header |
| `scripts/dev-actions.sh` | `load_role`, `dk`, `compose_service`, `single_id`, `resource_state`, `service_roles`, `service_state`, service case at ~592–632; existing ownership guard `VERIFY_JS` |
| `infra/development/config.mjs` | `ROLE_FILES`, `SERVICES`, `OPTIONAL_PORT_FILES`, `FILE_KEYS`, `setupService`, `otherOptionalPorts`, `readPrivateNamed`, `readRole`, `emit` |
| `infra/development/docker-identity.mjs` | existing checkout-bound mount/path identity helpers, do not generalize |
| `compose.observability.yaml` | current digest/loopback/log limits conventions only; no modification |
| `.gitignore` | `.env.*` and `.offscreen-dev-runtime/` already ignored |
| `infra/development/{config,compose,launcher}.test.mjs` | existing focused source and launcher proofs |

Upstream exact-tag source inspected via GitHub: [config.py](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v22.1.0/src/phoenix/config.py) blob `5ccb959bcc496ea1b1c9ed5eb88d1aabdebf9`; [Dockerfile](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v22.1.0/Dockerfile) blob `e611229a93dade3a1de919bcdadcddc32c285a49`. Native auth `PHOENIX_ENABLE_AUTH`, independent signing secret and initial admin password, `PHOENIX_ALLOWED_PROVIDERS=NONE` hides provider UI (not an egress boundary), offline resources/telemetry switches, default SQLite. Nonroot distroless entry; no shell/curl assumption inside image. Exact pulled digest, image UID, startup and native retention readback: NOT RUN/unbound, bind during local preflight/readiness. Use one HTTP port only; no gRPC, Prometheus, Docker socket or provider keys. Host private configuration bound to existing checkout, not browser-supplied.
