# Development PostgreSQL (Compose source)

One isolated PostgreSQL 18.7 per checkout, defined by [`compose.yaml`](../../compose.yaml) and first-empty role setup in [`postgres-init.sh`](postgres-init.sh). This is the database half of host development ([runbook](../../docs/runbooks/development.md)): `pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>` generates the local files and the host TLS identity (`host-identity.mjs`), `pnpm dev:db` starts it, `scripts/dev.sh` is the only launcher and `config.mjs` the only reader of those files. A checkout configured before the API port was explicit works for `db`, `migrate` and `stop` only; upgrade it by hand and run `bash scripts/dev.sh host-identity` (runbook). The application never receives the bootstrap credential. Native container behavior is NOT RUN until a separate qualification.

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

## Optional Redis service (DEV-D01-05)

`compose.redis.yaml` (digest-pinned `redis:8.2.11-bookworm`, `user 999:999`, read-only `redis.conf` and ACL, tmpfs `/data`, 128M/0.5 CPU, `cache` network, loopback port only) is driven only by `scripts/dev-actions.sh service redis <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service redis <port>` writes `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and the ACL; ACL key pattern `~*` (owner decision 2026-12-04) with the command allowlist as the authority boundary. Source tests: `compose.test.mjs`, `launcher.test.mjs`, `config.test.mjs`. Native qualification R-G02 and the upstream 8.2.11 advisory recheck are NOT RUN.

## Optional Temporal service (DEV-D01-07)

`compose.temporal.yaml` (digest-pinned `temporalio/temporal:1.10.1`, two loopback ports 7233/8233, named volume at `/home/temporal` per TMP-P01, 768M/1 CPU, private network, no restart policy) is driven only by `scripts/dev-actions.sh service temporal <setup|up|ps|logs|stop|restart>`. `config.mjs setup-service temporal <port> <ui-port>` writes the project-bound `.env.temporal.ports`. Native T-G02 (volume ownership for the image user, health command on PATH, restart persistence) and the embedded-server advisory recheck are NOT RUN.

## Source checks (no daemon contact)

`node --test infra/development/compose.test.mjs`, `node --test infra/development/config.test.mjs infra/development/host-identity.test.mjs infra/development/launcher.test.mjs` (stubbed Docker and pnpm) and `bash -n infra/development/postgres-init.sh`. The test renders configuration from throwaway fixtures only and needs Docker Compose installed; without it the test fails explicitly (reported NOT RUN locally, never PASS).

## Native qualification (NOT RUN, separate authority)

First-init TCP and role credentials; runtime denied DDL, other databases and the ledger; no application schema created automatically; persistence across restart; two projects with distinct ports; failed initialization; uncertain migration. In each fresh environment verify the database owner is distinct, `public` is owned directly by `game_migrate`, `drizzle` is initially absent and afterwards owned by `game_migrate`. Run the compiled DB CLI with `DATABASE_URL` (real migrator credential), `DB_MIGRATE_EXPECTED_DATABASE=game` and `DB_MIGRATE_EXPECTED_ROLE=game_migrate`: first migration, matching no-op, relation ownership, runtime DML allowed but CREATE/ALTER/TRUNCATE and ledger access denied, and on a separately authorized disposable wrong-owner fixture a refusal before application DDL without repair. Component proof is not joint acceptance; unknown COMMIT acknowledgement qualification is pending and an uncertain outcome is never replayed automatically.
