# Development | host development with a per-checkout PostgreSQL

Day-to-day development runs the API and Web on the host with hot reload. Only PostgreSQL runs in Docker (Compose), one isolated instance per checkout. There is no Kubernetes or image build in this loop. Deployment testing is separate: [deployment testing](deployment-testing.md).

Requirements: Node 24.19.0, pnpm 11.19.0 (`pnpm install --frozen-lockfile`), Docker with Compose.

## First time in a checkout

```sh
pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>   # e.g. desktop-linux 3000 3001 15432
$EDITOR .env.api                                                         # GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET
pnpm dev:db                                                              # start this checkout's PostgreSQL
pnpm dev:migrate                                                         # apply migrations (explicit, never automatic)
pnpm dev                                                                 # watch the workspace, run API + Web
```

All three ports are explicit, distinct and in 1024..65535 without leading zeros; two checkouts on one host simply choose different ports. `dev:setup` writes five ignored files in the checkout root, each readable only by you and holding only what one role needs: `.env.compose` (project name, context, ports), `.env.postgres` (the three database passwords, used only by the container), `.env.api` (API port, runtime database URL, auth settings), `.env.migrate` (migrator URL), `.env.web` (port and API address). It also creates this checkout's host TLS identity (below). It never overwrites or adopts an existing file; if any destination already exists it refuses before writing anything, and an interrupted setup leaves a state that ordinary launch refuses. The Compose project name is derived from the canonical checkout path, so two checkouts never share a database. The files are not sourced into your shell and are not shared between roles.

Open `http://127.0.0.1:<web-port>` in the browser (plain HTTP). The API listens on `https://127.0.0.1:<api-port>` and only the Web dev server calls it: it forwards `/api` there and verifies the API with this checkout's own certificate. GitHub sign-in is the only login; create a GitHub OAuth app for local use with the callback shown in `.env.example`.

## Host identity

Setup generates a self-signed certificate and key for `127.0.0.1` in `.offscreen-dev-runtime/host-tls/` (ignored by Git, owner-only). The API reads the pair; the Web dev server trusts only that one certificate and nothing from the system or the environment. Nothing is installed into any system or browser trust store and no certificate is shared between checkouts.

* The certificate is valid for 365 days. Nothing rotates it automatically. When it expires, stop the hosts, move the old `host-tls` directory to a private ignored location of your choice, then run `bash scripts/dev.sh host-identity` once to create a new identity. The command refuses if the directory still exists; it never replaces, repairs or deletes anything.
* Never copy the key out of the directory or between checkouts. Do not `rm -rf` the directory to retry a failed generation; inspect it, preserve it and recover deliberately.
* The browser never talks to the API directly, so it does not need to trust this certificate. If you ever open the API address in a browser, use a separate browser profile for development so no exception or credential mixes with your normal profile, and do not add the certificate to a shared trust store.
* The API trusts the local same-user boundary only: any process running as you can read the files.

## Upgrading a checkout configured for the earlier DB-only shape

A checkout set up before the API port became explicit keeps working for `pnpm dev:db`, `pnpm dev:migrate` and `pnpm dev:stop` (its API port is the old fixed `3001`). `pnpm dev` and the API and Web hosts refuse it. To upgrade, stop the hosts and edit three non-secret values by hand, keeping them consistent and different from the Web and PostgreSQL ports: add `API_PORT=<api-port>` to `.env.compose`, set `API_PORT=<api-port>` in `.env.api`, and set `API_INTERNAL_URL=https://127.0.0.1:<api-port>` in `.env.web`. Do not touch any secret or the database URLs. Then run `bash scripts/dev.sh host-identity` to create the host identity; it validates the files, never rewrites them and does not touch the database.

## Daily use

| Command | What it does |
| --- | --- |
| `pnpm dev:db` | Start this checkout's PostgreSQL and wait until healthy. Refuses a foreign or mismatching container or volume rather than adopting it. |
| `pnpm dev:migrate` | Rebuild the database package, then run its compiled migration CLI as the migrator role. Run it after pulling migrations. Refuses if this checkout's database is not the single healthy container on the configured port. |
| `pnpm dev` | Same health check, then `turbo watch`: builds workspace dependencies in order and rebuilds the ones you edit, runs the API (`node --watch`), Web (`next dev`) and, when story play is configured, the Worker. The Web server starts only after the API answers over verified TLS (bounded wait, no port hopping). Ctrl-C stops everything; the Worker first drains its in-flight activities (press it again to force). Does no DDL. |
| `pnpm build:clean` | Delete every `dist/` and build from scratch. Run it after deleting or renaming source files, with `pnpm dev` stopped. |
| `pnpm dev:stop` | Stop this checkout's PostgreSQL (the volume and data are kept). Never uses `down -v`. |

