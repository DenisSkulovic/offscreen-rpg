# Development observability | optional per-checkout Grafana stack

**Provisional local development use** (owner authorized 2026-12-08). Not a release or production route, and not fully qualified.

- **Seen working** (2026-12-08, scripted model): a story played in the browser, the Worker's activity records in Loki, and runtime metrics for API, Web and Worker in Grafana. Group start, stop, restart, several recovery cases and the client certificate checks ran on real Docker.
- **Not yet qualified:** shutdown ordering, backend outages with the Worker, the remaining dashboard checks, resource measurements over time, and any run with a live model. Joint G1-G4 has not passed ([obligations](../technical/platform/verification-programmes.md#graf-d01-d1-qualification-obligations-2026-12-07), [results](../../work/changes/open/grafana-observability/graf-d01-04-qualification/PROOF.md)).
- **Known quirks:** the launcher may occasionally refuse with `docker-command` (a WSL to Docker connection fault; run the command again). On a busy machine an application may start with export off even though the group is healthy (restart that application). The Worker's last `worker stopped` record may not arrive.

The platform guarantees are owned by [native local observability](../technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07). The stack is Collector, Prometheus, Loki, Tempo and Grafana in Compose. The API, Web and Worker stay on the host. Nothing here starts or needs Kubernetes.

## Before the first start

- The checkout is already set up for [host development](development.md#first-time-in-a-checkout).
- Memory: at least 4 GiB available beyond what is already running, in Windows, WSL and Docker (see [resources](#resources-disk-and-retention)). Disk: at least 5 GiB free.
- The five pinned images in `compose.observability.yaml` are present locally; `up` never pulls them.
- Docker has a free network subnet. `all predefined address pools have been fully subnetted` means it has none. `docker network ls` shows what holds them; remove only networks you know are yours and unused. Nothing here removes them for you.

## Setup

```sh
pnpm dev:service observability setup <otlp-port> <grafana-port>   # once per checkout; no Docker action
```

- Both ports are explicit, distinct, in 1024..65535, and must not collide with this checkout's base or other optional service ports. Both publish on `127.0.0.1` only. No other backend port is published.
- Setup writes ignored private files: `.env.observability.ports`, `.env.observability.grafana` and `.offscreen-dev-runtime/observability/` (this checkout's CA, server and client TLS identity, the metrics scrape password and the group lock).
- Setup never overwrites or adopts. A partial setup is left in place and refuses reuse. Inspect and preserve it; do not delete it to retry.
- Each checkout has its own Compose project, ports, network, certificates, passwords and four named data volumes (metrics, logs, traces, Grafana). Never copy files between checkouts.
- The certificates are valid for 365 days. Nothing rotates them.

## Daily commands

```sh
pnpm dev:service observability up
pnpm dev:service observability ps
pnpm dev:service observability logs
pnpm dev:service observability stop
pnpm dev:service observability restart
```

| Command   | Intended behavior                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `up`      | Validates configuration, credentials and ownership, starts exactly the five services and waits (60 s), then checks Grafana health (30 s). Success reads `group started; Grafana ready`.  |
| `ps`      | Name, ID, state and health of each member. Collector and Grafana show `port=` when running and `configured-port=` otherwise; neither proves the endpoint answers. Read-only.             |
| `logs`    | Last 200 lines of each present member. Read-only.                                                                                                                                        |
| `stop`    | Stops this checkout's running members (30 s stop timeout). Containers and data are kept. With no group it succeeds and does nothing.                                                     |
| `restart` | Requires all five members to exist. For a partial group use `up`. Changed configuration or credentials that need a recreate also need `up`; `restart` does not reload environment files. |

- `up`, `stop` and `restart` hold one group lock; a concurrent mutating command is refused.
- A failed or timed-out start leaves the partial group in place. Use `ps` and `logs`, correct the cause, then run `up` again. Nothing is cleaned up for you.
- `up` never pulls (`--pull never`). If an image is missing, pull the exact digest named in `compose.observability.yaml` yourself.
- Before a `git pull`, checkout or merge that can replace mounted configuration, dashboard or rule files, run `stop` while the group is still verifiably yours.

## Pulling changes to mounted files

The containers read their configuration, dashboard and rule files from this checkout. To take a change to any of them:

1. Stop the applications (Ctrl-C on `pnpm dev`). The dev watcher can otherwise restart them on new code while the containers still run the old files.
2. Run `pnpm dev:service observability stop`.
3. Pull.
4. Run `pnpm dev:service observability up`, then start `pnpm dev`.
5. Check that the change took effect.

Starting again is not proof that it did. On this machine a container [may keep the old file content until it is recreated](#recovery-and-refusals), and `up` or `restart` does not recreate a container because a mounted file changed. If the old behaviour remains, stop there: no supported command recreates the group. Keep the volumes and ask the owner to authorize recreating your own containers.

## Signing in to Grafana

Open `http://127.0.0.1:<grafana-port>`. There is no anonymous access or sign-up. The user is `admin`; the generated password is `GF_SECURITY_ADMIN_PASSWORD` in `.env.observability.grafana` at the checkout root. Local development accepts any non-empty value of letters, digits, `_` and `-` there (it must differ from the metrics password); `setup` still generates a strong one.

- Open that file yourself in a local editor. Do not paste it into a chat, agent session, issue, command line or log, and do not have an agent read it.
- `docker inspect` output and a rendered Compose configuration can contain it. Do not share either.
- Grafana keeps the initial password in its data volume. Editing the file does not change it; a change needs Grafana's own password operation. No rotation or reset procedure is supported or qualified.
- The metrics scrape password is a separate credential for Prometheus. You do not need to read it.

## Enabling application export

1. Run `up` and confirm the Collector is running with `ps`.
2. Restart the application normally: stop `pnpm dev` with Ctrl-C and start it again.

The launcher checks the group before starting each application (API, Web and, when story play is configured, the Worker) and sets the exporter variables itself. Do not set `OTEL_*` or TLS variables by hand; the launcher discards ambient ones.

- If observability is not configured, stopped, foreign or invalid, the application still starts, export stays off, and a configured but unusable group produces a short local diagnostic. Local application logs are unaffected.
- To turn export off, stop the group and restart the application.
- An already enabled application keeps running through a backend outage. Export is best-effort: data can be lost, and this is not an audit record.

## Health is not data

`Grafana ready` proves only that Grafana and its own database answer. It says nothing about TLS delivery, the other backends or whether application data arrives.

To confirm data, generate ordinary local traffic, allow at least one 15 s metric interval, then look in Grafana (dashboard folder `Offscreen`):

| Where                       | What to check                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `Offscreen \| Overview`     | Last runtime sample age, backend scrape success (1 succeeded, 0 failed), and the [HTTP and gameplay panels](#http-and-gameplay-panels). |
| `Offscreen \| Node runtime` | Per-process event loop utilization (not CPU), observed fresh heap (not RSS), [database connection pools](#database-pool-panels) and [query durations](#postgresql-query-panels). Filter by `job` and `instance`. |
| `Offscreen \| Telemetry`    | Metric points and log records per second at each pipeline stage. No exact loss figure.                          |
| Explore, Prometheus         | `up` for backend scrapes, and application runtime series.                                                       |
| Explore, Loki               | `{service_name="game-api"}` or `{service_name="game-worker"}`. Request IDs and activity names are structured metadata, not labels. |

The admitted producers are `game-api`, `game-web` and `game-worker` in `development`; the [admitted records](../technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) are listed in the platform contract. Web sends runtime metrics; do not expect Web log records. `activity completed` means the Activity returned, not that the story or payment step succeeded; its `outcome` says what was decided. Tempo holds the API's [request traces](#request-traces); there are no other application traces and no dependency diagnostics in this scope. **Not verified:** the exact LogQL filter for a request ID against the running pipeline.

Every request ends in exactly one of `request completed`, `request failed` or `request aborted`. An aborted record means the response did not finish: usually the client left, but a server that drops its own response, or shuts down with it open, looks the same. Without a `status`, no response headers were sent; with one, the response had started. It does not say whether the work behind the request was done: check the current state before retrying a command.

```logql
{service_name="game-api"} |= "request aborted"
{service_name="game-api"} |= "request aborted" | status=""
```

The second finds requests that ended before any response. **Not verified:** neither query against a running Loki.

Two API warnings concern story play (`{service_name="game-api"} | severity_text="warn"`; neither carries a story, request or error field):

| API warning | Meaning |
| ----------- | ------- |
| `story play attempt start failed; left to the reconciler` | The command was admitted, but the request could not start its Workflow. The Worker's reconciler retries; look for the Worker's `activity` records, and for `story play reconciliation of a row failed`. |
| `redis connection error` | An API Redis connection failed. It repeats on every reconnect attempt, so count it as an outage in progress, not as separate faults. Live progress hints and previews may stop; reload to read the current state. |

### Request traces

Each API request is one trace. Its root span has method, route template, status and whether the response completed. Under it are [child spans](../technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) for the session check and for story quotes, commands, reads and the request to start an attempt. Time outside those spans is not broken down: there are no database, Redis or Temporal spans.

A child's `returned` means the call came back, not that it succeeded: a refusal is returned too. `story.request_attempt_start` returning does not mean a Workflow started; look for the `story play attempt start failed; left to the reconciler` record and the Worker's `activity` records.

- From a log: in Explore with Loki, open a `game-api` record and use **Open trace** beside `trace_id`.
- From a trace ID to its records: `{service_name="game-api"} | trace_id="<id>"`.
- To find abandoned requests in Tempo: `{ span.offscreen.http.outcome = "aborted" }`.
- A trace can be fetched by ID within seconds; Tempo's search may lag behind it.

Taking the change that added traces needs the [steps for mounted files](#pulling-changes-to-mounted-files). An older Collector drops **every** log record of a traced request and has nowhere to put the spans, and an older Grafana has no **Open trace** link. To check: call the API, then find its `request completed` record in Loki with the link beside `trace_id`. The change that added child spans needs the same steps; an older Collector drops every child span. To check it, call `GET /api/me` signed in and see `auth.verify_session` in the trace.

**Seen** (2026-12-09): traces read back from a throwaway pinned Tempo by ID, and their records from Loki, fed by the built API code; the link's configuration loaded by a throwaway pinned Grafana. Child spans were read back the same way from a throwaway pinned Tempo. **Not verified:** the link clicked in Grafana, either query above in a running Grafana, and traces from the running applications.

### Database pool panels

Each line is one pool of one process: `job` (API or Worker), `instance` and pool (`runtime`, or `admin` for local Admin).

- **Used is "not idle"**, including connections still opening. It does not mean a query is running.
- An unused pool shows 0 entries: connections open on demand and close after 30 seconds idle.
- **Waiting above 0** with utilization at 100% means callers are queueing for that pool. Readings are 15 seconds apart, so short waits are missed; no waiting in the panel is not proof of none.
- These are the application's pools, not PostgreSQL's connection limit or other clients of the server.
- A stopped process disappears after 60 seconds. Nothing is shown as zero in its place.

### PostgreSQL query panels

Queries per second, p50 / p95 and mean, one line per process (`job`, `instance`), measured by the API's and Worker's own `pg` client in `development`.

- **There is no failure signal.** Failed and successful queries are counted alike. A refused connection or an exhausted pool is not counted at all: look at the pool panels and the logs.
- A duration leaves out waiting for a pool connection and includes waiting behind another query on the same connection.
- Each statement counts, `begin` and `commit` included. All pools of a process are one line.
- The smallest bucket is 1 ms, so p50 and p95 below that are estimates inside it. Read the mean there.
- A change to the Collector file or a dashboard needs the [steps for mounted files](#pulling-changes-to-mounted-files): an older Collector drops every query point.

### HTTP and gameplay panels

**HTTP panels** read the API's request duration histogram in Prometheus (`http_server_request_duration_seconds_count`, `_sum` and `_bucket`; labels `http_request_method`, `http_response_status_code`, `offscreen_http_outcome` and, for a listed route, `http_route`). The aggregate panels count health probes, streams and ordinary requests together.

A change to `dev/collector.yaml` needs the [steps for mounted files](#pulling-changes-to-mounted-files): an older Collector drops every request metric that has a route.

| Panel | What it shows |
| ----- | ------------- |
| API completed requests per second | Responses that finished, whatever their status. |
| API 5xx responses per second | Completed responses with status 500 or higher. |
| API duration of all completed responses p50 / p95 | Every route together. Estimated from buckets. A completed stream counts its whole lifetime. Above 10 s reads as 10 s. |
| API aborted requests per second | Responses that never finished. A browser closing a live story stream is one, so this is not a fault count. |
| API requests per second by method and route | Completed and aborted together. `unclassified` had no listed route. |
| API response duration p95 by method and route | Completed responses of listed routes, without the two health routes and the two event streams (`/api/stories/:storyId/events`, `/api/dev/stories/:storyId/events`). |
| Recent API 5xx diagnostic records | From Loki, newest first, at most 100 of each: terminal request records with status 500 or higher, and `request exception` records with their code. One failure usually appears as both, with one request ID. |

- Rates miss the first observations of each new method, route, status and outcome combination after an API start, so a single rare event may read as zero or not appear. The 5xx diagnostic records show it, as does the `_count` series itself.
- With export off, or after an outage, there is no data. That is unknown, not zero.

**Gameplay panels** count and summarize the log records in Loki. These are estimates: export is best-effort and Loki keeps 72 hours. They describe events that were observed, not what a story or settlement is now. **No data is unknown, not zero**, including on the failure panels. Time buckets are at least one minute.

| Panel | What it shows |
| ----- | ------------- |
| Worker activity duration p95 by activity | `durationMs` of `activity completed`; failed and cancelled executions are not included. |
| Worker technical failures by activity | `activity failed`, counting each retry. |
| Business outcomes reported per interval | `outcome` by activity, including `held` and `blocked`. |
| Reconcile failed-row observations per interval | The sum of `failed` over reconcile passes, not a number of distinct rows. |
| Recent held, refused, blocked and failed reconciliation records | The newest such records, at most 100 of each of the four kinds. |

**Seen** (2026-12-09): the HTTP queries and both 5xx record queries against a throwaway pinned Collector, Prometheus and Loki fed by the built API code; the gameplay queries against a throwaway pinned Loki holding synthetic records. **Not verified:** the panels drawn in a running Grafana, and any of these queries over data from the running applications.

Further queries for held settlements and reconciliation, in Explore with Loki. **Not verified:** neither these queries against a running Loki nor delivery of the outcome, reason and count fields from a running Worker.

```logql
{service_name="game-worker"} |= "activity completed" | activity="closeFinance" | outcome="held"
sum by (reason) (count_over_time({service_name="game-worker"} |= "activity completed" | activity="closeFinance" | outcome="held" [1h]))
{service_name="game-worker"} |= "activity completed" | outcome=~"refused|blocked"
{service_name="game-worker"} |= "activity completed" | activity="reconcile" | failed>0
sum(sum_over_time({service_name="game-worker"} |= "activity completed" | activity="reconcile" | unwrap failed [1h]))
{service_name="game-worker"} |~ "story play reconciliation of a row failed|activity failed"
```

- A hold is reported when `closeFinance` returns it. A hold that stays held is not reported again: reconcile counts only `holdsResolved`. No data therefore does not mean nothing is held.
- A hold the reconciler classifies itself has no record or reason of its own; it is part of `attemptsClosed`, which mixes `held` with `failed_known`.
- `failed` counts rows that threw in one pass; the same row can fail again in the next pass, so a sum is not a number of broken rows.
- There is no per-attempt correlation yet: no record names the story or attempt. To investigate one, use the database or Temporal history.
- A pass that cannot run at all is `activity failed` with `activity="reconcile"` and no counts.

## Stale, absent, zero and off

| What you see                                       | Meaning                                   |
| -------------------------------------------------- | ----------------------------------------- |
| A measured `0`                                     | A real zero value.                        |
| Growing sample age; runtime sample older than 60 s | Stale, treated as absent.                 |
| No data or no series                               | Unknown. Not zero and not healthy.        |
| Scrape success `0`                                 | Prometheus could not scrape that backend. |

After an application restart, the new process has a new instance ID and the old series goes stale. Grafana alone cannot tell "export off" from "export failing": check the launcher's diagnostic and `observability ps`. Recent telemetry is also not application readiness.

## Resources, disk and retention

| Item                     | Value                                                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Memory ceilings          | Collector 512, Prometheus 384, Loki 384, Tempo 512, Grafana 512 MiB (2304 MiB total)                                                   |
| Steady memory target     | At most 1.25 GiB sampled total; a target, not a qualified measurement. Grafana was once seen at 467 of its 512 MiB.                    |
| Headroom before starting | One group: 2304 + 1536 MiB, plus the database, applications and anything else running. Two groups: 2 x 2304 + 1536 MiB, plus the same. |
| Disk                     | At least 5 GiB free before starting; stop below 2 GiB                                                                                  |
| Available memory floor   | Stop when WSL or the Docker engine has less than 1536 MiB available (available, not total)                                             |
| Retention                | Metrics 7 days or 3 GB; logs and traces 72 hours                                                                                       |
| Container logs           | 10 MB x 2 files per service                                                                                                            |

These are operator checks; do not assume the launcher enforces headroom or disk. Named volumes and time retention are not size quotas, so volumes can grow past expectations. Read the Windows host, WSL and Docker figures separately (`free -m` and `df -h` show WSL, not Docker's data disk). Under pressure, stop this group; do not stop other jobs, prune, or change limits or retention.

## Recovery and refusals

`ps`, `logs` and `stop` do not depend on the credentials being valid. While the launcher can still prove ownership, they work with:

- an expired but unchanged certificate;
- a missing client key (it is not mounted in a container);
- a missing or invalid `.env.observability.grafana`;
- malformed configuration of an unrelated optional service;
- a partial group.

In the credential and configuration cases, `up`, `restart` or application export refuse or stay off until corrected.

All commands, including `ps`, `logs` and `stop`, refuse before changing anything when ownership cannot be proven:

- wrong or unaccepted Docker context or engine;
- foreign, duplicate or ambiguous container, volume or network, or an extra holder or attachment;
- unexpected image, user, port, mount or mount destination;
- a mounted source file that is missing, mounted from another path, or (where Docker reports an inode) replaced; or missing port metadata or group lock.

What identifies a mounted file depends on how Docker reports it; see [bind-source identity](development.md#docker-engine-and-bind-source-identity-wsl2-and-docker-desktop). For a `\\wsl.localhost\...` source, which Docker Desktop reports here, the exact path identifies it, so a file rewritten at that path (by `git checkout` or a pull) is accepted and the container may keep the old content until recreated. Certificates, keys and passwords are still content-checked at activation. A refusal is intentional and there is no recovery command. Preserve the named volumes and the identity files, and ask the owner to authorize recovery of exactly your own resources.

- Nothing rekeys, resets, repairs, adopts or deletes automatically. Do not use `down -v`, `--remove-orphans` or any prune, do not delete volumes or the runtime directory, and do not create placeholder files to get past a refusal.
- No procedure exists for re-enrolling expired or damaged credentials or for recreating a group after a mounted file was replaced.

## Limits

- Local development only. A same-user or Docker-authorized operator can read the credentials; traffic inside the private Compose network is plain HTTP with Basic auth for the Grafana scrape.
- Loopback ports do not isolate checkouts from each other as browser trust domains.
- No release, production or capacity claim, and no alerting.
- Retention over days, backend outage recovery and behavior under sustained load are **not qualified**.

## Optional Phoenix trace UI (OBS-01)

**Provisional local development use**; native container qualification is NOT RUN ([proof](../../work/changes/archive/2026-12/agent-observability/2026-12-09--obs-01-phoenix-service/PROOF.md)).

Phoenix is an optional authenticated trace UI for agent development. It is **not** part of the Grafana observability group above: separate Compose project, credentials, and launcher path. `pnpm dev` does not start Phoenix. When agent ingest is configured and the owned pair is running, the story Worker alone may receive optional agent metadata tracing (see below).

### Setup

```sh
pnpm dev:service phoenix setup <port>   # once per checkout; no Docker action
```

The port is explicit, in 1024..65535, and must not collide with this checkout's base, worker health or other optional service ports. Setup writes ignored private files `.env.phoenix.ports` (project identity and `PHOENIX_PORT`) and `.env.phoenix` (signing secret and initial admin password only). Setup never overwrites or adopts partial state.

### Daily commands

```sh
pnpm dev:service phoenix up
pnpm dev:service phoenix ps
pnpm dev:service phoenix logs
pnpm dev:service phoenix stop
pnpm dev:service phoenix restart
```

| Command | Intended behavior |
| --- | --- |
| `up` | Validates private configuration and ownership, starts the Phoenix and HAProxy members, waits up to 60s for `GET /arize_phoenix_version` on the loopback port to return exactly `22.1.0` (readiness only, not continuous authentication proof), then requires both members running. |
| `ps` | State of both members; the relay line includes `port=` when running. Read-only. |
| `logs` | Last 200 lines of both members. Read-only. |
| `stop` | Warns that stored traces and native API keys are lost, stops both members, verifies both are exited or created. With no group it succeeds and does nothing. |
| `restart` | Same data-loss warning as `stop`, restarts both members, same bounded version wait as `up`, verifies both are running. |

Open `http://127.0.0.1:<phoenix-port>`. Initial admin password is `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD` in `.env.phoenix`; treat it like any other generated local secret (local editor only, never paste into chat or logs).

### Retention and session storage

The working store is SQLite on tmpfs inside the Phoenix container (192 MiB cap on `/data`). **Stop and restart discard it**, including traces and API keys created in the UI.

Native policy is `PHOENIX_DEFAULT_RETENTION_POLICY_DAYS=7` with a **weekly** sweep (Sunday midnight in the container). A trace can therefore remain for **up to about 14 days** while the session keeps running; do not read that as a guaranteed seven-day maximum or a promise of seven days of retention.

### Refusals

All commands refuse before mutating anything when ownership cannot be proven (wrong context, foreign or partial pair, extra network holder, unexpected image, port, mount, memory or tmpfs limit, network ID or hardening). Phoenix Compose and Docker inspection paths are time-bounded so a hung daemon cannot block the launcher indefinitely. There is no automatic cleanup, volume adoption or `down`. Preserve your own containers and networks; recovery is deliberate owner maintenance.

Run lifecycle commands from one terminal at a time: nothing locks the pair between its inspection and the action.

Known, cause unknown (seen once, 2026-12-09, not in six later runs): `stop` stopped both members and then refused its own follow-up inspection with `docker-command`. Nothing is falsely reported as done; check with `ps`. If it recurs, record which Docker subcommand failed, without its output, before changing anything. Do not add a retry or loosen the ownership check to hide it.

Not yet shown on real containers: egress and relay refusal on the current source, the memory and storage limits under load, login, API key and ingest, retention expiry, a full store and the browser. Do not send ordinary application or protected content to this service before those are qualified.

### Agent metadata tracing (Phoenix ingest, OBS-03)

**Provisional local development use**; end-to-end ingest proof in owned Phoenix is NOT RUN (OBS-06).

1. Run `pnpm dev:service phoenix up` and wait until `ps` shows both members running on your configured loopback port.
2. Open `http://127.0.0.1:<phoenix-port>`, sign in as `admin@localhost` with the initial password from `.env.phoenix`, set a new password when prompted, and create a **system** API key in Settings.
3. Save exactly `PHOENIX_API_KEY=<key>` in `.env.phoenix.ingest` at the checkout root (`chmod 600`). The file must contain that key only.
4. Restart `pnpm dev` (or `pnpm dev:scripted`) so the Worker is launched again.

The launcher checks ownership and running state once at Worker startup. It sets `AGENT_TRACING_ENDPOINT=http://127.0.0.1:<phoenix-port>/v1/traces` and `AGENT_TRACING_API_KEY` from the ingest file only for the story Worker, immediately before `exec`. Do not set those variables by hand. Missing ingest, stopped or foreign Phoenix, or invalid configuration prints `dev: agent tracing is off (Phoenix is not running or its configuration is invalid); starting without it` and the Worker starts without tracing.

**Stop and restart of Phoenix discards session storage**, including UI-created keys; create a new system key and rewrite `.env.phoenix.ingest` before expecting ingest to work again. The ownership check is a startup observation, not a guarantee the port still answers later.

Each Activity span is a separate trace grouped by attempt in Phoenix; loss is possible and is not retried. No story text, prompts, tool I/O or error bodies are sent.

---

The older Kubernetes stack is a separate system with its own [Kubernetes observability runbook](kubernetes-observability.md), retained for its authorized recovery scope. It is not part of this route, and nothing on this page applies to it.
