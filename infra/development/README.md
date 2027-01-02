# Development

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The backing services and launcher configuration of host development. One isolated PostgreSQL 18.7 per checkout is defined by [`compose.yaml`](../../compose.yaml) and first-empty role setup in [`postgres-init.sh`](postgres-init.sh). This is the database half of host development ([guide](../../docs/guides/fresh-clone-bootstrap.md)): `pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>` generates the local files and the host TLS identity (`host-identity.ts`; `host-readiness.ts` asks the API over it), `pnpm dev:db` starts it, `pnpm dev:up`, `dev:status` and `dev:stop` act on it together with every optional service that is set up, `scripts/dev.sh` is the only launcher and `config.ts`, the command line over [`config/`](config/), the only reader of those files. A checkout whose `.env.compose` has no `API_PORT` works for `db`, `migrate` and `stop` only; add the port by hand and run `bash scripts/dev.sh host-identity`. The application never receives the bootstrap credential.

## Configuration files

[`config.ts`](config.ts) is the command-line entry. The work is in `config/`, one file for each subject:

| File | Holds |
| --- | --- |
| [`config/admin-profile.ts`](config/admin-profile.ts) | The local Admin profile: its files, keys and formats, reading, writing and renaming |
| [`config/checkout.ts`](config/checkout.ts) | This checkout: project name, database and `.env.compose` |
| [`config/emit.ts`](config/emit.ts) | One validated role's variables for the launcher, including the projections that are no role file |
| [`config/host.ts`](config/host.ts) | The base setup, the host identity and the host API's readiness |
| [`config/objects.ts`](config/objects.ts) | Object storage: setup and validation |
| [`config/observability.ts`](config/observability.ts) | The observability group: setup and validation |
| [`config/optional-ports.ts`](config/optional-ports.ts) | The ports the optional services already hold |
| [`config/payment.ts`](config/payment.ts) | What the API and the Worker get where payment events go over the broker |
| [`config/phoenix.ts`](config/phoenix.ts) | Phoenix: setup, validation, admission and the ingest key |
| [`config/play-files.ts`](config/play-files.ts) | Story play's private files and writer routes |
| [`config/play.ts`](config/play.ts) | Story play's setup and the settings of its API and Worker |
| [`config/private-files.ts`](config/private-files.ts) | Exclusive creation of private files and service directories, the private-file reader, and the check of a generated file |
| [`config/rabbitmq.ts`](config/rabbitmq.ts) | RabbitMQ: setup, the users file, validation and admission |
| [`config/redis.ts`](config/redis.ts) | Redis: setup, ACL, validation and admission |
| [`config/role-files.ts`](config/role-files.ts) | The role files and the exact keys each may carry |
| [`config/role.ts`](config/role.ts) | Reading and checking one role file |
| [`config/services.ts`](config/services.ts) | Setup of one named optional service |
| [`config/temporal.ts`](config/temporal.ts) | The Temporal dev server: setup, validation and admission |
| [`config/values.ts`](config/values.ts) | Ports and generated secrets |

## Files

The other files of this folder; the Compose files stand in the repository root, because Compose takes the paths in them from there.