`pnpm --filter @offscreen/api dev` and `pnpm --filter @offscreen/web dev` run one application each through the same launcher with the same checks; start the API first. The Web server also refuses to start when `apps/web` contains `.env`, `.env.local`, `.env.development` or `.env.development.local`: checkout configuration lives only in the root `.env.web`. The launcher runs with a minimal clean environment, so ambient `DATABASE_URL`, provider, Docker or TLS variables never reach the applications.

Leave `pnpm dev` running while you or an agent edit. The API keeps running while a package compiles and restarts when its compiled files change. Each restart checks the database again; if the check fails, the API says why and waits until it passes. A compile with errors prints them and writes nothing, so the last good code keeps running; the next edit compiles again. `pnpm --filter @offscreen/api dev` does the same for the API alone.

What the watch loop does not do:

- **Remove old output.** Builds only add and overwrite, so a deleted or renamed source stays in `dist/` and can still be imported. Stop `pnpm dev` and run `pnpm build:clean`.
- **Restart the Worker on edits.** Restart `pnpm dev` to run changed Worker or Story Play code. Turbo kills a restarted task within about a second, which would cut off an in-flight activity.
- **Version workflow edits.** The Worker keeps its pinned build ID, so a changed workflow can fail Runs that are already open. Finish or discard them first.
- **Survive `turbo.json` edits gracefully.** They restart every task without draining. Restart `pnpm dev` yourself after changing dependencies, `.env` files or migrations.
- **Recover an API that never had output.** If the first build on a fresh or cleaned checkout fails, fix the error and restart `pnpm dev`.
- **Reload quickly.** After an edit in a shared backend package, new code serves in about 14 to 17 s and the API is unavailable for 3 to 5 s of that (measured once on WSL2). Every upstream package re-runs `tsc` because Turbo caching is off.

Not yet exercised under the watch loop: live mode, a real Story Play activity during shutdown and the local Admin entry. The API image has not been built since builds became incremental.

Turbo caching is off inside the watch loop. With it on, `turbo watch` 2.10.13 exited after a few edits ("Package change channel closed"); turning it off stopped that in testing, though the cause is not confirmed.

Runs of `pnpm test` and friends do not use this stack. A deployment is unchanged: the production API still starts over plain HTTP from its image and the Gateway owns `/api`; only host development uses the loopback TLS.

## Debugging Node (API or Worker)

Use the repository in Cursor with the WSL remote so host processes are visible to the debugger.

1. Start the ordinary development launcher (`pnpm dev` or a single-app `pnpm --filter @offscreen/api dev`).
2. Open **Run and Debug** and choose **Attach to Offscreen Node process**.
3. In the process picker, choose the application `node` child, not the Turbo parent or unrelated `node` tools:
   - **API:** the child started with `node --watch` (for example `dist/src/main.js` under `apps/api`). Turbo rebuilds dependencies; Node restarts this child when compiled output it loaded changes.
   - **Worker:** the child started as plain `node dist/main.js` under `apps/worker` (no `--watch`). Turbo does not restart the Worker when you edit Worker or Story Play code; restart `pnpm dev` to load those changes before attaching again.
4. Set breakpoints in original TypeScript sources under `apps/` or `packages/`; the shared launch configuration resolves maps from each package's `dist/` tree.
5. If the API watcher restarts after a compile, the debug session disconnects; attach again to the new API child.

Debugging pauses execution and can interfere with Worker activity deadlines. Use disposable scripted development workloads only, not active paid execution.

Node enables the inspector on demand when you attach; the launcher does not open a permanent debug port. Do not publish or forward the inspector port outside your machine.

## Optional disposable Redis (source only; native proof NOT RUN)

A checkout may run its own cache-only Redis, separate from PostgreSQL:

```bash
pnpm dev:service redis setup <port>   # once; generates private role files, never prints passwords
pnpm dev:service redis up             # also: ps, logs, stop, restart
```

