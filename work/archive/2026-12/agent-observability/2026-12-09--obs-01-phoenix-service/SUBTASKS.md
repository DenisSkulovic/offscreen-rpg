# OBS-01 | task queue

Base `340b10e3ab932e94dba4aca1bef8eb4c26576991`; recheck current target. T01–T03 COMMISSIONED 2026-12-09 and built. Contract [CHANGE](ISSUE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared launcher/config lock OBS-01; OBS-03 consumes. OBS01-H1 is [confirmed closed](READINESS.md). Keep one parent for closely related launcher/config edits rather than parallel same-file workers.

## T01 | Native Compose asset | BUILT

DEPTH=PATCH. May write `compose.phoenix.yaml` (new), `infra/development/phoenix-haproxy.cfg` (new), `infra/development/compose.test.mjs`. Must not write existing Compose stacks, production manifests or other services. Read SOURCE-MAP bound images and network table, `compose.observability.yaml`, `compose.test.mjs`.

Exactly two services, both `platform: linux/amd64`, native entrypoints, no custom image, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `sysctls: net.ipv4.ip_forward: "0"`, log max-size 10m × 2, no automatic restart, no volumes, Docker socket or provider credentials.

- `phoenix`: image `docker.io/arizephoenix/phoenix@sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd`; networks `[phoenix-backend]` only; **no `ports`**. `PHOENIX_HOST=0.0.0.0`, `PHOENIX_WORKING_DIR=/data`, `PHOENIX_ENABLE_AUTH=true`, signing secret and initial admin password from the private `.env.phoenix` (T02), `PHOENIX_ALLOW_EXTERNAL_RESOURCES=false`, `PHOENIX_TELEMETRY_ENABLED=false`, `PHOENIX_DISABLE_AGENT_ASSISTANT=true`, `PHOENIX_ENABLE_MCP_SERVER=false`, `PHOENIX_ALLOWED_PROVIDERS=NONE`, `PHOENIX_ALLOWED_SANDBOX_PROVIDERS=NONE` (unset allows every code sandbox), `PHOENIX_DEFAULT_RETENTION_POLICY_DAYS=7`; no external SQL URL or admin bearer. tmpfs `/data` mode 0700 owned by 65532 size 192m, `/tmp` size 32m, memory limit 768M.
- `haproxy`: image `docker.io/library/haproxy@sha256:12f5bd5226e570b7f600a3569406c1a53b000e2359d163d5960b357b92918e82` (`3.2.28-alpine`, image user `haproxy`); `depends_on: [phoenix]`; networks `[phoenix-backend, phoenix-ingress]`; ports exactly `127.0.0.1:${PHOENIX_PORT:?required}:6006`; one read-only bind of `./infra/development/phoenix-haproxy.cfg` at `/usr/local/etc/haproxy/haproxy.cfg`; memory limit 128M.
- Networks: `phoenix-backend` with `internal: true` and driver option `com.docker.network.bridge.gateway_mode_ipv4: isolated`; `phoenix-ingress` an ordinary bridge. No IPv6. The isolated mode is required: on `internal: true` alone Phoenix can still reach the Docker VM at the bridge gateway address. If an engine rejects it, stop and report.

Configuration file, whole content: `global` with `maxconn 64`; `defaults` with `mode tcp`, `timeout connect 3s`, `timeout client 5m`, `timeout server 5m`; `frontend phoenix_local` with `bind :6006` and `default_backend phoenix`; `backend phoenix` with `server phoenix phoenix:6006`. No `log`, `stats`, `lua`, resolvers or second listener.

Static `node --test infra/development/compose.test.mjs` with dummy fixture credentials: rendered config has exactly these two services, networks, digests, limits, the one published port and the one read-only bind; the configuration file has one `bind`, one `server` and none of the excluded directives. Stop if an image or writable path is incompatible. Receipt digests, rendered safe projection, check outcome.

## T02 | Private config and setup | BUILT

DEPTH=PATCH. May write `infra/development/config.mjs`, `infra/development/config.test.mjs`. Read `setupService`, `otherOptionalPorts`, `readPrivateNamed`, `readRole`, `emit`, `setupObservability` and existing config tests. Add `phoenixPorts` -> `.env.phoenix.ports`, `FILE_KEYS` and `OPTIONAL_PORT_FILES` entry `[COMPOSE_PROJECT_NAME, PHOENIX_PORT]`, `phoenix` in SERVICES. `setupService` dispatches `setupPhoenix` before Redis path, accepts one validated port, rejects base/optional/worker health port collisions, validates checkout, refuses any preexisting port or secret file, writes private 0600 exact literal files with exclusive creation. Port file has base project identity; `.env.phoenix` has only distinct `PHOENIX_SECRET` (>=32 chars, lowercase+digit) and `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD`, random using existing crypto helpers, never printed, no provider credentials. Validate port and same project in `readRole`; validate exact private native secret file and nondefault credentials before service actions; `emit phoenixPorts admit` checks all occupied configured ports; no secret role emitted. Setup refuses partial state, no deletion or adoption. Reuse existing private parsers/port checks; do not change unrelated role behavior. Test `node --test infra/development/config.test.mjs`: setup, permission, exact fields, collision both directions, foreign/malformed/symlink/existing state rejection and no auth secrets in emitted port role. Stop on concurrent launcher/config owner conflict. Receipt diff, test, NOT RUN boundaries.

## T03 | Owned lifecycle | BUILT

DEPTH=PATCH. May write `scripts/dev.sh`, `scripts/dev-actions.sh`, `infra/development/launcher.test.mjs`, `infra/development/README.md`, `docs/runbooks/development-observability.md`. Read `load_role`, `service_state`, `resource_state`, `VERIFY_JS`, `compose_service`, `observability_action`, current runbook, and the TEMPORAL-OPS-01 coordination rule in [the group index](../../../../open/agent-observability/EPIC.md#delivery).

Add explicit `phoenix` dispatch; the existing environment scrub stays. Compose project `$COMPOSE_PROJECT_NAME-phoenix`, same Docker context and checkout, `-f compose.phoenix.yaml`, private `--env-file .env.phoenix.ports`; the secret env file is read only by Compose. Both members are one unit for the operator.

Ownership check, before any action, for **each** member: exact project, service, working directory and config-file labels (`single_id`), exact image digest, and

- `phoenix`: only the owned `phoenix-backend` network, nothing published, mounts only the two tmpfs;
- `haproxy`: exactly the owned `phoenix-backend` and `phoenix-ingress` networks, only `127.0.0.1:<port>` to 6006, exactly the one read-only bind from this checkout;
- both networks carry this project's labels; `phoenix-backend` is internal and has the isolated gateway option;
- neither container is privileged; each drops all capabilities and has `net.ipv4.ip_forward` 0.
  Anything foreign, extra or ambiguous refuses the whole action. No volume adoption, no broad `down`.

`up` validates private config, collisions and both members' state, starts only the two owned services, then waits a finite time for `GET /arize_phoenix_version` on the loopback port to return `22.1.0`. `ps`/`logs`/`stop`/`restart` act on both members; `stop` and `restart` first warn that stored traces and API keys are lost, and verify the result. No automatic recovery of a failed setup, no app trace config, no change to the Grafana group. The runbook states the weekly retention sweep (up to about 14 days).

`bash -n scripts/dev.sh scripts/dev-actions.sh`, `node --test infra/development/launcher.test.mjs` with mocked Docker: derived project and commands for both members, zero mutating calls for a foreign or half-foreign pair, a wrong network or extra port, and invalid config; unrelated services unchanged. Native witnesses are in PROOF, on an owned fixture only. Transfer M01/M03 into the existing runbooks. Stop if ownership would require a new custody framework; report exact evidence. Receipt actual source/test scope and limits.
