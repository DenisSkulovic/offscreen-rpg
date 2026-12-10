# Development PostgreSQL (Compose source)

One isolated PostgreSQL 18.7 per checkout, defined by [`compose.yaml`](../../compose.yaml) and first-empty role setup in [`postgres-init.sh`](postgres-init.sh). This is the database half of host development ([guide](../../docs/guides/development.md)): `pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>` generates the local files and the host TLS identity (`host-identity.mjs`), `pnpm dev:db` starts it, `scripts/dev.sh` is the only launcher and `config.mjs` the only reader of those files. A checkout configured before the API port was explicit works for `db`, `migrate` and `stop` only; upgrade it by hand and run `bash scripts/dev.sh host-identity` (runbook). The application never receives the bootstrap credential. Native container behavior is NOT RUN until a separate qualification.

## Requirements

### Purpose

Provide each checkout's backing services for host development, PostgreSQL by default and optional services on request, and the launcher configuration that binds the host applications to them. The independence of checkouts and the explicit, data-preserving lifecycle are [local environment](../../docs/system/engineering-environment.md#local-environments) guarantees.

### Required behavior

- **Optional services by name.** The cache, object store, durable-execution dev server, trace viewer and observability group are each operated by name when [requested](../../docs/system/engineering-environment.md#local-environments). An operation on one service never reconciles, adopts by name, prunes, takes down or deletes the data of a sibling.
- **Disposable local cache.** The local cache is disposable acceleration and never an authority: no persistence, authenticated named access with the default user off. There is no shared durable cache.
- **Local object store for one checkout.** The object store serves one checkout's story play, for trusted local use only. It uses one generated identity, publishes only its S3 port on loopback, and story play preparation creates its bucket when the bucket is absent.
- **Local durable-execution dev server.** The dev server keeps a persistent local store, uses an explicit namespace and loopback ports, and activates no workload by itself.

### Bounds

- Each service runs under a configured container memory ceiling, set in its Compose file. The ceilings are configuration, not measured capacity.

### Not required

- Isolation inside the object store's own network (its internal listeners bind all interfaces), or fine-grained object-store identities.
- Production persistence, authentication or topology for the durable-execution dev server.
- Application containers or Kubernetes for daily development.

## Local files (ignored by Git, never committed)

| File | Content |
| --- | --- |
| `.env.compose` | Nonsecret: project, Docker context, `WEB_PORT`, `API_PORT` and `POSTGRES_PORT` (free host ports you choose; the native bind refuses collisions) |
| `.env.postgres` | Secret, mode `0600`, three **distinct** generated values: `POSTGRES_PASSWORD` (bootstrap, never given to an application), `GAME_MIGRATE_PASSWORD`, `GAME_RUNTIME_PASSWORD` |

`.env.api`, `.env.migrate` and `.env.web` hold the application roles. Do not `source` any of them in a shell. The database is `game`; roles `game_migrate` (migrations, owns `public` and the ledger) and `game_runtime` (DML only). The bootstrap role remains the database owner.

## Invocation shape

Always explicit, from the same canonical checkout path (the project name is derived from it):

```text
docker compose --project-name offscreen-<hash of canonical checkout path> \
  --project-directory <checkout> --env-file <checkout>/.env.compose -f <checkout>/compose.yaml <command>
```

Shell variables win over the env file, so a launcher must neutralize ambient `COMPOSE_*` and `POSTGRES_PORT`. `compose config` can print env values: use `config --quiet` or fixture input only. Never use `down -v`, reset, adopt or migrate a volume implicitly. A failed first initialization can leave a partial volume; it is never retried or repaired automatically, and the launcher refuses a container or volume whose Compose labels, mapping or mount are not this checkout's.

## Host identity (`.offscreen-dev-runtime/host-tls/`, ignored)

`cert.pem` (self-signed, 365 days, `127.0.0.1`), `key.pem` (mode `0600`) and an empty `trust-empty/`, created exclusively by setup or `host-identity`; never adopted, rotated or replaced by a normal launch. The API receives only the two derived paths; the Web dev server only trusts `cert.pem` and never sees the key. Expiry or loss: stop hosts, preserve the old directory privately, run `bash scripts/dev.sh host-identity` once. No global CA, no shared certificate between checkouts.

## Local Admin access

`pnpm dev:admin setup <email> | disable` ([`admin-setup.mjs`](admin-setup.mjs); how to use it: [guide](../../docs/guides/development.md#local-admin-access)) turns on account administration for one signed-up user of this checkout. Setup creates the database login `game_admin_allowance` (no inheritance or special attributes, two connections, only the column grants in [`admin-allowance-grants.sql`](admin-allowance-grants.sql)), enables it after its password is set, then logs in with it and requires exactly those rights. It also refuses an ordinary API login that has more than it should (see [`@offscreen/admin`](../../packages/domain/admin/README.md)).

| File (mode `0600`) | Meaning |
| --- | --- |
| `.env.admin` | Admin is on. `ADMIN_PROJECT`, `ADMIN_USER_ID`, `ADMIN_DESIGNATION_ID`, `ADMIN_EXPIRES_AT`, `ADMIN_DATABASE_URL` |
| `.env.admin.disabled` | The same file renamed by `disable`; the API ignores it |

While `.env.admin` exists, the API (under `pnpm dev` or `api-start`) runs `dist/src/admin-dev-main.js` instead of `dist/src/dev-main.js` and gives that one process `ADMIN_DATABASE_URL` and `NODE_ENV=development`; no other role or process receives it. An invalid, linked or loose-mode file, or both files at once, stops the API rather than starting it without Admin.

Nothing repairs or recreates anything. Setup stops and changes no profile when the role exists without a profile (for example after a failed or interrupted first setup), the profile exists without the role (recreated database), the login's rights differ, or the email belongs to another user than the profile's. Recovering, or giving Admin to a different user, is deliberate manual maintenance: move the old profile aside and, as the bootstrap superuser, remove the role's grants and the role (`DROP OWNED BY game_admin_allowance; DROP ROLE game_admin_allowance;` in database `game`), then run setup again. `disable` removes neither the role nor any data.

## Developer inspection opt-in

How to use it: [guide](../../docs/guides/development.md#developer-inspection-panels). The launcher always starts a local API entry (`dev-main.js` or `admin-dev-main.js`), never the release `main.js`. `config.mjs` accepts one extra hand-added line in each of two role files: `OFFSCREEN_DEV_WORKBENCH=1` in `.env.web`, and `DEV_INSPECTORS=<user IDs>` in `.env.api` (only with story play configured). The launcher drops these names, and the preview Redis names, from its own environment before it loads a role, so only the role files can set them. The Worker receives none of them.

## Optional Redis service (DEV-D01-05)

`compose.redis.yaml` (digest-pinned `redis:8.2.11-bookworm`, `user 999:999`, read-only `redis.conf` and ACL, tmpfs `/data`, 128M/0.5 CPU, `cache` network, loopback port only) is driven only by `scripts/dev-actions.sh service redis <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service redis <port>` writes `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and the ACL; ACL key pattern `~*` (owner decision 2026-12-04) with the command allowlist as the authority boundary; the only Pub/Sub channels are `story:*:hint` (publish and subscribe), and there is no preview user. Source tests: `compose.test.mjs`, `launcher.test.mjs`, `config.test.mjs`. Native qualification R-G02 and the upstream 8.2.11 advisory recheck are NOT RUN.

`compose.objects.yaml` (digest-pinned SeaweedFS S3, one generated identity, `objects-data` volume, loopback port only) is the third `service` (`objects setup <port>`). Story play on top of the three services (`play prepare <worker-health-port>`, `provision-scripted-lane`, `provision-live`, `activate-live-lane`, `worker`; launch with `pnpm dev`) is described in [the development guide](../../docs/guides/development.md#local-story-play-live-and-scripted-together). Private files: `.env.play` (mode and secrets), optional `.env.play.route.json` and `.env.play.provider` for live transport (Worker-only API key). Live transport does not grant live financial activation.

## Optional Temporal service (DEV-D01-07)

`compose.temporal.yaml` (digest-pinned `temporalio/temporal:1.10.1`, two loopback ports 7233/8233, named volume at `/home/temporal` per TMP-P01, 768M/1 CPU, private network, no restart policy) is driven only by `scripts/dev-actions.sh service temporal <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service temporal <port> <ui-port>` writes the project-bound `.env.temporal.ports`. Native T-G02 (volume ownership for the image user, health command on PATH, restart persistence) and the embedded-server advisory recheck are NOT RUN.

## Optional Phoenix service (OBS-01)

`compose.phoenix.yaml` (digest-pinned Phoenix 22.1.0 and HAProxy, isolated internal network, loopback relay only, session tmpfs) is driven only by `pnpm dev:service phoenix <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service phoenix <port>` writes `.env.phoenix.ports` and `.env.phoenix` once; Compose uses a separate project name `<base>-phoenix`. Nothing in `pnpm dev` starts Phoenix until an explicit `up`. [`phoenix-ownership.mjs`](phoenix-ownership.mjs) (header lists its CLI) decides custody and the bounded version readiness wait; `scripts/dev-actions.sh` shares the local-engine context check with the other optional services, bounds Phoenix Compose and inspection with `timeout`, and refuses foreign, partial or ambiguous state with no adoption or `down`. Stop and restart warn that traces and native API keys in the session SQLite store are discarded. Source tests: `compose.test.mjs`, `launcher.test.mjs`, `config.test.mjs`. Operator steps and retention: [development observability guide](../../docs/guides/development-observability.md#optional-phoenix-trace-ui-obs-01). Full native qualification is NOT RUN; the runbook lists what remains.

When the operator saves a Phoenix system API key in `.env.phoenix.ingest` (mode `0600`, `PHOENIX_API_KEY` only) and the owned Phoenix pair is running, `agent_tracing_projection` before `load_role worker` and `agent_tracing_export` immediately before the Worker exec supply `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY` only to the story Worker. The API and Web never receive them. Missing ingest, stopped Phoenix or invalid capture leaves agent tracing off without blocking launch. Operator steps: [development observability guide](../../docs/guides/development-observability.md#agent-metadata-tracing-phoenix-ingest-obs-03).

## Optional observability group (GRAF-D01-03)

**Provisional local development use** (owner, 2026-12-08); joint G1-G4 qualification has not passed. Operator steps: [guide](../../docs/guides/development-observability.md). `compose.observability.yaml` (Collector, Prometheus, Loki, Tempo, Grafana) is driven only by `pnpm dev:service observability <setup|up|ps|logs|stop|restart>`; `setup <otlp-port> <grafana-port>` writes the project-bound configuration and identity once. The launcher gives the API, Web and story Worker the same six exporter settings when the group is running, and starts them with export off otherwise. A new application is enrolled the same way: `observability_projection` before its secrets are loaded, `observability_export` just before it starts, and its identity and messages added to `infra/platform/observability/dev/collector.yaml`. [`observability-custody.mjs`](observability-custody.mjs) (header lists its CLI) decides ownership. Source tests: `observability-custody.test.mjs`, `launcher.test.mjs`, `config.test.mjs`.

## Source checks (no daemon contact)

`node --test infra/development/compose.test.mjs`, `node --test infra/development/config.test.mjs infra/development/host-identity.test.mjs infra/development/launcher.test.mjs` (stubbed Docker, pnpm and Admin database; one test compares the Admin profile with the API's reader and is skipped until `@offscreen/admin` is built) and `bash -n infra/development/postgres-init.sh`. [`local-admin.e2e.mjs`](local-admin.e2e.mjs) (`pnpm test:admin:e2e`) is separate: it needs real Docker, a built API and a never-configured checkout. The test renders configuration from throwaway fixtures only and needs Docker Compose installed; without it the test fails explicitly (reported NOT RUN locally, never PASS).

## Engine and bind-source identity

[`docker-identity.mjs`](docker-identity.mjs) (Node built-ins only; header lists the CLI and reason codes) decides, for `scripts/dev-actions.sh`, whether the engine and each reported bind source are this checkout's. Engine: a local unix socket, or exactly context `desktop-linux` on `npipe:////./pipe/dockerDesktopLinuxEngine` with `SkipTLSVerify` false, `/mnt/wsl/docker-desktop` present and `docker info` = `docker-desktop|linux|Docker Desktop`; nothing else. Bind source: exact, UNC equal to `wslpath -w`, or opaque `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/<distro>/<hash>` (matching derived distro, 64 lowercase hex equal to `sha256` of the path, `lstat` of the `/mnt/wsl` mirror entry, equal dev:ino, `realpath` equal). The distro comes from `wslpath -w /`, never `WSL_DISTRO_NAME`. No Unix-socket route exists on this WSL2 machine. The opaque tree, hash rule and probe are observed Docker Desktop internals (client 29.9.3, Compose 5.7.0), not an upstream contract. Rewriting a bound file by rename or `git checkout` changes its inode and the verifier then refuses the owner's own container (fail closed); recovery is a deliberate owner recreate, and the launcher never repairs, adopts, deletes or recreates after a failed verification. Native proof D4-G02 is PARTIAL (see the archived DEV-D01-08 PROOF): redis stop exit 1, watcher and credential-rewrite residuals remain; DEV-04/05/07 are not fully qualified.

## Native qualification (NOT RUN, separate authority)

First-init TCP and role credentials; runtime denied DDL, other databases and the ledger; no application schema created automatically; persistence across restart; two projects with distinct ports; failed initialization; uncertain migration. In each fresh environment verify the database owner is distinct, `public` is owned directly by `game_migrate`, `drizzle` is initially absent and afterwards owned by `game_migrate`. Run the compiled DB CLI with `DATABASE_URL` (real migrator credential), `DB_MIGRATE_EXPECTED_DATABASE=game` and `DB_MIGRATE_EXPECTED_ROLE=game_migrate`: first migration, matching no-op, relation ownership, runtime DML allowed but CREATE/ALTER/TRUNCATE and ledger access denied, and on a separately authorized disposable wrong-owner fixture a refusal before application DDL without repair. Component proof is not joint acceptance; unknown COMMIT acknowledgement qualification is pending and an uncertain outcome is never replayed automatically.