- Setup refuses to overwrite existing role files and picks a loopback port that collides with no other port of this checkout.
- Credentials live in `.env.redis.*` (0600) and `.offscreen-dev-runtime/redis/users.acl` (hashes only); all are ignored by Git.
- The `cache` user may use only `GET`, `SET`, `DEL`, `PING` and `CLIENT SETINFO`, on any key (`~*`). The `probe` user may only `PING`. There is no persistence: data is empty after `restart`, and the memory cap is 32 MB with LRU eviction.
- Before every action the launcher verifies the container, labels, port mapping and network belong to this checkout and refuses otherwise. It never runs `down`, removes volumes or prunes.
- Nothing binds the API or Web to this Redis yet; no consumer reads `CACHE_REDIS_URL`.
- Not yet proven natively: image start, ACL behaviour against the real server, restart semantics. See `infra/development/README.md`.

## Optional disposable Temporal dev server (source only; native proof NOT RUN)

```bash
pnpm dev:service temporal setup <port> <ui-port>   # once; two distinct loopback ports, no credentials
pnpm dev:service temporal up                       # also: ps, logs, stop, restart
```

- The dev server (`temporalio/temporal`, digest-pinned) is unauthenticated and loopback-only, namespace equals the Compose project, and its SQLite file lives on a named volume mounted at `/home/temporal`.
- `stop` keeps the volume; the launcher never runs `down`, removes volumes or prunes, and refuses any container, volume or network that is not this checkout's.
- Ports must not collide with the base or other optional services. No Worker or workload is started by this command.
- Not yet proven natively: image start, volume write access for the image user, the health check, restart persistence. See `infra/development/README.md`.

## Docker engine and bind-source identity (WSL2 and Docker Desktop)

Before any action on PostgreSQL, Redis or Temporal the launcher accepts the Docker engine only when the context is a local unix socket (`unix:///...`) or exactly context `desktop-linux` on `npipe:////./pipe/dockerDesktopLinuxEngine` with `SkipTLSVerify` false, `/mnt/wsl/docker-desktop` present and `docker info` reporting `docker-desktop|linux|Docker Desktop`. Any other pipe, `tcp://`, `ssh://`, `fd://` or context name is refused. On this WSL2 machine no Unix-socket route exists, so Docker Desktop's pipe is the only usable engine.

A reported bind source is accepted for the repository file path `P` only in one of three forms:

1. Exact: identical to `P`.
2. UNC: `\\wsl.localhost\<distro>\...` equal to `wslpath -w P`.
3. Opaque Docker Desktop: `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/<distro>/<hash>`, accepted only when `<distro>` equals the derived distro, `<hash>` is 64 lowercase hex and equals the `sha256` of `P`, `realpath(P)` equals `P`, the mirror entry under `/mnt/wsl/docker-desktop-bind-mounts/<distro>/<hash>` is a regular (non-symlink, checked with `lstat`) file, and its device and inode equal those of `P`.

The distro is derived from `wslpath -w /`; `WSL_DISTRO_NAME` is not used. Labels never rescue a bad source, and every failure refuses with exit 1.

Limits you should know:

* The opaque tree, the hash rule and the `/mnt/wsl/docker-desktop` probe are observed Docker Desktop internals on one version (client 29.9.3, Compose 5.7.0), not an upstream API or contract. A Docker Desktop change may make the check refuse.
* Inode replacement is detected only for form 3, which is the only form that exposes an inode to compare. There, rewriting a bound file by rename (for example `postgres-init.sh` or `users.acl`, or `git checkout` of them) gives a new inode, and the verifier then refuses your own container (fail closed). Forms 1 and 2 are matched by exact path, so a file replaced at the same path is accepted; Docker Desktop reports form 2 on this machine. Ownership, project, mount destination and path checks apply to all forms. Recovery from a refusal is a deliberate owner recreate. The launcher never repairs, adopts, deletes or recreates automatically after a failed verification.
* Native proof D4-G02 is PARTIAL (2026-12-05, two disposable fixtures): opaque and UNC sources, refusals, isolation and PostgreSQL/Redis/Temporal start passed; `service redis stop` returned exit 1 (uninvestigated), the watcher was not proven and credential-rewrite coverage is incomplete. DEV-04/05/07 are not fully qualified. See the archived DEV-D01-08 PROOF.

## Failure rules

