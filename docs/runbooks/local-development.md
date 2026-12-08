# Local development | choose the right test tier

> **Current development flow:** [host development](development.md) (`pnpm dev:setup`, `dev:db`, `dev:migrate`, `dev`). The Tilt/kind slot, `stack:up` and `db:migrate` instructions below are historical until this page is reconciled.

**Start with the smallest valid test.** A component/unit test does not need Docker, a Kind cluster or an allocated dev environment. For an isolated implementation Change that needs actual game services, use the host development route in [development.md](development.md); the Tilt slots are removed, and historical release-lab startup commands are not a fallback.

**Ordinary development route (origin: 2026-11-23 correction):** root `pnpm dev` is the host development launcher (`scripts/dev.sh dev`). It does not start Tilt or use the release lab; native proof is partial, see [development.md](development.md). The existing `kind-offscreen-release`/release procedures elsewhere on this page are retained for their historically distinct purpose, not as a worktree-development fallback.

**Explore by task:** [toolchain](#requirements-and-startup) · [source-only frontend](#fast-frontend-workflow) · [local dependencies](#local-dependencies) · [focused checks](#checks-and-boundaries) · [disposable integration](local-integration-tests.md). Paid model tests require separate explicit authorization; ordinary startup never grants it.

## What a command touches

| Job | What it touches | Where |
| --- | --- | --- |
| Safe initial boot | Host processes and the local kind lab cluster. No model credentials | [Requirements and startup](#requirements-and-startup) |
| Frontend only | Next or Vitest on the host. Docker is not required | [Fast frontend workflow](#fast-frontend-workflow) |
| Ordinary no-spend checks | Format, lint, typecheck, `pnpm test`, and build. Live inference stays disabled | [Checks and boundaries](#checks-and-boundaries) |
| Provider-free integration | Identity: offline/ephemeral HTTP; DB: explicitly assigned isolated disposable PostgreSQL instance; fixture-owned random databases and roles | [Local integration tests](local-integration-tests.md) |
| Provider-free Chamber demo | Local `offscreen_chamber` only. Does not read `.env.openrouter` | [Provider-free Chamber](https://github.com/DenisSkulovic/offscreen-rpg/blob/9bde074ecb97b2b6bd1126bbd04cf33d345951ff/docs/runbooks/local-storyteller-rehearsal.md#provider-free-chamber) |
| Explicitly authorized paid rehearsal | OpenRouter credentials and `offscreen_story_local` | [Paid rehearsal](https://github.com/DenisSkulovic/offscreen-rpg/blob/9bde074ecb97b2b6bd1126bbd04cf33d345951ff/docs/runbooks/local-storyteller-rehearsal.md#explicitly-authorized-paid-rehearsal) |
| Live model, remote database, or a reset of `offscreen` | No command on this page grants that | Stop. Startup is not that permission |

The TypeScript workspace runs a Next.js web application, NestJS API, Temporal workers and PostgreSQL, with Better Auth sessions and optional GitHub OAuth. Ordinary Story mode supports persistent creation/opening review, generated choices, timed mechanical commitments and saved consequences. The local Story launcher supplies a loopback development identity; provider execution is a separate explicit configuration and spending decision. Chamber supplies authored rehearsal and inspection through ordinary application operations. `/demo` is a separate browser-only presentation prototype. Keep the worker running when exercising background progression. See [STATUS](../../STATUS.md) for demonstrated coverage. Mechanics, time and memory limits are [chronology](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/chronology-and-activities.md) and [selected architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/selected-architecture.md). General inventory, combat and shared play remain unfinished.

## Requirements and startup

To inspect just the public story prototype, run `pnpm --filter @offscreen/story-interface build` and `pnpm --filter @offscreen/web dev` after installing dependencies, then open http://localhost:3000/demo. This route needs neither PostgreSQL nor OAuth credentials. It uses a local authored script and manually advanced demonstration time; state is not saved. The full application startup below still requires its configured dependencies.

Use Node **24.19.0** (also recorded in `.node-version`) and pnpm **11.19.0**. The system's default Node must match before running package scripts. Install the pinned pnpm with `npm install --global pnpm@11.19.0` if necessary.

**For source-only work**, after confirming Node/pnpm versions, run `pnpm install --frozen-lockfile` only when dependencies are missing/changed and choose the affected package's unit, typecheck or frontend commands below. Do **not** bootstrap SQL/S3/Temporal or Kubernetes merely to run tests that do not use them.

**For a full isolated development session**, follow [development.md](development.md) and its stated native-proof limits before running `pnpm dev`. Do not copy release-lab Secrets into a development environment.

**For recovery on an existing legacy release cluster only**, the kind release lab is retired. Use [deployment testing](deployment-testing.md) for the native acceptance path and [Recovery-only navigation](../../infra/README.md#recovery-only-navigation) for read-only status and owned allowlist down. `pnpm stack:acceptance` remains a read-only gate on an existing cluster. The lab's historical local OAuth callback used `http://127.0.0.1:3000/api/auth/callback/github`, credentials in an ignored root `.env`, and a release Secret `game-runtime`. Those values must **never** be transplanted to another agent's dev slot. Neither release-lab recovery nor `pnpm db:migrate` should be casually combined with `pnpm dev` as one universal bootstrap sequence.

`pnpm stack:acceptance` is the read-only clean-clone gate. It refuses a foreign kubectl context, a non-loopback API bind, a port held by something other than this cluster, a failed `game-migrate` Job, a missing game Pod, an active Compose boot path, and a green health check that never saw a signed-in player. It does not reset the cluster. `--execute` and `reset` are refused. On the existing `kind-offscreen-release` the command exited 1 because it had no signed-in player, while anonymous `/api/me` was 401. A browser session on that origin could still read the saved story. That read is not a fresh-clone timing.

**Historical release-lab origin:** `http://127.0.0.1:3000`, with API on `127.0.0.1:3001` and `/api` proxied through the web server. **The dev-slot ports differ and are allocated per environment.** Entering the application sends anonymous users to sign-in and signed-in users to their saved drafts. Sign-in is Better Auth GitHub OAuth. Anonymous `/api/me` is unauthorized. There is no open-access player and no email/password sign-in. The older shared/lab Tilt development instructions in historical receipts do not describe the current root `pnpm dev` contract. Dev-slot Tilt sync/image ownership is undergoing DXK09 acceptance; [technical contract](../technical/platform/developer-environments.md#image-authority-and-source-sync). `pnpm stack:up` is retired. Deployment testing is [deployment-testing.md](deployment-testing.md), not a release Tiltfile. Neither environment authorizes paid model calls.

Inspection commands from the repository root:

```sh
git status -sb
pnpm dev:status        # owned dev environment, read-only
pnpm stack:status      # separate release/shared-stack status
```

The old baseline, test-database reset and focused integration commands are retired; do not execute them and do not use them as startup or frontend verification. See [disposable database checks](local-integration-tests.md#disposable-database-checks).

API, worker and migration commands read the root `.env`; existing process variables take precedence. The API validates database and auth configuration and checks PostgreSQL before listening. `APP_ORIGIN` must be an exact HTTPS origin or HTTP localhost origin. `API_HOST` and `API_PORT` default to `127.0.0.1` and `3001`. Keep these defaults locally; the web proxy targets that address. `API_INTERNAL_ORIGIN` is an optional server-only Next setting for authenticated page reads and must point to a trusted API. `API_PROXY_ORIGIN` is the optional Node-only Nest origin for Next's same-origin `/api` rewrite (defaults to the same loopback address); do not expose either via `NEXT_PUBLIC_*`. `OFFSCREEN_DOCUMENT_ROOT` enables the local immutable campaign-document store and should identify the same ignored private `data/` directory for every API instance that can serve a campaign. When enabled, `OFFSCREEN_DEFAULT_RULE_SOURCE` selects the checked-in/default rule-package source directory; startup validates and seeds its immutable objects before accepting stories. Without document storage, document operations return unavailable while existing SQL-owned stories continue to work. Deployment ingress/proxy configuration remains separate work.

In a manual **host-only** worker invocation, `TEMPORAL_ADDRESS` defaults to `127.0.0.1:7233`, `TEMPORAL_NAMESPACE` to `default`, and `TEMPORAL_TASK_QUEUE` to `offscreen-local`. This is **not** a dev-slot worker configuration: a slot is bound to its dedicated Temporal namespace and projected credentials. Run the worker separately only when a specific focused test requires it, not as a fallback after a failed owned `pnpm dev`. Requests remain saved while it is stopped. The preview page checks status briefly, then offers reloading; closing it does not cancel work. These plaintext local connection settings are not a hosted deployment configuration.

## Fast frontend workflow

For React/Next portfolio work, use [.agents/skills/frontend-engineering/SKILL.md](../../.agents/skills/frontend-engineering/SKILL.md) and the [client architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/architecture.md), plus the **one** selected Change. The [2026-11 frontend execution playbook](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/legacy-engineering/frontend-execution-playbook.md) is dated evidence, not the current executor. Root `pnpm dev` starts the owned Kind development lifecycle, **not** the release lab. It is unnecessary for a pure selector, Query/RHF component, Vitest or Storybook state.

Existing direct commands after dependency setup (use only when relevant):

```bash
pnpm --filter @offscreen/web dev          # One Next dev server if browser rendering is needed
pnpm --filter @offscreen/web typecheck    # Next typegen + incremental tsc, no Next production build
pnpm exec eslint apps/web/src/features/play/view.tsx  # A single touched file
```

`pnpm --filter @offscreen/web test:watch` is present in package.json. Run the Web suite with `pnpm exec turbo run test --filter=@offscreen/web`; it builds workspace dependencies but not Next. A script name is not a fresh test pass; this runbook does not record one. Do not treat those commands as still planned.

Keep pnpm's store and warm `.turbo`, `.next/dev`, `dist` and TypeScript incremental output. Use host-side Next/Node; Docker is required only for the actual PostgreSQL/Temporal integration step. Do not run `pnpm install` absent a changed lockfile/new checkout, or restart a successful dev/test watcher after each edit. Check one normal/negative behavior when its code boundary is complete, then batch expensive checks at architecture integration milestones. The retired focused integration route performs no SQL reset as frontend verification; see [Disposable database checks](local-integration-tests.md#disposable-database-checks).

## Local dependencies

The kind release lab is retired. For deployment testing, see [deployment-testing.md](deployment-testing.md). For recovery on an existing legacy cluster, see [Recovery-only navigation](../../infra/README.md#recovery-only-navigation) (`pnpm stack:status`, `pnpm stack:down` / `pnpm offscreen release down`).

Docker Desktop with its WSL 2 backend is the verified Windows path. A previous
startup failure was not a broken WSL installation or container data: stale
Windows AF_UNIX reparse points prevented Docker from renaming
`%LOCALAPPDATA%\Docker\run\sailor-ingest.sock` and
`%LOCALAPPDATA%\docker-secrets-engine\engine.sock`. If the backend reports that
either socket "cannot be accessed by the system," quit every Docker Desktop
process and run `pnpm infra:repair`. The guarded command renames both transient
parent directories in the same stopped state, keeps timestamped recoverable
backups, and restarts Docker Desktop. It recreates them. Do not reinstall Docker or WSL,
reset container data, or clean only one directory first; the first failed
restart creates another socket that becomes stale before the second repair.

`wsl --update` confirms that this workstation's Store WSL is current, and its
kernel, DNS and outbound HTTPS are healthy. Docker Engine may also be installed
directly in `Ubuntu-24.04` as a recovery option. Docker Desktop remains the
normal development runtime for the kind lab.

On a legacy release cluster that still exists, loopback port-forwards may expose application PostgreSQL on localhost:5432, Temporal on localhost:7233, and optional Redis on localhost:6379 when the release provides them. `stack:down` removes app workloads while keeping cluster data policies described in [deployment and compatibility](https://github.com/DenisSkulovic/offscreen-rpg/blob/c22c0f4140955ed575e6301829c4ddd285e29def/docs/technical/platform/deployment-and-compatibility.md#local-development). The PostgreSQL database/user are `offscreen`; the checked-in password `local-development-only` is only for this loopback-bound development service. The API admits requests in PostgreSQL; the application worker relays their outbox notices and executes scripted preview workflows in Temporal. `REDIS_URL` enables version-addressed public snapshot caching; omitting it keeps the same application behavior without a cache.

Neither release-lab recovery nor an independently owned development session via `pnpm dev` is a restore rehearsal; they are distinct workflows. The untested checklist is [Release and restore readiness](release-restore-readiness.md). CI uses a GitHub-hosted Postgres service and does not require a local cluster. Local startup is verified on Windows through Docker Desktop's WSL 2 backend. After installing Docker, reopen terminals so the CLI and credential helper are available on PATH. The scripted opening integration suite exercises saved-request processing and duplicate delivery after worker restart.

Repository launchers also resolve Docker Desktop's standard Windows CLI path directly when their inherited process PATH is stale. CLI discovery uses `docker --version` and does not contact the daemon; a stopped backend, inaccessible named pipe or Docker configuration permission error is therefore reported as that actual runtime failure rather than “Docker CLI was not found.”

The old focused integration reset route is retired; do not invoke its executable or use a published development/release database port for disposable tests. See [Disposable database checks](local-integration-tests.md#disposable-database-checks). Historical infrastructure lifecycle commands included `pnpm stack:preflight`, retired `pnpm stack:up` / `pnpm stack:reset`, and recovery `pnpm stack:status` / `pnpm stack:down`.

## Game Authority seam

`apps/game-authority` is a separate process for one operation: the owned story snapshot read and one scripted resolution admission. The lab release can run it as a Pod when configured for distributed mode. Leave `GAME_AUTHORITY_MODE` unset on host API processes and the API keeps the embedded in-process writer for that seam. The lab release requires `GAME_AUTHORITY_MODE=distributed`; `GAME_AUTHORITY_MODE=compose` is rejected. Set `GAME_AUTHORITY_MODE=distributed` only together with `GAME_AUTHORITY_ORIGIN` and `GAME_AUTHORITY_SERVICE_TOKEN` on the API, and the same token on the Game Authority process. Nest still checks the browser session, then calls `/internal/v1`. A failed call does not fall back to a second SQL write. The process has no `/api` route, no start route, and no publication route. Do not put it on the public gateway. No model call is part of this seam.

## Checks and boundaries

Checks are optional under the [verification policy](../../.agents/rules/verification.md); choose a focused command when it answers a concrete question. `@offscreen/storyteller/tasks` prepares and validates opening, continuation, consequence and report tasks. Provider-free fixtures and real-provider execution are separate paths. Hosted structured-output and mechanical play have historical live evidence in the [connected proof](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/legacy-engineering/connected-poc-proof.md); that does not establish every schema, scenario or recovery path. Ordinary checks must keep live inference disabled.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm docs:check
```

The API test compiles with TypeScript's decorator metadata, boots Nest against an ephemeral HTTP port, checks routing and closes the app. Configuration tests reject invalid ports without exposing their values. Game and Storyteller packages also contain pure-policy tests. Inspect the selected script before running it; suites that consume compiled output need fresh affected builds.

`/healthz/live` indicates process liveness; `/healthz/ready` checks PostgreSQL connectivity. Neither verifies schema compatibility, OAuth provider availability or workflow recovery. `/api/me` requires a valid database session and returns only the user's ID, name and email. All API responses use `Cache-Control: no-store`; authenticated draft pages are rendered dynamically with uncached API reads.

`packages/config` exports shared compiler settings. Domain interface packages (for example `@offscreen/story-interface`) contain browser-safe transport validation and types; `packages/story-engine` contains owned use cases, transactions and revision checking, independent of HTTP frameworks. API configuration stays with its consumer. Workspace imports must use package names/exports, not reach across directories into another package. `packages/workflows` owns deterministic Temporal orchestration; worker Activity bindings call story-engine operations.

Disposable database suites are [Local integration tests](local-integration-tests.md). They are not part of the ordinary check list above. `pnpm test` remains usable without PostgreSQL.

## PostgreSQL component

`checkConnection()` performs a real query; it does not check schema compatibility. Run migrations as a separate deployment operation, never implicitly on API startup. Run `pnpm test:db` only with separate authorization for an explicitly assigned isolated disposable PostgreSQL instance and its `postgres` superuser connection in `DB_TEST_ADMIN_URL`. Verify endpoint, administrative identity, instance custody and absence of another suite before connecting; a database name or loopback address alone does not establish custody. The fixture creates randomized databases and roles and drops only its recorded names. Never point it at development, release, shared, customer or production resources; no retry after unknown commit. See [PostgreSQL component](local-integration-tests.md#postgresql-component).

## Identity checks

Current identity tests (`pnpm test:auth`) are provider-free and exercise configuration, disabled email routes and ephemeral loopback API startup; they do not require a fixed auth test database or complete a real GitHub token exchange. See [Identity checks](local-integration-tests.md#identity-checks). Do not use shared, development, release, customer or production databases for integration tests. The removed connected story suite remains historical.

## Local live Story mode without OAuth

This heading is not an ordinary no-spend check, and it contains no live command. The persistent database is `offscreen_story_local`. An uncertain provider delivery stops further admission. Recovery is a separate procedure in [Uncertain work recovery](uncertain-work-recovery.md); this page does not repeat a provider send. The paid procedure, including the rule that merely launching makes no inference call, is [Explicitly authorized paid rehearsal](https://github.com/DenisSkulovic/offscreen-rpg/blob/9bde074ecb97b2b6bd1126bbd04cf33d345951ff/docs/runbooks/local-storyteller-rehearsal.md#explicitly-authorized-paid-rehearsal). Normal non-loopback application startup still requires real authentication.

## Headless play and agent operation

Headless play is part of the paid local Story path. Read-only commands never dispatch inference, and billable commands fail closed without `--confirm-live`. The procedure is [Headless play and agent operation](https://github.com/DenisSkulovic/offscreen-rpg/blob/9bde074ecb97b2b6bd1126bbd04cf33d345951ff/docs/runbooks/local-storyteller-rehearsal.md#headless-play-and-agent-operation). Do not use it as a startup or test step.

## Profiled storyteller rehearsal

This rehearsal is authored and offline. It creates no live funding allowance and does not enable provider execution. Follow [Profiled storyteller rehearsal](https://github.com/DenisSkulovic/offscreen-rpg/blob/9bde074ecb97b2b6bd1126bbd04cf33d345951ff/docs/runbooks/local-storyteller-rehearsal.md#profiled-storyteller-rehearsal) after the provider-free Chamber launcher. It is not the paid Story path.

## Mechanical rehearsal

No live key or provider call is needed. The steps are [Mechanical rehearsal](https://github.com/DenisSkulovic/offscreen-rpg/blob/9bde074ecb97b2b6bd1126bbd04cf33d345951ff/docs/runbooks/local-storyteller-rehearsal.md#mechanical-rehearsal).
