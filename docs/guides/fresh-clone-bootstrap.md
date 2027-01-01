# Run Storyhand locally

**Type:** guide. **Task:** Take a fresh clone to a running local system, then run it day to day. **Reader:** a new contributor, or anyone working in a checkout.

The local system is the development environment of the [deployment view](../architecture/deployment.md#development): Web, API and Worker run on your host with hot reload, and PostgreSQL and any optional service run in this checkout's own Docker Compose project. What the environment guarantees is in [local environments](../system/engineering-environment.md#local-environments); the launcher and its files are described in [`infra/development/`](../../infra/development/README.md).

## Prerequisites

- Windows 11 with WSL2 and Ubuntu 24.04 x86-64, the clone in the Linux file system. Other hosts are not supported yet ([host preparation](../../infra/host/README.md)).
- Docker Desktop with its WSL2 integration turned on for this distribution.
- Node and pnpm at the versions pinned in `.node-version` and `package.json` (`packageManager`). The host check below reports a mismatch.
- A GitHub OAuth app for local use. GitHub sign-in is the only login. The callback URL to register is in [`.env.example`](../../.env.example).
- Three free host ports between 1024 and 65535, all different, for this checkout: `<web-port>`, `<api-port>` and `<postgres-port>` (for example 3000, 3001 and 15432). A second checkout on the same host uses three other ports.
- `<docker-context>`: the Docker context to use, normally `desktop-linux` (`docker context ls` lists them).

## Steps

### First run

1. Check the host from the checkout root:

   ```sh
   bash infra/host/check.sh
   ```

   It reports each prerequisite. If it reports missing system packages, follow [Windows + WSL2](../../infra/host/windows-wsl/README.md); `bash infra/host/setup.sh --install-system-packages` installs them with administrator rights. Repeat the check until it succeeds.

2. Install dependencies:

   ```sh
   pnpm install --frozen-lockfile
   ```

3. Create this checkout's configuration:

   ```sh
   pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>
   ```

   It writes five private, Git-ignored files in the checkout root (`.env.compose`, `.env.postgres`, `.env.api`, `.env.migrate`, `.env.web`) and this checkout's TLS identity for the API in `.offscreen-dev-runtime/host-tls/`. It refuses before writing anything if any of them already exists, so it runs once per checkout.

4. Open `.env.api` in an editor and fill in `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from your OAuth app. Do not `source` any `.env.*` file into your shell.

5. Start this checkout's PostgreSQL and apply the migrations:

   ```sh
   pnpm dev:db
   pnpm dev:migrate
   ```

   `dev:db` returns when the container is healthy. `dev:migrate` rebuilds the database package and applies pending migrations as the migrator role; nothing else ever migrates.

6. Start the applications:

   ```sh
   pnpm dev
   ```

   It checks the database, then runs `turbo watch`: it builds the workspace, starts the API, then Web once the API answers. When [story writing](story-play.md) is set up, it also starts the Worker with the Story Play role. When [membership](../../packages/commerce/billing/README.md#sandbox-guide-stripe-cli) is set up with a Stripe test key, it also forwards Stripe's events to the API, and story writing and the [message broker](../../infra/development/README.md#optional-rabbitmq-service) have to be set up, the broker running.

### Day to day

| Command | Use it to |
| --- | --- |
| `pnpm dev:up` | Start everything `pnpm dev` needs, with [Grafana, logs, metrics and traces](development-observability.md) once they are set up, after a reboot or a Docker restart |
| `pnpm dev:status` | See what is up: each service, and each page you can open, with its address and login. Repeat it every five seconds with `watch -n 5 pnpm -s dev:status` |
| `pnpm dev:migrate` | Apply migrations after pulling new ones |
| `pnpm dev` | Run the applications; leave it running while you edit, Ctrl-C stops everything |
| `pnpm --filter @offscreen/api dev` | Run the API alone, with its dependencies rebuilt on edit |
| `pnpm build --force` | Rebuild every unit without the task cache. A build removes output its sources no longer produce, but a cache hit restores files over `dist/` and leaves older extras in place. |
| `pnpm dev:stop` | Stop every service of this checkout; the data is kept |

While `pnpm dev` runs, an edit rebuilds the packages that depend on it and the API restarts on the new output. A compile error prints and writes nothing, so the last good build keeps running. Restart `pnpm dev` yourself after changing dependencies, `.env.*` files, migrations, `turbo.json`, or Worker and Story Play code.

Further tasks: [write stories locally](story-play.md), [check and test a change](testing.md), [debug the API or Worker](debugging.md), [local Admin](local-admin.md), [observe the local system](development-observability.md).

### Renew the API's certificate

The checkout's API certificate is valid for 365 days. When it has expired, the command that needs it says so. Stop `pnpm dev`, renew the certificate and start `pnpm dev` again:

```sh
bash scripts/dev.sh host-identity
```

The same command repairs a key that does not match the certificate. It replaces the two files and nothing else; a matching pair that has not expired is kept. Never copy the key to another checkout.

## Result

- `http://127.0.0.1:<web-port>` opens Storyhand in the browser over plain HTTP, and signing in with GitHub returns you signed in.
- `http://127.0.0.1:<web-port>/api/me` shows your own account once you are signed in. The browser reaches the API only through the Web dev server, which forwards `/api` to `https://127.0.0.1:<api-port>`.
- Until [story writing](story-play.md) is set up, the story pages answer that story writing is unavailable.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `dev:setup` refuses because a file exists | The checkout was set up before, possibly partially | Inspect the existing files. Keep a working configuration; a half-written one has to be moved aside by hand before setup runs again |
| `dev:db` fails on first start | A failed first initialization can leave a partial volume | Read `docker logs` of the container, fix the cause, then decide deliberately about the volume; do not rerun blindly |
| A launcher command refuses a container, volume or port | It is not this checkout's, or another process holds the port | Free the port or choose other ports; the launcher never adopts or deletes anything. Engine and mount checks: [engine and bind-source identity](../../infra/development/README.md#engine-and-bind-source-identity) |
| `dev:migrate` reports an unknown outcome | The migration may or may not have committed | Inspect the `drizzle` ledger in the database before running it again |
| Web shows the service as unavailable | The API is down or still restarting | Restart `pnpm dev` (or the API) and reload |
| Web refuses to start because of `apps/web/.env*` | Next would load that file | Remove it; the checkout's Web configuration is the root `.env.web` |
| Deleted code still runs | A cache hit restored `dist/` over files a deleted source left behind | Run `pnpm build --force` |
| The first `pnpm dev` on a fresh or cleaned checkout leaves the API down after a compile error | The API had no earlier good build | Fix the error and restart `pnpm dev` |
| A changed Worker workflow fails stories that were already running | The Worker keeps its pinned build | Finish or discard open stories before changing workflows |
| Docker Desktop reports a socket that "cannot be accessed by the system" | Stale Windows socket files block Docker Desktop's start | Quit every Docker Desktop process, then run `pnpm infra:repair`; it moves both socket directories aside and restarts Docker Desktop |