* Nothing retries, resets or deletes on your behalf: a failed first database initialization, a partial setup or host identity, a foreign container or volume, or an occupied port stops with a message. Inspect, preserve what is there and decide deliberately; a failed first initialization can leave a partial volume, so do not rerun `pnpm dev:db` blindly.
* If the API is down, the Web dev server shows the unavailable error (never a logout); start the API again and reload. A different certificate on the API port is refused by the Web server.
* A migration that reports an unknown outcome is never replayed automatically; inspect the `drizzle` ledger first.
* The migrator and runtime credentials are different roles; the Web process never receives a database, auth or TLS key secret.
* This workflow is source-checked only; native Docker, browser and two-checkout behavior is not yet accepted (NOT RUN).

## Local story play (scripted or live transport)

Story play uses the same launcher and this checkout's own containers. Complete the base setup above first (including the GitHub OAuth app in `.env.api`, which is how you sign up). All ports are your choice and must differ.

**Scripted transport** plays the first story with the built-in scripted model: no provider call, no money, preview off.

```bash
pnpm dev:db && pnpm dev:migrate
pnpm dev:service redis setup <redis-port>        && pnpm dev:service redis up
pnpm dev:service temporal setup <port> <ui-port> && pnpm dev:service temporal up
pnpm dev:service objects setup <s3-port>         && pnpm dev:service objects up
pnpm dev:play prepare <worker-health-port> scripted
pnpm dev:scripted                                 # API, Web and the story-play Worker
```

Sign up in the browser, then, only if you want that account to be able to start stories:

```bash
pnpm dev:play fund <your-account-email>
# stop `pnpm dev:scripted` and start it again
```

**Live transport** wires the API and Worker to an OpenRouter chat-completions route you supply locally. It does not by itself grant live financial activation or real provider spending; that remains a separate Change. Use `pnpm dev` (not `dev:scripted`) when `.env.play` is configured for live mode.

```bash
pnpm dev:play prepare <worker-health-port> live
# mode 0600 private files (never commit; never log):
# .env.play.route.json — live writer route JSON validated by Story Play (OpenRouter endpoint only)
# .env.play.provider — MODELS_API_KEY=<OpenRouter key> (Worker only)
# After GitHub sign-in for the player you will use:
pnpm dev:play provision-live <your-account-email>
# Approves a printed configuration digest (or set OFFSCREEN_LIVE_BOOT_APPROVE=<digest>).
# Writes bootstrap receipts (lane stays disabled; zero allowance). Optional legacy authorization file is not required for ordinary live play.
pnpm dev:play activate-live-lane
# Approves a printed activation digest (or set OFFSCREEN_LIVE_ACTIVATE_APPROVE=<digest>).
# Enables the live lane via protected resume_lane; does not grant allowance or spending permission.
# Optional legacy single-mission spending permission (not required for ordinary live play):
pnpm dev:play mission-digest begin <launch-selection.json>
pnpm dev:play grant-mission-permission begin <launch-selection.json> [--expires <iso-utc>]
pnpm dev
```

| File | Mode | Role |
| --- | --- | --- |
| `.env.play` | `0600` | `WORKER_HEALTH_PORT`, codec/quote keys and required `MODELS_TRANSPORT` (`live` or `scripted`) |
| `.env.play.route.json` | `0600` or `0400` | Live route JSON only; ignored in scripted mode |
| `.env.play.provider` | `0600` | `MODELS_API_KEY` for the live Worker only |
| `.env.play.authorization.json` | `0600` | Optional legacy single-mission spending permission only (not ordinary live authority) |
| `.env.play.live-bootstrap.json` | `0600` | Operator bootstrap receipt with stable command IDs (not spending authority) |
| `.env.play.live-activation.json` | `0600` | Approved `resume_lane` command receipt (not spending authority) |

An existing `.env.play` without `MODELS_TRANSPORT` is not upgraded automatically. Add one line `MODELS_TRANSPORT=scripted` (or `live`) by hand and keep every generated key unchanged.