| File | Holds |
| --- | --- |
| [`postgres-init.sh`](postgres-init.sh), [`redis.conf`](redis.conf), [`rabbitmq.conf`](rabbitmq.conf) | The first start of the database, and the settings of Redis and RabbitMQ |
| [`temporal-relay.cfg`](temporal-relay.cfg) | The relay that hands the published port on to Temporal's web page |
| [`host-identity.ts`](host-identity.ts), [`host-readiness.ts`](host-readiness.ts) | The API's certificate, and the question over it whether the API is ready |
| [`check-db-before-start.ts`](check-db-before-start.ts) | The check of the database before each restart of the API |
| [`docker-engine.ts`](docker-engine.ts), [`docker-identity.ts`](docker-identity.ts), [`compose-members.ts`](compose-members.ts) | Whether the engine, a mounted file and a group's containers are this checkout's |
| [`data-viewer.sql`](data-viewer.sql), [`statements.sql`](statements.sql), [`data-map.ts`](data-map.ts) | The read-only login, the list of the most expensive statements, and the maps of the tables |
| [`object-storage-bucket.ts`](object-storage-bucket.ts) | Whether the bucket exists |
| [`object-storage-expiry.sh`](object-storage-expiry.sh) | Lets the stored payloads of durable execution expire, here and beside the Kind cluster |
| [`admin-setup.ts`](admin-setup.ts), [`admin-setup-database.ts`](admin-setup-database.ts), [`admin-allowance-grants.sql`](admin-allowance-grants.sql) | Local Admin: the command, its database work, and the rights of its login |
| [`model-stand-in.ts`](model-stand-in.ts) | The scripted writer over HTTP, which the Kind environment of the release runs ([WL-46](../kubernetes/charts/storyhand/REQUIREMENTS.md#telling-stories)) |
| [`provision-scripted.ts`](provision-scripted.ts), [`provision-live.ts`](provision-live.ts) | The two commands that set limits and allowances |
| [`usage-operator.ts`](usage-operator.ts), [`usage-database.ts`](usage-database.ts), [`usage-administration.ts`](usage-administration.ts) | What these two do, their database, and what they need of Usage |
| [`scripted-model.ts`](scripted-model.ts), [`scripted-route.json`](scripted-route.json) | The scripted writer, and its model route |
| [`observability-group.ts`](observability-group.ts), [`observability-query.ts`](observability-query.ts) | Whether the Grafana group is ready, and the address of a query to it |
| [`phoenix.ts`](phoenix.ts) | Whether Phoenix answers and accepts a key |
| [`status-report.ts`](status-report.ts) | What `pnpm dev:status` prints: the addresses of the services, and the pages with whether each answers |
| [`errors.ts`](errors.ts) | Reading a caught value |
| [`load/`](load/measure.sh) | The measurements, each on a server of its own (`own-server.sh`). At the design load: the recording (`measure.sh`), the invented data (`seed.sql`) and the plans (`measure.ts`). Of changes of money a second (`pnpm dev:load:money`): the changes (`money.sh`, `money.ts`), one step of a story (`money-step.ts`), the delayed network (`delay-proxy.ts`) and the printed result (`money-report.ts`). Of open story pages (`pnpm dev:load:pages <pages> [failures]`): the scenes (`pages.sh`, `pages.ts`), what goes away and comes back (`pages-failures.ts`, cut off by `delay-proxy.ts`; its figures in `pages-returns.ts`), what both kinds of scene do (`pages-scene.ts`), the API process and what is read inside it (`pages-api.ts`, `pages-probe.ts`), a page (`pages-client.ts`), what the probe answers (`pages-sample.ts`), the data and the notices (`pages-data.ts`, `pages-redis.ts`), what was heard and the printed result (`pages-ledger.ts`, `pages-watch.ts`, `pages-report.ts`, `pages-settings.ts`) |
| `tests/`, `*.test.ts`, `*.integration.ts`, `*.e2e.ts` | The tests ([how to run them](#source-checks-no-daemon-contact)) |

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

`cert.pem` (self-signed, 365 days, `127.0.0.1`), `key.pem` (mode `0600`) and an empty `trust-empty/`, created exclusively by setup or `host-identity`; never adopted or replaced by a normal launch. The API receives only the two derived paths; the Web dev server only trusts `cert.pem` and never sees the key. After expiry, or where the key does not match the certificate: stop hosts and run `bash scripts/dev.sh host-identity`, which replaces the certificate and key. After loss of a file: stop hosts, preserve the old directory privately and run the same command. No global CA, no shared certificate between checkouts.

## Looking at the data

`pnpm dev:data query <statement> | map [port] | connect | statements` (how to use it: [guide](../../docs/guides/database.md)) works through the login `game_viewer`, whose rights are [`data-viewer.sql`](data-viewer.sql). A table that will hold credentials is added to the list there. That file also makes the record of statement costs, the extension `pg_stat_statements` in the schema `statements`, which `compose.yaml` loads; `statements` renews the login and then runs [`statements.sql`](statements.sql). The password is in `.offscreen-dev-runtime/data/viewer-password`. `map` reads the schema with the pinned image of [tbls](https://github.com/k1LoW/tbls), splits it into areas and draws them with the pinned [Liam ERD](https://github.com/liam-hq/liam) ([`data-map.ts`](data-map.ts)). Liam is fetched when the map is drawn and is not a dependency of the workspace: it would bring about 140 packages to every install.

## Local Admin access

`pnpm dev:admin setup <email> | disable` ([`admin-setup.ts`](admin-setup.ts), its database work in [`admin-setup-database.ts`](admin-setup-database.ts); how to use it: [guide](../../docs/guides/local-admin.md)) turns on account administration for one signed-up user of this checkout. Setup creates the database login `game_admin_allowance` (no inheritance or special attributes, two connections, only the column grants in [`admin-allowance-grants.sql`](admin-allowance-grants.sql)), enables it after its password is set, then logs in with it and requires exactly those rights. It also refuses an ordinary API login that has more than it should (see [`@offscreen/admin`](../../packages/domain/admin/README.md)).

| File (mode `0600`) | Meaning |
| --- | --- |
| `.env.admin` | Admin is on. `ADMIN_PROJECT`, `ADMIN_USER_ID`, `ADMIN_DESIGNATION_ID`, `ADMIN_EXPIRES_AT`, `ADMIN_DATABASE_URL` |
| `.env.admin.disabled` | The same file renamed by `disable`; the API ignores it |

While `.env.admin` exists, the API (under `pnpm dev` or `api-start`) runs `dist/src/admin-dev-main.js` instead of `dist/src/dev-main.js` and gives that one process `ADMIN_DATABASE_URL` and `NODE_ENV=development`; no other role or process receives it. An invalid, linked or loose-mode file, or both files at once, stops the API rather than starting it without Admin.

Running setup again for the same user applies the grant file to the existing login before checking it (after `pnpm dev:migrate` when a release changes it: stop `pnpm dev`, migrate, set up, start). Nothing recreates anything. Setup stops and changes no profile when the role exists without a profile (for example after a failed or interrupted first setup), the profile exists without the role (recreated database), the login's rights differ, or the email belongs to another user than the profile's. Recovering, or giving Admin to a different user, is deliberate manual maintenance: move the old profile aside and, as the bootstrap superuser, remove the role's grants and the role (`DROP OWNED BY game_admin_allowance; DROP ROLE game_admin_allowance;` in database `game`), then run setup again. `disable` removes neither the role nor any data.

## Developer inspection opt-in

How to use it: [guide](../../docs/guides/story-play.md#inspection-panels-optional). The launcher always starts a local API entry (`dev-main.js` or `admin-dev-main.js`), never the release `main.js`. `config.ts` accepts one extra hand-added line in each of two role files: `OFFSCREEN_DEV_WORKBENCH=1` in `.env.web`, and `DEV_INSPECTORS=<user IDs>` in `.env.api` (only with story play configured). The launcher drops these names, and the preview Redis names, from its own environment before it loads a role, so only the role files can set them. The Worker receives none of them.

## Stripe test settings

`.env.api` may also carry `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MEMBERSHIP_PRICE_ID`: all three lines or none, each possibly empty. With a test key and the Stripe CLI installed, `pnpm dev` also forwards Stripe's events to the API (`dev.sh stripe-forward`, DEV-29). A test key also asks for [story writing](../../docs/guides/story-play.md), whose Worker takes the payment's events, and for the [message broker](#optional-rabbitmq-service), set up and running; otherwise `pnpm dev` starts nothing (DEV-85). Where the values come from: [Billing sandbox guide](../../packages/commerce/billing/README.md#sandbox-guide-stripe-cli).

## Optional Redis service

`compose.redis.yaml` (digest-pinned `redis:8.2.11-bookworm`, `user 999:999`, read-only `redis.conf` and ACL, tmpfs `/data`, 128M/0.5 CPU, `cache` network, loopback port only) is driven only by `scripts/dev-actions.sh service redis <setup|up|ps|logs|stop|restart>`. `config.ts setup-service redis <port>` writes `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and the ACL; ACL key pattern `~*`, with the command allowlist as the authority boundary; the only Pub/Sub channels are `story:*:hint` (publish, and subscribe by name or pattern), and there is no preview user. The `cache` user also runs the API's shared rate-limit count (`MULTI`, `EXEC`, `INCR`, `PEXPIRE`, `PTTL`). An ACL generated before a grant change no longer matches and is refused: stop the service, delete `.offscreen-dev-runtime/redis/` and the three `.env.redis.*` files, then run `service redis setup <port>` again. Source tests: `compose.integration.ts`, `tests/launcher-*.integration.ts`, `tests/config-*`.

`compose.objects.yaml` (digest-pinned SeaweedFS S3, one generated identity, `objects-data` volume, loopback port only) is the third `service` (`objects setup <port>`). Where the bucket is there, `objects up` and `play prepare` let what is stored under `temporal/` expire ([`object-storage-expiry.sh`](object-storage-expiry.sh), DEV-89, DEV-90). What a store took in before the rule stays; to remove it, once and with no story step under way: `docker exec -i <project>-objects-1 sh -c 'echo "fs.rm -r /buckets/offscreen-dev/temporal" | weed shell'`. Story play on top of the three services (`play prepare <worker-health-port>`, `provision-scripted`, `provision-live`, `worker`; launch with `pnpm dev`) is described in [the story writing guide](../../docs/guides/story-play.md). Private files: `.env.play` (mode and secrets), optional `.env.play.route.json` and `.env.play.provider` for live transport (Worker-only API key). With live transport, an account can spend exactly the live allowance it has been given. The play scripts reach Usage through `usage-operator.ts` (what it needs of Usage is described in `usage-administration.ts`) as the migrator, the only login besides local Admin that may set limits or freeze spending.

## Optional RabbitMQ service

`compose.rabbitmq.yaml` (digest-pinned `rabbitmq:4.4.2-management-alpine`, `user rabbitmq`, fixed host name, `rabbitmq-data` volume, 512M/1 CPU, `broker` network, two loopback ports) is driven only by `pnpm dev:service rabbitmq <setup|up|ps|logs|stop|restart>`; `setup <port> <management-port>` writes `.env.rabbitmq.ports`, `.env.rabbitmq.api`, `.env.rabbitmq.billing-worker`, `.env.rabbitmq.developer` and the users file, which holds password hashes only. The broker loads that file and the release's [`topology.json`](../kubernetes/platform/rabbitmq/chart/definitions/topology.json) at each start. The management page is `http://127.0.0.1:<management-port>/`, login `developer` with the password of `.env.rabbitmq.developer`: it shows how many messages wait and how many are dead letters, and can do nothing with them. Where `.env.api` holds a Stripe test key, the API gets the login of `.env.rabbitmq.api` and the Worker also runs the role `billing` with that of `.env.rabbitmq.billing-worker` (DEV-84). Source tests: `tests/config-payment.test.ts`, `compose.integration.ts`, `tests/launcher-services.integration.ts`, `tests/config-rabbitmq.test.ts`; the broker itself: `tests/rabbitmq.integration.ts` (real Docker).

## Optional Temporal service

`compose.temporal.yaml` (digest-pinned `temporalio/temporal:1.10.2`, two loopback ports 7233/8233, named volume at `/home/temporal`, 768M/1 CPU, private network, no restart policy, one partition for each task queue and fairness on as in a release, [TMP-9](../kubernetes/platform/temporal/REQUIREMENTS.md#required-behavior)) is driven only by `scripts/dev-actions.sh service temporal <setup|up|ps|logs|stop|restart>`. `config.ts setup-service temporal <port> <ui-port>` writes the project-bound `.env.temporal.ports`. The web page listens only on loopback inside the server's container, and a relay in the same network ([`temporal-relay.cfg`](temporal-relay.cfg), 128M) hands the published port on to it; the relay answers only for the host `127.0.0.1` or `localhost` (DEV-88). Restarting the server's container alone leaves the relay behind: `pnpm dev:status` then says `not healthy`, and `service temporal up` makes the relay anew. A container that was created before the file changed keeps its old settings until `service temporal up` recreates it; its histories stay in the volume. A Temporal of your own, outside this file, needs `matching.enableFairness=true` and one read and one write partition (TMP-9). Source tests: `compose.integration.ts`, `tests/launcher-redis-temporal.integration.ts`; on real Docker, the page: `tests/temporal.integration.ts`, and the launcher after a restart of the server: `tests/launcher-temporal-page.integration.ts`.

## Optional Phoenix service

Requirements: [Phoenix service](../platform/observability/phoenix/REQUIREMENTS.md) (`OBP`). Operator steps: [agent tracing guide](../../docs/guides/agent-tracing.md). `compose.phoenix.yaml` (digest-pinned Phoenix and HAProxy, Phoenix on an internal network behind a loopback relay, its store in the `phoenix-data` volume) runs as the Compose project `<checkout project>-phoenix` and is driven only by `pnpm dev:service phoenix <setup|up|ps|logs|stop|restart>`; `setup <port>` writes `.env.phoenix.ports` and the generated secrets `.env.phoenix` once. [`compose-members.ts`](compose-members.ts) decides ownership (each member container created from this checkout's directory), shared with the observability group; [`phoenix.ts`](phoenix.ts) waits for Phoenix to answer and asks whether it accepts a key. When `.env.phoenix.ingest` exists, the service is running and Phoenix accepts its key, the story Worker alone gets `AGENT_TRACING_ENDPOINT` and `AGENT_TRACING_API_KEY`; otherwise it starts untraced with one line naming why. Source tests: `compose.integration.ts`, `tests/launcher-*.integration.ts`, `tests/config-*`; the service itself: `tests/phoenix.integration.ts` (real Docker).

## Optional observability group

Requirements: [development Grafana group](../platform/observability/dev/REQUIREMENTS.md) (`OBG`). Operator steps: [guide](../../docs/guides/development-observability.md). `compose.observability.yaml` (Collector, Prometheus, Loki, Tempo, Grafana) runs in this checkout's Compose project and is driven only by `pnpm dev:service observability <setup|up|ps|logs|stop|restart>`; `setup <otlp-port> <grafana-port>` writes `.env.observability.ports` and the generated Grafana login `.env.observability.grafana` once. [`compose-members.ts`](compose-members.ts) decides ownership (each member container created from this checkout's directory, accepting Docker Desktop's UNC spelling through `docker-identity.ts`); [`observability-group.ts`](observability-group.ts) decides readiness. When the Collector is running, `pnpm dev` gives the API, Web and story Worker `OTEL_SDK_DISABLED=false`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:<otlp-port>` and `DEPLOYMENT_ENVIRONMENT=development`, and starts them with export off otherwise. A new application is enrolled the same way: `observability_projection` before its secrets are loaded, `observability_export` just before it starts, and its names declared in `infra/platform/observability/dev/collector.yaml`. Source tests: `tests/launcher-*.integration.ts`, `tests/config-*`; the group itself: `tests/dev-group*.integration.ts` (real Docker).

## Source checks (no daemon contact)

`pnpm exec vitest run --project=unit infra/development` and `pnpm exec vitest run --project=integration infra/development` from the repository root. `tests/config-*`, `tests/launcher-*` and `host-identity.integration.ts` write to throwaway folders; the launcher runs with stand-ins for Docker, pnpm and the applications ([`tests/docker-state.fixture.ts`](tests/docker-state.fixture.ts) holds what Docker answers), and `bash -n infra/development/postgres-init.sh` checks that script. `tests/environment.integration.ts` and [`compose.integration.ts`](compose.integration.ts) render the Compose files and need Docker Compose installed; without it they fail. [`admin-setup-database.integration.ts`](admin-setup-database.integration.ts) runs Admin setup against a real PostgreSQL that it starts and removes itself, initialized by `postgres-init.sh`; it needs real Docker and the built `db`, `authn` and `admin` packages. [`local-admin.e2e.ts`](local-admin.e2e.ts) (`pnpm exec turbo run test:e2e:root`) is separate: it needs real Docker, a built API and a never-configured checkout.

## Engine and bind-source identity

For `scripts/dev-actions.sh`, [`docker-engine.ts`](docker-engine.ts) decides whether the engine is this machine's and [`docker-identity.ts`](docker-identity.ts) whether each reported bind source is this checkout's (Node built-ins only; the headers list the CLI and the reason codes). Engine: a local unix socket, or exactly context `desktop-linux` on `npipe:////./pipe/dockerDesktopLinuxEngine` with `SkipTLSVerify` false, `/mnt/wsl/docker-desktop` present and `docker info` = `docker-desktop|linux|Docker Desktop`; nothing else. Bind source: exact, UNC equal to `wslpath -w`, or opaque `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/<distro>/<hash>` (matching derived distro, 64 lowercase hex equal to `sha256` of the path, `lstat` of the `/mnt/wsl` mirror entry, equal dev:ino, `realpath` equal). The distro comes from `wslpath -w /`, never `WSL_DISTRO_NAME`. Docker Desktop under WSL2 offers no Unix-socket route. The opaque tree, hash rule and probe are Docker Desktop internals as of client 29.9.3 and Compose 5.7.0, not an upstream contract. Rewriting a bound file by rename or `git checkout` changes its inode and the verifier then refuses the owner's own container (fail closed); recovery is a deliberate owner recreate, and the launcher never repairs, adopts, deletes or recreates after a failed verification.

## Native database checks

These need a real Docker engine and run separately from the source checks: first-init TCP and role credentials; runtime denied DDL, other databases and the ledger; no application schema created automatically; persistence across restart; two projects with distinct ports; failed initialization; uncertain migration. In each fresh environment verify the database owner is distinct, `public` is owned directly by `game_migrate`, `drizzle` is initially absent and afterwards owned by `game_migrate`. Run the compiled DB CLI with `DATABASE_URL` (real migrator credential), `DB_MIGRATE_EXPECTED_DATABASE=game` and `DB_MIGRATE_EXPECTED_ROLE=game_migrate`: first migration, matching no-op, relation ownership, runtime DML allowed but CREATE/ALTER/TRUNCATE and ledger access denied, and on a separately authorized disposable wrong-owner fixture a refusal before application DDL without repair. An uncertain migration outcome is never replayed automatically.

## Known gaps

- Not yet built to the [requirements](REQUIREMENTS.md): a digest for the image of PostgreSQL (DEV-2), the check of free memory and disk (DEV-32), a storage key for one bucket (DEV-40), services that stay recognized after a pull (DEV-41), a command that deletes a checkout's data (DEV-50), a preview of a start (DEV-56) and the Worker's health port in every setup (DEV-58). The launcher's engine and bind-source verification ([`docker-engine.ts`](docker-engine.ts), [`docker-identity.ts`](docker-identity.ts)) and per-service ownership checks are not required (DEV, Not required) and are retired by conformance ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).

- The behavior after a lost migration `COMMIT` acknowledgement is not verified.
- Stopping the optional Redis service under bind-source verification exits 1, and the file watcher and credential-rewrite paths are not verified against the verifier.
