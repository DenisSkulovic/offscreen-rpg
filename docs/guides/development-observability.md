# Observe the local system

**Type:** guide. **Task:** Run this checkout's observability group (Collector, Prometheus, Loki, Tempo and Grafana in Docker Compose), send the API, Web and Worker telemetry to it, and read the dashboards and alerts. **Reader:** a contributor whose checkout [runs locally](fresh-clone-bootstrap.md).

What the group guarantees is in its [requirements](../../infra/platform/observability/dev/REQUIREMENTS.md); its configuration and dashboards are in [`infra/platform/observability/`](../../infra/platform/observability/README.md) and [`compose.observability.yaml`](../../compose.observability.yaml), which also sets each container's memory ceiling. Tracing the Storyteller's agent work is a separate tool: [trace agent work with Phoenix](agent-tracing.md).

## Prerequisites

- The checkout runs locally ([run Storyhand locally](fresh-clone-bootstrap.md)).
- About 4 GiB of memory available beyond what already runs, in Windows, WSL and Docker each (`free -m` and `df -h` show WSL only, not Docker's data disk), and at least 5 GiB of free disk.
- The five images pinned in `compose.observability.yaml` pulled locally: `up` never pulls. Pull a missing one by the exact digest named there.
- A free Docker network address pool. `all predefined address pools have been fully subnetted` means there is none; `docker network ls` shows what holds them. Remove only networks you know are yours and unused.
- `<otlp-port>` and `<grafana-port>`: two free host ports, different from each other and from the checkout's other ports.

## Steps

1. Set up the group once per checkout. It writes two private, Git-ignored files (`.env.observability.ports` and `.env.observability.grafana`, with a generated Grafana password) and makes no Docker change:

   ```sh
   pnpm dev:service observability setup <otlp-port> <grafana-port>
   ```

   It refuses if either file already exists. A checkout set up before 2026-12-10 also has `.offscreen-dev-runtime/observability/` (certificates): nothing reads it any more, and you can delete it.

2. Start the group:

   ```sh
   pnpm dev:service observability up
   ```

   From then on, `pnpm dev:up` starts the group with the other services. A start makes stopped members anew from the files now in the checkout and keeps their data. It waits until Grafana, its three data sources and the Collector answer. Success prints `dev: observability group ready; Grafana http://127.0.0.1:<grafana-port>`. Otherwise it names what is not ready and leaves the group in place.

3. Restart `pnpm dev` (Ctrl-C, then start it again). At start, the launcher checks that this checkout's Collector is running and turns export on for the API, Web and Worker. Do not set `OTEL_*` variables yourself. If the group is not running, the applications still start, with export off and a one-line message.

4. Open `http://127.0.0.1:<grafana-port>` and sign in as `admin` with the password `GF_SECURITY_ADMIN_PASSWORD` from `.env.observability.grafana`. Open that file yourself in an editor; do not paste it anywhere or let an agent read it. Editing the file later does not change the password: Grafana keeps the first one.

5. Day to day, the group takes these commands. `ps` and `logs` only read. `stop` keeps containers and data. `restart` restarts every member, which then reads the configuration and dashboard files now in the checkout.

   ```sh
   pnpm dev:service observability ps
   pnpm dev:service observability logs
   pnpm dev:service observability stop
   pnpm dev:service observability restart
   ```

   To turn export off, stop the group and restart `pnpm dev`.

### After a pull

The members mount `infra/platform/observability/dev/` and the dashboards as directories. After a change to those files, run `restart`; after a change to a dashboard's source, first `pnpm --filter @offscreen/infra-dashboards generate`. After a change to `compose.observability.yaml`, run `up`: it recreates the changed members and keeps the volumes, so data and the Grafana login stay.

### Adding a log message, metric or span

The Collector admits only what each application declares in [`collector.yaml`](../../infra/platform/observability/dev/collector.yaml): log messages, metric names and span scopes, each with its attribute keys. Anything else is dropped whole and counted under **Dropped by admission** on the Telemetry dashboard. When you add one, declare it there in both `transform/declare` and `filter/admission`, then run the group's specification suite (it starts its own disposable group):

```sh
pnpm exec turbo run build --filter=@offscreen/observability
pnpm exec vitest run --project=integration infra/development/tests/dev-group
```

## Result

Generate some local traffic, wait at least one 15-second metric interval, then look in the Grafana folder `Offscreen`. `Grafana ready` alone does not show that data arrives.

| Where | What to see |
| --- | --- |
| `Offscreen \| Home` | Start here. The alerts that fire, and for the API, Web and the Worker: rate, share of failures, duration and last report. A click on a figure offers the dashboard of that service for the same time |
| `Offscreen \| API`, `Offscreen \| Web` | Requests now and over time, a table by method and route (answered, failed, aborted, p95), and the records of failures; Web also the Core Web Vitals. Filter by `instance` |
| `Offscreen \| Worker` | Units now and over time, work in hand against the limit, the wait, the sources, tables by role and source and by activity, stops, and the records of failed Activities and refused model calls. Filter by `role` and `instance` |
| `Offscreen \| Storyteller` | Attempts by outcome and reason, the share that failed and their duration; model calls by outcome and by model, their duration, tokens and known cost; the records of failed attempts. Filter by `instance` |
| `Offscreen \| Dependencies` | PostgreSQL, Redis, object storage, Temporal and Stripe as the programs measure their calls: rate, share that failed, duration, by program and by operation; and each cache. Filter by `job` and `instance` |
| `Offscreen \| Node runtime` | Event loop utilization, heap and database connection pools per process; filter by `job` and `instance` |
| `Offscreen \| Telemetry` | Per signal (log records, metric points, spans): received, refused at the memory limit, dropped by admission, exported and failed to export |
| Explore, Loki | `{service_name="game-api"}` and `{service_name="game-worker"}` records. Web sends metrics only |
| Explore, Tempo | One trace per API request, with child spans for the session check and story calls |

### Reading the data

- **No data is unknown, not zero or healthy.** Export is best-effort, and a stopped or restarted process leaves a stale series (older than 60 s). A measured `0` is a real zero. Grafana cannot tell "export off" from "export failing": check `observability ps` and the launcher's message.
- **Requests.** Every API request ends in one record: `request completed`, `request failed` or `request aborted`. Aborted means the response did not finish, usually because the client left; without a `status` no response had started. Neither says whether the work behind the request was done: check the current state before retrying.
- **Activities.** `activity completed` means the Activity returned, not that the step succeeded. An Activity record names its unit (the Workflow ID), not a story.
- **Storyteller attempts.** Each end of an attempt is one `story attempt ended` record with `storyId`, `attemptId`, `stepKind`, `mode`, `outcome` (`published`, `failed`), unless published `reason`, and the totals `modelCalls`, `inputTokens`, `outputTokens`, `costUsd`, `costEstimatedCalls` and, from the run that ended it, `toolCalls` and `refusedCalls`; its `trace_id` opens the trace. No record yet means the attempt has not ended, or the record was lost.
- **Model calls.** Records whose message starts `model call`, `usage warned`, `reconciled` or `supplier record`, from `game-worker` or `game-api`, say what [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md) found unusual (MEX-208). Their `usageAttemptId` is Usage's attempt, not the story's `attemptId`. From a story: take the `trace_id` of its `story attempt ended` record and ask for `{service_name="game-worker"} | trace_id="<trace-id>"`. A record written outside that trace, such as a later correction, is found by `operationId` where it has one: `pnpm -s dev:data query "select operation_id from story_attempt where id = '<attempt-id>'"`. One with only `usageAttemptId` leads there through `usage_attempt` (`id`, `operation_id`).
- **Pools and queries.** A pool's "used" includes connections still opening. Waiting above 0 at 100% utilization means callers queue; readings are 15 s apart, so short waits are missed. Query panels count failed and successful queries alike and include `begin` and `commit`; a refused connection is not counted.
- **Rates** miss the first observations of each new label combination after an API start. The 5xx record panel shows single rare failures.

Useful queries in Explore with Loki (`<trace-id>` is a trace ID copied from a record):

```logql
{service_name="game-api"} |= "request aborted" | status=""
{service_name="game-api"} | trace_id="<trace-id>"
{service_name="game-api"} | severity_text="warn"
{service_name="game-worker"} |= "story attempt ended" | outcome="failed"
{service_name="game-worker"} |= "story attempt ended" | storyId="<story-id>"
{service_name="game-worker"} |= "activity failed"
```

In Tempo, `{ span.offscreen.http.outcome = "aborted" }` finds abandoned requests. From a Loki record, **Open trace** beside `trace_id` opens its trace.

### Following a Storyteller attempt

An attempt's turn is one trace: the Worker's unit span `process <task queue>`, under it `invoke_agent storyteller`, and under that one span per model call (`chat <model>`) and per tool call (`execute_tool <tool>`). The span of the turn is written when the turn ends, so a run that threw has none: find it by its `activity failed` record. Names and identities only, never a prompt, passage, path, tool input or output, or error text.

| Span | Attributes |
| --- | --- |
| `invoke_agent storyteller` | `offscreen.story.id`, `offscreen.story.attempt.id`, `offscreen.story.step.kind`, `offscreen.story.mode`, `offscreen.story.attempt.outcome` (also `left`), `offscreen.story.attempt.reason`, `offscreen.story.turn.code` |
| `chat <model>` | `gen_ai.provider.name`, `gen_ai.request.model`, `offscreen.model_call.step`, `.try`, `.dispatch` (`sent`, `not_sent`, `replayed`), `.outcome`, `.result`, `.result_code`, `.settlement`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `offscreen.usage.cost_known`, `offscreen.usage.cost_usd`, `error.type` |
| `execute_tool <tool>` | `gen_ai.tool.name`, `offscreen.tool.ordinal`, `offscreen.tool.outcome`, `error.type` (the refusal's code), and on the `submit` that seals a passage `offscreen.story.look.replaced` (how many values of its look were not taken as given) |

Which attributes each span must carry is in [SP-223](../../packages/domain/story-play/REQUIREMENTS.md#attempt-telemetry) and [MEX-53](../../packages/ai/model-execution/REQUIREMENTS.md#best-effort). An absent token count or cost is unknown, not zero.

### Reading from a terminal

A developer or coding agent reads the data without Grafana or its password. The command runs inside this checkout's running group, only reads, and prints the backend's JSON:

```sh
# LogQL over the last 24 hours, newest first, at most 200 lines
pnpm -s dev:service observability query logs '{service_name="game-worker"} |= "story attempt ended"'
# TraceQL search over the last 24 hours, at most 50 traces
pnpm -s dev:service observability query traces '{ span.offscreen.story.id = "<story-id>" }'
# One trace, by the trace_id of a record or a search result
pnpm -s dev:service observability query trace <32-hex-trace-id>
# PromQL, instant
pnpm -s dev:service observability query metrics 'sum by (offscreen_worker_outcome) (messaging_process_duration_seconds_count{service_name="game-worker"})'
```

To debug a story: find its `story attempt ended` record by `storyId`, take the record's `trace_id`, then read that trace, unless recovery or publication ended the attempt (below). A trace can be read by ID at once; the search finds it about 30 seconds later.

When recovery or a publication Activity ended the attempt, the end record's `trace_id` opens that Activity's trace, not the one of the writing; when the process was killed there may be no end record yet. In both cases search the spans, which each carry both ids: `query traces '{ span.offscreen.story.attempt.id = "<attempt-id>" }'`. A call that recovery settled later is a `resolve model call` span. If the process died before any span was exported, take the unit's records: `query logs '{service_name="game-worker"} |= "activity" | unitId=~".*<attempt-id>.*"'`, then their `trace_id`.

An answer over 2 MB is refused: narrow the query. A malformed query is reported as refused by the backend.

A held model call says why in `offscreen.model_call.settlement_reason`, a refused one in `offscreen.model_call.refusal`, an unsent one in `offscreen.model_call.result_code`. Tokens and cost per model call are span attributes: there is no metric labelled by story or attempt.

Two API warnings concern story writing:

| Warning | Meaning |
| --- | --- |
| `story play attempt start failed; left to recovery` | The command was admitted but its Workflow did not start; the Worker's recovery pass retries. Look for the Worker's `activity` records |
| `temporal cannot be reached` | The API started and Temporal did not answer, so its address may be wrong. Written once. Reading goes on; new writing waits for Temporal. A wrong namespace is not seen at the start: each start then writes the `left to recovery` warning |
| `redis commands connection`, `redis story notices connection`, `redis previews connection` | A connection of the API to Redis: `report` says why an outage began (`unreachable`, `rejected`, `silent`, `lost`), once, and `restored` (at info level) when it is over. Meanwhile live progress hints may stop; reload to read the current state |

### Alerts

Grafana raises alerts by the rules in [`rules.yaml`](../../infra/platform/observability/dev/provisioning/alerting/rules.yaml), which also holds their limits, and shows them under **Alerting**; nothing is sent anywhere. Each says the problem, since when and where to look. A changed rule takes effect after `restart`.

Five alerts exist. **The Worker reports nothing** or **The API reports nothing** appears a few minutes after its program ended or hangs without an orderly stop, and ends when that program reports again, or after two days. Ctrl-C of `pnpm dev` is an orderly stop, if the group runs at that moment to take note of it; a killed process is not. Web raises none yet ([OBG-55](../../infra/platform/observability/dev/REQUIREMENTS.md#alerts)).

**Too many passages fail** and **Too many requests fail** appear when failures are both several and a noticeable share of what ended, so one failure raises none; their limits are estimates ([OBG-57, OBG-58](../../infra/platform/observability/dev/REQUIREMENTS.md#alerts)). They end when the share is small again, or when the failures have left the window.

**OpenRouter refuses our account** appears about a minute after a call was refused for our key or our credit, or after 3 refusals for requests in flight within 10 minutes: check the key, or add credit at OpenRouter. A 401 or 402 of the provider behind OpenRouter looks the same. A refused key or credit counts until a live passage is published, at most two days; refusals in flight count for 10 minutes, whatever is published ([OBG-59, OBG-60](../../infra/platform/observability/dev/REQUIREMENTS.md#alerts)).

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| An application starts with export off although the group is up | The launcher's check at start found no running Collector, or Docker did not answer in time | Run `ps`; restart that application |
| `up` or `restart` says `not ready: <members>` | Those members did not answer within the start bound; the group is left in place | Read `logs`, fix the cause, run `up` again |
| Every command refuses with `not confirmed as this checkout's` | A container of this checkout's Compose project was created from another directory, for example before the checkout moved | Nothing is adopted or removed for you. If it is yours, remove it with Docker and run `up` |
| A new log message, metric or span never appears | The Collector drops what is not declared; the Telemetry dashboard counts it | Declare it in `collector.yaml` ([above](#adding-a-log-message-metric-or-span)) |
| Memory or disk runs short | Retention bounds the volumes (7 days or 3 GB of metrics, 72 hours of logs and traces), but `up` does not check free disk | Stop this group. Do not prune or delete volumes you still want |
