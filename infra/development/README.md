# Development

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The backing services and launcher configuration of host development. One isolated PostgreSQL 18.7 per checkout is defined by [`compose.yaml`](../../compose.yaml) and first-empty role setup in [`postgres-init.sh`](postgres-init.sh). This is the database half of host development ([guide](../../docs/guides/fresh-clone-bootstrap.md)): `pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>` generates the local files and the host TLS identity (`host-identity.mjs`), `pnpm dev:db` starts it, `pnpm dev:up`, `dev:status` and `dev:stop` act on it together with every optional service that is set up, `scripts/dev.sh` is the only launcher and `config.mjs`, the command line over [`config/`](config/), the only reader of those files. A checkout whose `.env.compose` has no `API_PORT` works for `db`, `migrate` and `stop` only; add the port by hand and run `bash scripts/dev.sh host-identity`. The application never receives the bootstrap credential.

## Configuration files

[`config.mjs`](config.mjs) is the command-line entry. The work is in `config/`, one file for each subject:

| File | Holds |
| --- | --- |
| [`config/admin-profile.mjs`](config/admin-profile.mjs) | The local Admin profile: its files, keys and formats, reading, writing and renaming |
| [`config/checkout.mjs`](config/checkout.mjs) | This checkout: project name, database and `.env.compose` |
| [`config/emit.mjs`](config/emit.mjs) | One validated role's variables for the launcher, including the projections that are no role file |
| [`config/host.mjs`](config/host.mjs) | The base setup, the host identity and the host API's readiness |
| [`config/objects.mjs`](config/objects.mjs) | Object storage: setup and validation |
| [`config/observability.mjs`](config/observability.mjs) | The observability group: setup and validation |
| [`config/optional-ports.mjs`](config/optional-ports.mjs) | The ports the optional services already hold |
| [`config/phoenix.mjs`](config/phoenix.mjs) | Phoenix: setup, validation, admission and the ingest key |
| [`config/play-files.mjs`](config/play-files.mjs) | Story play's private files and writer routes |
| [`config/play.mjs`](config/play.mjs) | Story play's setup and the settings of its API and Worker |
| [`config/private-files.mjs`](config/private-files.mjs) | Exclusive creation of private files and the literal `KEY=value` reader |
| [`config/redis.mjs`](config/redis.mjs) | Redis: setup, ACL, validation and admission |
| [`config/role-files.mjs`](config/role-files.mjs) | The role files and the exact keys each may carry |
| [`config/role.mjs`](config/role.mjs) | Reading and checking one role file |
| [`config/services.mjs`](config/services.mjs) | Setup of one named optional service |
| [`config/temporal.mjs`](config/temporal.mjs) | The Temporal dev server: setup, validation and admission |
| [`config/values.mjs`](config/values.mjs) | Ports and generated secrets |

## Local files (ignored by Git, never committed)

| File | Content |
| --- | --- |
| `.env.compose` | Nonsecret: project, Docker context, `WEB_PORT`, `API_PORT` and `POSTGRES_PORT` (free host ports you choose; the native bind refuses collisions) |
| `.env.postgres` | Secret, mode `0600`, three **distinct** generated values: `POSTGRES_PASSWORD` (bootstrap, never given to an application), `GAME_MIGRATE_PASSWORD`, `GAME_RUNTIME_PASSWORD` |

`.env.api`, `.env.migrate` and `.env.web` hold the application roles. Do not `source` any of them in a shell. There is no root `.env`: the launcher does not read one, and a copy under `apps/web/` makes Web refuse to start. Dated backups, `.env.play.authorization.json`, `.env.play.live-bootstrap.json` and `.env.play.live-activation.json` are not configuration. The database is `game`; roles `game_migrate` (migrations, owns `public` and the ledger) and `game_runtime` (DML only). The bootstrap role remains the database owner.

## Invocation shape

Always explicit, from the same canonical checkout path (the project name is derived from it):

```text
docker compose --project-name offscreen-<hash of canonical checkout path> \
  --project-directory <checkout> --env-file <checkout>/.env.compose -f <checkout>/compose.yaml <command>
```

Shell variables win over the env file, so a launcher must neutralize ambient `COMPOSE_*` and `POSTGRES_PORT`. `compose config` can print env values: use `config --quiet` or fixture input only. Never use `down -v`, reset, adopt or migrate a volume implicitly. A failed first initialization can leave a partial volume; it is never retried or repaired automatically, and the launcher refuses a container or volume whose Compose labels, mapping or mount are not this checkout's.

