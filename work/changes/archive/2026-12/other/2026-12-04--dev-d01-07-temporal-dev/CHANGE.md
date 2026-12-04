# DEV-D01-07 | Optional persistent checkout-local Temporal dev server

**State: Done at source scope (2026-12-04); native T-G02 NOT RUN and transferred to the DEV Design.** Source T01–T03 on `change/dev-d01-07-temporal-dev` (`b6fd37b23`, `68c5d62ce`, docs in the closure commit): `setup-service temporal`, `compose.temporal.yaml` (TMP-P01 volume at `/home/temporal`, two loopback ports, limits, healthcheck), ownership-verified `dev:service temporal` actions, docs. Offline PASS: `infra/development` + root-command-surface 76/76, `bash -n`, prettier; volume-path, UI-port and optional-port mutations fail tests. NOT RUN: Docker start, volume copy-up giving the image user write access, healthcheck command on PATH, restart persistence, embedded-server advisory recheck. Executor choices (no `user:`, healthcheck timings, comma host-port list, generalised `compose_service`/`service_state`) transferred for acceptance.

**Outcome.** `pnpm dev:service temporal <setup|up|ps|logs|stop|restart>` runs the pinned Temporal CLI dev server for one checkout with persistent SQLite history in a named volume, explicit checkout namespace, loopback gRPC/UI and private `temporal` network. No Worker, workflow, client binding, provider key or PostgreSQL dependency.

## Planner correction from pinned image source (TMP-P01)

E2 selects `temporal-data:/data` and `--db-filename /data/temporal.db`. Pinned [`temporalio/cli` v1.10.1 `Dockerfile`](https://github.com/temporalio/cli/blob/v1.10.1/Dockerfile) (blob `5cf39bc745bca7baba153b8bc512fc2f6f306e25`; built by `docker-bake.hcl` blob `66156cf2e6c62404cffe5524c339bb49eb2139ed`, target `cli`, `dockerfile = "Dockerfile"`) is `alpine:3.24.4`, `adduser -u 1000 -D temporal`, `USER temporal`, `ENTRYPOINT ["temporal"]`, and creates no `/data`. A fresh named volume mounted at a path absent from the image is root-owned, so UID 1000 cannot create the SQLite file. Simplest conventional correction preserving every E2 property: mount the named volume at the image user's existing home, `temporal-data:/home/temporal`, so Docker initializes the empty volume with that directory's ownership, and use `--db-filename /home/temporal/temporal.db`. No root user, chown entrypoint or custom image. Native proof below remains indispensable; if ownership copy-up fails on the supported engine, hold D and return to planner.

## Source map

| Anchor | Fact and planned delta |
| --- | --- |
| `scripts/dev-actions.sh` (A/B postcondition) | Extend B's allowlist with `temporal`; reuse B's generalized selected-resource projection (expected volume `<project>_temporal-data`, network `<project>_temporal`). |
| `infra/development/config.mjs` (A/B postcondition) | `setupService(root,'temporal',{port,uiPort})`, role `temporalPorts` (`.env.temporal.ports`: `COMPOSE_PROJECT_NAME`, `TEMPORAL_PORT`, `TEMPORAL_UI_PORT`); no credentials. Same grammar/collision rules as B. |
| new `compose.temporal.yaml` | Service `temporal`, image `temporalio/temporal:1.10.1@sha256:b228dadf9cdb6c7c02a1394b89dd76f827aac9760e458fce42f0899a10141225`; `command: ["server","start-dev","--ip","0.0.0.0","--port","7233","--ui-ip","0.0.0.0","--ui-port","8233","--db-filename","/home/temporal/temporal.db","--namespace","${COMPOSE_PROJECT_NAME:?required}"]`; volume `temporal-data:/home/temporal`; ports `127.0.0.1:${TEMPORAL_PORT:?required}:7233`, `127.0.0.1:${TEMPORAL_UI_PORT:?required}:8233` only; network `temporal`; limits 768M / 1 CPU; no restart policy; healthcheck `["CMD","temporal","operator","cluster","health","--address","127.0.0.1:7233"]` bounded. E2 v1.10.1 flag source blobs `7e314c50…`, `ad335d6c…`. |
| `infra/development/compose.test.mjs`, `config.test.mjs`, `launcher.test.mjs` | Static render, config and stub tests as B. |
| `docs/runbooks/development.md`, `infra/development/README.md` | Optional Temporal section: persistence on stop/restart, explicit namespace (never `default`), trusted-local only, no production durability claim. |
| `infra/platform/temporal/*` (chart pin 1.8.0) | Kind/Helm route, read-only, unchanged (E2 §7). |

[Tasks](TASKS.md), [proof](PROOF.md).
