# Development | host development with a per-checkout PostgreSQL

Day-to-day development runs the API and Web on the host with hot reload. Only PostgreSQL runs in Docker (Compose), one isolated instance per checkout. There is no Kubernetes, Tilt or image build in this loop. Deployment testing is separate: [deployment testing](deployment-testing.md).

Requirements: Node 24.19.0, pnpm 11.19.0 (`pnpm install --frozen-lockfile`), Docker with Compose.

## First time in a checkout

```sh
pnpm dev:setup <docker-context> <web-port> <postgres-port>   # e.g. desktop-linux 3000 15432
$EDITOR .env.api                                              # GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET
pnpm dev:db                                                   # start this checkout's PostgreSQL
pnpm dev:migrate                                              # apply migrations (explicit, never automatic)
pnpm dev                                                      # build workspace dependencies, run API + Web
```

`dev:setup` writes five ignored files in the checkout root, each readable only by you and holding only what one role needs: `.env.compose` (project name, context, ports), `.env.postgres` (the three database passwords, used only by the container), `.env.api` (runtime database URL, auth settings), `.env.migrate` (migrator URL), `.env.web` (port and API address). It never overwrites an existing file; to start over, delete the files and the Compose volume yourself. The Compose project name is derived from the canonical checkout path, so two checkouts never share a database. The files are not sourced into your shell and are not shared between roles.

The API listens on `127.0.0.1:3001` (fixed: the Web dev server forwards `/api` to exactly that origin). Open `http://127.0.0.1:<web-port>`. GitHub sign-in is the only login; create a GitHub OAuth app for local use with the callback shown in `.env.example`. Two checkouts therefore cannot run their API at the same time on one host.

## Daily use

| Command | What it does |
| --- | --- |
| `pnpm dev:db` | Start this checkout's PostgreSQL and wait until healthy. |
| `pnpm dev:migrate` | Rebuild the database package, then run its compiled migration CLI as the migrator role. Run it after pulling migrations. Refuses if this checkout's database is not the single healthy container on the configured port. |
| `pnpm dev` | Same health check, builds workspace dependencies once, then runs the API (`tsc-watch`) and Web (`next dev`) together. Ctrl-C stops both. Does no DDL. |
| `pnpm dev:stop` | Stop PostgreSQL (the volume and data are kept). Never uses `down -v`. |

After editing a workspace package that the apps consume, rerun `pnpm dev` (dependencies are rebuilt on start). Runs of `pnpm test` and friends do not use this stack.

## Failure rules

* A failed first database initialization can leave a partial volume. Do not retry in place: remove this checkout's Compose project and volume deliberately, then run `pnpm dev:db` again.
* A migration that reports an unknown outcome is never replayed automatically; inspect the `drizzle` ledger first.
* The migrator and runtime credentials are different roles; the Web process never receives a database or auth secret.

## Legacy Tilt slots

The previous Tilt/kind development environment is retired: `pnpm dev:new`, `dev:reserve` and `dev:attach` are gone, and `tilt up` refuses. An existing legacy slot can still be inspected and stopped with `pnpm dev:legacy:status` and `pnpm dev:legacy:stop`. Nothing deletes legacy clusters, images, registries or data; that is a separate owner decision.