## Host identity (`.offscreen-dev-runtime/host-tls/`, ignored)

`cert.pem` (self-signed, 365 days, `127.0.0.1`), `key.pem` (mode `0600`) and an empty `trust-empty/`, created exclusively by setup or `host-identity`; never adopted, rotated or replaced by a normal launch. The API receives only the two derived paths; the Web dev server only trusts `cert.pem` and never sees the key. Expiry or loss: stop hosts, preserve the old directory privately, run `bash scripts/dev.sh host-identity` once. No global CA, no shared certificate between checkouts.

## Looking at the data

`pnpm dev:data query <statement> | map [port] | connect` (how to use it: [guide](../../docs/guides/database.md)) works through the login `game_viewer`, whose rights are [`data-viewer.sql`](data-viewer.sql). A table that will hold credentials is added to the list there. The password is in `.offscreen-dev-runtime/data/viewer-password`. `map` reads the schema with the pinned image of [tbls](https://github.com/k1LoW/tbls), splits it into areas and draws them with the pinned [Liam ERD](https://github.com/liam-hq/liam) ([`data-map.mjs`](data-map.mjs)). Liam is fetched when the map is drawn and is not a dependency of the workspace: it would bring about 140 packages to every install.

## Local Admin access

`pnpm dev:admin setup <email> | disable` ([`admin-setup.mjs`](admin-setup.mjs); how to use it: [guide](../../docs/guides/local-admin.md)) turns on account administration for one signed-up user of this checkout. Setup creates the database login `game_admin_allowance` (no inheritance or special attributes, two connections, only the column grants in [`admin-allowance-grants.sql`](admin-allowance-grants.sql)), enables it after its password is set, then logs in with it and requires exactly those rights. It also refuses an ordinary API login that has more than it should (see [`@offscreen/admin`](../../packages/domain/admin/README.md)).

| File (mode `0600`) | Meaning |
| --- | --- |
| `.env.admin` | Admin is on. `ADMIN_PROJECT`, `ADMIN_USER_ID`, `ADMIN_DESIGNATION_ID`, `ADMIN_EXPIRES_AT`, `ADMIN_DATABASE_URL` |
| `.env.admin.disabled` | The same file renamed by `disable`; the API ignores it |

While `.env.admin` exists, the API (under `pnpm dev` or `api-start`) runs `dist/src/admin-dev-main.js` instead of `dist/src/dev-main.js` and gives that one process `ADMIN_DATABASE_URL` and `NODE_ENV=development`; no other role or process receives it. An invalid, linked or loose-mode file, or both files at once, stops the API rather than starting it without Admin.

Running setup again for the same user applies the grant file to the existing login before checking it (after `pnpm dev:migrate` when a release changes it: stop `pnpm dev`, migrate, set up, start). Nothing recreates anything. Setup stops and changes no profile when the role exists without a profile (for example after a failed or interrupted first setup), the profile exists without the role (recreated database), the login's rights differ, or the email belongs to another user than the profile's. Recovering, or giving Admin to a different user, is deliberate manual maintenance: move the old profile aside and, as the bootstrap superuser, remove the role's grants and the role (`DROP OWNED BY game_admin_allowance; DROP ROLE game_admin_allowance;` in database `game`), then run setup again. `disable` removes neither the role nor any data.

## Developer inspection opt-in

How to use it: [guide](../../docs/guides/story-play.md#inspection-panels-optional). The launcher always starts a local API entry (`dev-main.js` or `admin-dev-main.js`), never the release `main.js`. `config.mjs` accepts one extra hand-added line in each of two role files: `OFFSCREEN_DEV_WORKBENCH=1` in `.env.web`, and `DEV_INSPECTORS=<user IDs>` in `.env.api` (only with story play configured). The launcher drops these names, and the preview Redis names, from its own environment before it loads a role, so only the role files can set them. The Worker receives none of them.

## Stripe test settings

`.env.api` may also carry `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MEMBERSHIP_PRICE_ID`: all three lines or none, each possibly empty. With a test key and the Stripe CLI installed, `pnpm dev` also forwards Stripe's events to the API (`dev.sh stripe-forward`, DEV-29). Where the values come from: [Billing sandbox guide](../../packages/commerce/billing/README.md#sandbox-guide-stripe-cli).

## Optional Redis service

`compose.redis.yaml` (digest-pinned `redis:8.2.11-bookworm`, `user 999:999`, read-only `redis.conf` and ACL, tmpfs `/data`, 128M/0.5 CPU, `cache` network, loopback port only) is driven only by `scripts/dev-actions.sh service redis <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service redis <port>` writes `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and the ACL; ACL key pattern `~*`, with the command allowlist as the authority boundary; the only Pub/Sub channels are `story:*:hint` (publish, and subscribe by name or pattern), and there is no preview user. The `cache` user also runs the API's shared rate-limit count (`MULTI`, `EXEC`, `INCR`, `PEXPIRE`, `PTTL`). An ACL generated before a grant change no longer matches and is refused: stop the service, delete `.offscreen-dev-runtime/redis/` and the three `.env.redis.*` files, then run `service redis setup <port>` again. Source tests: `compose.integration.mjs`, `tests/launcher-*.integration.mjs`, `tests/config-*.integration.mjs`.

`compose.objects.yaml` (digest-pinned SeaweedFS S3, one generated identity, `objects-data` volume, loopback port only) is the third `service` (`objects setup <port>`). Story play on top of the three services (`play prepare <worker-health-port>`, `provision-scripted`, `provision-live`, `worker`; launch with `pnpm dev`) is described in [the story writing guide](../../docs/guides/story-play.md). Private files: `.env.play` (mode and secrets), optional `.env.play.route.json` and `.env.play.provider` for live transport (Worker-only API key). With live transport, an account can spend exactly the live allowance it has been given. The play scripts reach Usage through `usage-operator.mjs` as the migrator, the only login besides local Admin that may set limits or freeze spending.

## Optional Temporal service

`compose.temporal.yaml` (digest-pinned `temporalio/temporal:1.10.1`, two loopback ports 7233/8233, named volume at `/home/temporal`, 768M/1 CPU, private network, no restart policy) is driven only by `scripts/dev-actions.sh service temporal <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service temporal <port> <ui-port>` writes the project-bound `.env.temporal.ports`.

## Optional Phoenix service

Requirements: [Phoenix service](../platform/observability/phoenix/REQUIREMENTS.md) (`OBP`). Operator steps: [agent tracing guide](../../docs/guides/agent-tracing.md). `compose.phoenix.yaml` (digest-pinned Phoenix and HAProxy, Phoenix on an internal network behind a loopback relay, its store in the `phoenix-data` volume) runs as the Compose project `<checkout project>-phoenix` and is driven only by `pnpm dev:service phoenix <setup|up|ps|logs|stop|restart>`; `setup <port>` writes `.env.phoenix.ports` and the generated secrets `.env.phoenix` once. [`compose-members.mjs`](compose-members.mjs) decides ownership (each member container created from this checkout's directory), shared with the observability group; [`phoenix.mjs`](phoenix.mjs) waits for Phoenix to answer and asks whether it accepts a key. When `.env.phoenix.ingest` exists, the service is running and Phoenix accepts its key, the story Worker alone gets `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`; otherwise it starts untraced with one line naming why. Source tests: `compose.integration.mjs`, `tests/launcher-*.integration.mjs`, `tests/config-*.integration.mjs`; the service itself: `pnpm test:integration infra/platform/observability/tests/dev-group.integration.mjs` (real Docker).

## Optional observability group

Requirements: [development Grafana group](../platform/observability/dev/REQUIREMENTS.md) (`OBG`). Operator steps: [guide](../../docs/guides/development-observability.md). `compose.observability.yaml` (Collector, Prometheus, Loki, Tempo, Grafana) runs in this checkout's Compose project and is driven only by `pnpm dev:service observability <setup|up|ps|logs|stop|restart>`; `setup <otlp-port> <grafana-port>` writes `.env.observability.ports` and the generated Grafana login `.env.observability.grafana` once. [`compose-members.mjs`](compose-members.mjs) decides ownership (each member container created from this checkout's directory, accepting Docker Desktop's UNC spelling through `docker-identity.mjs`); [`observability-group.mjs`](observability-group.mjs) decides readiness. When the Collector is running, `pnpm dev` gives the API, Web and story Worker `OTEL_SDK_DISABLED=false`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:<otlp-port>` and `DEPLOYMENT_ENVIRONMENT=development`, and starts them with export off otherwise. A new application is enrolled the same way: `observability_projection` before its secrets are loaded, `observability_export` just before it starts, and its names declared in `infra/platform/observability/dev/collector.yaml`. Source tests: `tests/launcher-*.integration.mjs`, `tests/config-*.integration.mjs`; the group itself: `pnpm test:integration infra/platform/observability/tests/dev-group.integration.mjs` (real Docker).

## Source checks (no daemon contact)

`node --test infra/development/compose.integration.mjs`, `node --test 'infra/development/tests/config-*.integration.mjs' infra/development/host-identity.integration.mjs 'infra/development/tests/launcher-*.integration.mjs'` (stubbed Docker, pnpm and Admin database; one test compares the Admin profile with the API's reader and is skipped until `@offscreen/admin` is built) and `bash -n infra/development/postgres-init.sh`. [`admin-setup-database.integration.mjs`](admin-setup-database.integration.mjs) runs Admin setup against a real PostgreSQL that it starts and removes itself, initialized by `postgres-init.sh`; it needs real Docker and the built `db`, `authn` and `admin` packages. [`local-admin.e2e.mjs`](local-admin.e2e.mjs) (`pnpm test:e2e:root`) is separate: it needs real Docker, a built API and a never-configured checkout. The test renders configuration from throwaway fixtures only and needs Docker Compose installed; without it the test fails explicitly.

## Engine and bind-source identity

[`docker-identity.mjs`](docker-identity.mjs) (Node built-ins only; header lists the CLI and reason codes) decides, for `scripts/dev-actions.sh`, whether the engine and each reported bind source are this checkout's. Engine: a local unix socket, or exactly context `desktop-linux` on `npipe:////./pipe/dockerDesktopLinuxEngine` with `SkipTLSVerify` false, `/mnt/wsl/docker-desktop` present and `docker info` = `docker-desktop|linux|Docker Desktop`; nothing else. Bind source: exact, UNC equal to `wslpath -w`, or opaque `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/<distro>/<hash>` (matching derived distro, 64 lowercase hex equal to `sha256` of the path, `lstat` of the `/mnt/wsl` mirror entry, equal dev:ino, `realpath` equal). The distro comes from `wslpath -w /`, never `WSL_DISTRO_NAME`. Docker Desktop under WSL2 offers no Unix-socket route. The opaque tree, hash rule and probe are Docker Desktop internals as of client 29.9.3 and Compose 5.7.0, not an upstream contract. Rewriting a bound file by rename or `git checkout` changes its inode and the verifier then refuses the owner's own container (fail closed); recovery is a deliberate owner recreate, and the launcher never repairs, adopts, deletes or recreates after a failed verification.

## Native database checks

These need a real Docker engine and run separately from the source checks: first-init TCP and role credentials; runtime denied DDL, other databases and the ledger; no application schema created automatically; persistence across restart; two projects with distinct ports; failed initialization; uncertain migration. In each fresh environment verify the database owner is distinct, `public` is owned directly by `game_migrate`, `drizzle` is initially absent and afterwards owned by `game_migrate`. Run the compiled DB CLI with `DATABASE_URL` (real migrator credential), `DB_MIGRATE_EXPECTED_DATABASE=game` and `DB_MIGRATE_EXPECTED_ROLE=game_migrate`: first migration, matching no-op, relation ownership, runtime DML allowed but CREATE/ALTER/TRUNCATE and ledger access denied, and on a separately authorized disposable wrong-owner fixture a refusal before application DDL without repair. An uncertain migration outcome is never replayed automatically.

## Known gaps

- Not yet built to the [requirements](REQUIREMENTS.md): one Compose definition with profiles (DEV-1; today one file per service), digest pins and release-matching majors for every image (DEV-2), and a health check on every optional service (DEV-3). The launcher's engine and bind-source verification ([`docker-identity.mjs`](docker-identity.mjs)) and per-service ownership checks are not required (DEV, Not required) and are retired by conformance ([INFRA-REQ-01](../../work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).

- The behavior after a lost migration `COMMIT` acknowledgement is not verified.
- Stopping the optional Redis service under bind-source verification exits 1, and the file watcher and credential-rewrite paths are not verified against the verifier.
