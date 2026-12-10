# Observe the local system

**Guide.** Run this checkout's observability group (Collector, Prometheus, Loki, Tempo and Grafana in Docker Compose), send the API, Web and Worker telemetry to it, and read the dashboards. **Reader:** a contributor whose checkout [runs locally](fresh-clone-bootstrap.md).

What the group guarantees is in the [development group requirements](../../infra/platform/observability/REQUIREMENTS.md#development-group); its configuration and dashboards are in [`infra/platform/observability/`](../../infra/platform/observability/README.md) and [`compose.observability.yaml`](../../compose.observability.yaml), which also sets each container's memory ceiling. Tracing the Storyteller's agent work is a separate tool: [trace agent work with Phoenix](agent-tracing.md).

## Prerequisites

- The checkout runs locally ([run Storyhand locally](fresh-clone-bootstrap.md)).
- About 4 GiB of memory available beyond what already runs, in Windows, WSL and Docker each (`free -m` and `df -h` show WSL only, not Docker's data disk), and at least 5 GiB of free disk.
- The five images pinned in `compose.observability.yaml` pulled locally: `up` never pulls. Pull a missing one by the exact digest named there.
- A free Docker network address pool. `all predefined address pools have been fully subnetted` means there is none; `docker network ls` shows what holds them. Remove only networks you know are yours and unused.
- `<otlp-port>` and `<grafana-port>`: two free host ports, different from each other and from the checkout's other ports.

## Steps

1. Set up the group once per checkout. It writes private, Git-ignored files (`.env.observability.ports`, `.env.observability.grafana` and `.offscreen-dev-runtime/observability/`) and makes no Docker change:

   ```sh
   pnpm dev:service observability setup <otlp-port> <grafana-port>
   ```

   It refuses if any of those files already exists. Its certificates are valid for 365 days and are not rotated.

2. Start the group:

   ```sh
   pnpm dev:service observability up
   ```

   It starts the five services, waits for them, then checks Grafana. Success prints `group started; Grafana ready`.

3. Restart `pnpm dev` (Ctrl-C, then start it again). At start, the launcher checks the group and turns export on for the API, Web and Worker. Do not set `OTEL_*` or TLS variables yourself; the launcher discards them. If the group is not running or not usable, the applications still start, with export off and a short message.

4. Open `http://127.0.0.1:<grafana-port>` and sign in as `admin` with the password `GF_SECURITY_ADMIN_PASSWORD` from `.env.observability.grafana`. Open that file yourself in an editor; do not paste it anywhere or let an agent read it. Editing the file later does not change the password: Grafana keeps the first one.

5. Day to day, the group takes these commands. `ps` and `logs` only read. `stop` keeps containers and data. `restart` needs all five members; after a configuration change use `up`.

   ```sh
   pnpm dev:service observability ps
   pnpm dev:service observability logs
   pnpm dev:service observability stop
   pnpm dev:service observability restart
   ```

   To turn export off, stop the group and restart `pnpm dev`.

### Pulling changes to mounted files

The containers read their configuration, dashboard and rule files from the checkout. To take a change to any of them:

1. Stop the applications (Ctrl-C on `pnpm dev`).
2. Run `pnpm dev:service observability stop`.
3. Pull, check out or merge.
4. Run `pnpm dev:service observability up`, then start `pnpm dev`.
5. Check that the change took effect, for example that a changed dashboard shows its new panel.

A container may keep the old file content until it is recreated, and `up` and `restart` do not recreate it. If the old behavior remains, stop there and keep the volumes; no launcher command recreates the group.

## Result

Generate some local traffic, wait at least one 15-second metric interval, then look in the Grafana folder `Offscreen`. `Grafana ready` alone does not show that data arrives.

| Where | What to see |
| --- | --- |
| `Offscreen \| Overview` | A recent runtime sample, backend scrape success 1, and the HTTP and story writing panels |
| `Offscreen \| Node runtime` | Event loop utilization, heap, database connection pools and query durations per process; filter by `job` and `instance` |
| `Offscreen \| Telemetry` | Metric points and log records per second at each pipeline stage |
| Explore, Loki | `{service_name="game-api"}` and `{service_name="game-worker"}` records. Web sends metrics only |
| Explore, Tempo | One trace per API request, with child spans for the session check and story calls |

### Reading the data

- **No data is unknown, not zero or healthy.** Export is best-effort, and a stopped or restarted process leaves a stale series (older than 60 s). A measured `0` is a real zero. Grafana cannot tell "export off" from "export failing": check `observability ps` and the launcher's message.
- **Requests.** Every API request ends in one record: `request completed`, `request failed` or `request aborted`. Aborted means the response did not finish, usually because the client left; without a `status` no response had started. Neither says whether the work behind the request was done: check the current state before retrying.
- **Activities.** `activity completed` means the Activity returned, not that the step succeeded; its `outcome` says what was decided. Records name no story or attempt: to follow one, use the database or Temporal history.
- **Pools and queries.** A pool's "used" includes connections still opening. Waiting above 0 at 100% utilization means callers queue; readings are 15 s apart, so short waits are missed. Query panels count failed and successful queries alike and include `begin` and `commit`; a refused connection is not counted.
- **Rates** miss the first observations of each new label combination after an API start. The 5xx record panel shows single rare failures.

Useful queries in Explore with Loki (`<trace-id>` is a trace ID copied from a record):

```logql
{service_name="game-api"} |= "request aborted" | status=""
{service_name="game-api"} | trace_id="<trace-id>"
{service_name="game-api"} | severity_text="warn"
{service_name="game-worker"} |= "activity completed" | activity="closeFinance" | outcome="held"
{service_name="game-worker"} |= "activity completed" | outcome=~"refused|blocked"
{service_name="game-worker"} |~ "story play reconciliation of a row failed|activity failed"
```

In Tempo, `{ span.offscreen.http.outcome = "aborted" }` finds abandoned requests. From a Loki record, **Open trace** beside `trace_id` opens its trace.

Two API warnings concern story writing:

| Warning | Meaning |
| --- | --- |
| `story play attempt start failed; left to the reconciler` | The command was admitted but its Workflow did not start; the Worker's reconciler retries. Look for the Worker's `activity` records |
| `redis connection error` | An API connection to Redis failed; it repeats on every reconnect. Live progress hints may stop; reload to read the current state |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A launcher command fails with `docker-command` | A transient WSL to Docker connection fault | Run the command again |
| An application starts with export off although the group is healthy | The launcher's check at start failed on a busy machine | Restart that application |
| `up` fails or times out | A member did not become healthy; the partial group is left in place | Read `ps` and `logs`, fix the cause, run `up` again |
| `restart` refuses | A member is missing | Run `up` |
| Every command refuses, including `ps` | The launcher cannot prove the containers, volumes, network, mounts or Docker context are this checkout's | Keep the volumes and identity files; nothing is adopted, repaired or deleted for you. Mount checks: [engine and bind-source identity](../../infra/development/README.md#engine-and-bind-source-identity) |
| `up` or export refuses after the certificates expire or a credential file is damaged | The identity is no longer valid | `ps`, `logs` and `stop` still work; no command re-enrolls them |
| Memory or disk runs short | The group's volumes grow with retention; they have no size quota | Stop this group. Do not prune, delete volumes or change limits |