- `prepare <worker-health-port> <live|scripted>` writes `.env.play` once with the selected mode, ensures the `offscreen-dev` bucket exists (native `s3.bucket.list` on this checkout's objects container, then `s3.bucket.create` only when absent), and publishes the built-in storytellers. Reruns validate the requested mode matches the file; nothing is rewritten. A second `prepare` leaves existing bucket objects in place and `storyteller-publish` replays unchanged profiles without writing. Without `.env.play`, `pnpm dev` is auth-only (API and Web, no story Worker).
- `prepare` also grants the Usage custody privileges in `infra/development/usage-custody-grants.sql` to `game_runtime` in this local database only. The shipped role and migration contract does not grant them. Rerun it after recreating the database.
- `pnpm dev:play fund <email>` is synthetic-only and refuses in live mode (including before any database connection). Funding is off until `fund` names a user. It sponsors that one account with synthetic allowance and records it in `.env.play.funding`. An unfunded player is refused with "This could not be started. Nothing was sent twice." Live mode refuses if `.env.play.funding` exists.
- `pnpm dev:play provision-live <email>` is live-only, uses the migrator role once, creates a disabled live lane and one real payer with zero sponsored-lifetime allowance, and writes bootstrap receipts. It never resumes the lane, never grants allowance, and never prints credentials. Interrupted runs replay the same command IDs from `.env.play.live-bootstrap.json`.
- `pnpm dev:play activate-live-lane` runs protected `resume_lane` with the current lane revision and live transport from the bootstrap receipt. It requires digest approval and writes `.env.play.live-activation.json`. After activation, grant sponsored allowance on the player's Usage account through normal account administration (not `fund`, which is synthetic-only).
- Ordinary live gameplay uses the authenticated actor's enabled Usage payer, current participant authorization, published monetary policy (including the sponsored lifetime account rule), an approved route on an enabled live lane, route caps, and `MODELS_TRANSPORT=live` after `prepare … live`. No `.env.play.authorization.json` or `grant-mission-permission` step is required for launch, opening advance, or continuation. Restart `pnpm dev` after changing route, provider, or legacy mission permission files.
- `pnpm dev:play grant-mission-permission` remains for legacy explicit single-mission caps only. It writes `spendingPermission` into `.env.play.authorization.json` without granting account allowance.
- The Redis `cache` user may publish and subscribe on `story:*:hint`; there is no preview user. A checkout whose Redis was set up without those rights is refused as inconsistent: stop Redis, remove its container, delete `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and `.offscreen-dev-runtime/redis`, then set it up again (the cache holds no durable data).
- If the database is recreated, delete `.env.play.funding`.

## Developer inspection panels

The panels beside a story show what the Storyteller did. They are off by default, for local development only, and need [local story play](#local-story-play-scripted-or-live-transport) set up first.

1. Sign in, open `http://127.0.0.1:<web-port>/api/me` and copy your own `id`. Do not guess it from an email address.
2. Add one line to your private `.env.web`: `OFFSCREEN_DEV_WORKBENCH=1`
3. Add one line to your private `.env.api`: `DEV_INSPECTORS=<your id>` (several IDs are separated by commas, without spaces).
4. Stop `pnpm dev` (or `pnpm dev:scripted`) and start it again.
5. Start a new story with the **Inspect (developer)** box ticked. Only a story started that way can be inspected.

To turn it off, remove the two lines and restart. Setup never writes either line, and neither is read from your shell. Live text preview stays off: the launcher gives no preview setting to the API or the Worker.

Both files accept only these exact extra lines. If the launcher says the `api` or `web` configuration is invalid after an edit, run `node infra/development/config.mjs emit api >/dev/null` (or `emit web`) from the checkout root to see why. Always keep `>/dev/null`: the normal output contains secrets. `DEV_INSPECTORS` without story play configured is refused.

## Local Admin access

Offscreen Control (`/control`) is for local development only: it shows your own account's Usage and lets you set its allowance. Nobody has access until you grant it.

```bash
pnpm dev:db && pnpm dev:migrate          # the database must be up and migrated
# sign up in the browser first, then:
pnpm dev:admin setup <your-account-email>
pnpm dev                                 # or pnpm dev:scripted; restart if it was already running
```

- Setup grants access to that one signed-up user for 7 days. It does not fund the account or change what it may spend.
- **Renew:** run the same `setup` again, then restart the API. The user and database password stay the same.
- **Turn off:** stop the dev servers, then `pnpm dev:admin disable`. A running API keeps Admin access until it is restarted. The setting is kept as `.env.admin.disabled`; `setup` with the same email turns it back on.
- Changing an allowance in Control needs no restart. Adding, renewing or removing Admin access does.
- If setup refuses (half-finished role, recreated database, different user), it has changed no profile: see [Local Admin access](../../infra/development/README.md#local-admin-access).
- End-to-end check, only in a never-configured checkout such as a fresh worktree: `pnpm exec turbo run build --filter=@offscreen/api... --filter=@offscreen/web^...` then `pnpm test:admin:e2e`. It creates its own configuration and database and removes them.

