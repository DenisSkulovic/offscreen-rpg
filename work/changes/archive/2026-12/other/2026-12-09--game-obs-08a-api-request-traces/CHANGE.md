# GAME-OBS-08A | Local API request traces and log-to-trace navigation

**State: DONE at source scope (2026-12-09).** Compact direct Change. Accepted candidate `5b1552ec7`, zero blocking findings; squash-joined to `main` at `af74ed94c`. Operational verification below is outstanding.

## Authority

Owner commission 2026-12-09, compact direct Change within the GRAF-D01 D2 direction. Baseline `73b06687c8561cd7535622fa013e70ec7c43b757`, with `main` `8eade340f` (repository formatting and ESLint corrections) merged in before review. Branch `change/game-obs-08a-api-traces`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-08a`. No paid call, no new dependency or service, no change to the owner's primary checkout or running stack.

The explicit OpenTelemetry API was selected over automatic HTTP instrumentation, which records an abandoned request as a 200, exports unsafe metadata and lost request logs ([specimen](../../../../../../work/designs/open/grafana-observability/specimens/d2-http/README.md)).

## Outcome

In the `development` deployment the API makes one server span per request, admits only that span, and exports it through the Collector to Tempo; request records carry its IDs and Grafana links them to it. The [platform contract](../../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the signal and the [runbook](../../../../../../docs/runbooks/development-observability.md#request-traces) its use.

**OBS-02:** its span admission is inside `agent-tracing.ts` on its unmerged branch and tied to Phoenix, so nothing was available to reuse. This Change adds a generic drop-only processor in `startup.ts`, which OBS-02 does not edit. Whichever joins second may share it. Phoenix registration, Temporal propagation and agent instrumentation are untouched.

**Exclusions:** Worker and Web tracing, child spans, context propagation in or out, dashboards, mounts, ports, release activation.

## Rollout

Follow the [steps for mounted files](../../../../../../docs/runbooks/development-observability.md#pulling-changes-to-mounted-files): stop the API and the observability group before pulling, start both afterwards, and check. A restart alone may leave a container on the old files. An older Collector drops every log record of a traced request.

## Focused review of `88b374088`

Direction accepted with these corrections:

- `request aborted` had no `trace_id` or `span_id`, because Node emits `close` from the socket, outside the request's context. The response is now bound to that context with the native `context.bind`.
- Tracing is on only when the deployment is `development`. Other enabled deployments export logs and metrics, and make no trace IDs.
- Span admission requires `admit(span) === true`.

## Proof

| Check                                                                                                                                                                                                                                                                                                                                                   | Result         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| API tests. Built application with the real telemetry startup: success, 500, unmatched, origin refusal, parser refusal, auth route, parameterized route, an exception after body parsing, both disconnects; one span and one observation each; IDs on logs; caller trace context ignored; admission refusals; a tracer that fails to start or end a span | PASS (107/107) |
| `@offscreen/observability` tests, including a rejected span never reaching a local OTLP receiver                                                                                                                                                                                                                                                        | PASS (13/13)   |
| Observability and development observability tests                                                                                                                                                                                                                                                                                                       | PASS (320/320) |
| Pinned Collector, Tempo, Loki, Prometheus and Grafana, built API producer and hand-built OTLP                                                                                                                                                                                                                                                           | PASS, below    |
| The link clicked in Grafana; the running development API and stack                                                                                                                                                                                                                                                                                      | NOT RUN        |

**After the corrections** (2026-12-09):

| Check                                                                                                                                                                        | Result         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| API tests, including IDs on both aborted records, a response ended or abandoned amid another request, and tracing by deployment. The first two fail with the binding removed | PASS (110/110) |
| `@offscreen/observability` tests                                                                                                                                             | PASS (13/13)   |
| Build, typecheck, ESLint on changed files                                                                                                                                    | PASS           |
| The container fixture, not repeated: Collector and datasource configuration are unchanged                                                                                    | NOT RUN        |

The table above and the fixture below are of `88b374088`, before the corrections.

**Native fixture (2026-12-09).** Throwaway pinned containers with the repository's configuration (the Collector with plain receivers), removed afterwards. The producer used the built API composition and the real startup with the options `start-api.ts` had then, over a stub database and session.

- Tempo returned all nine traces by ID, one span each, with the expected names, status and attributes, no parent, and only the three resource identities. Search found them too, later than lookup by ID.
- Loki held eleven request records: nine with the ID of their span's trace as structured metadata, the two `request aborted` without (corrected since; those two have not been read back from Loki). Index labels stayed `service_name` and `deployment_environment_name`. A query by the 500's trace ID returned `request failed` and `request exception`.
- Prometheus counted nine observations. No canary, caller trace ID or story ID in any of the three stores.
- One mixed batch of 34 hand-built spans: the five valid ones arrived (resource, scope and schema extras removed), the 29 others did not. Logs: API with both IDs or none kept; one ID alone, and IDs from Worker or Web, dropped. No Collector warning or error.
- Grafana loaded the derived field with `${__value.raw}` and read a trace through its Tempo datasource.
- Export off: no spans or IDs. Unreachable Collector: the same responses and logs; shutdown took 9 ms refused and 3.0 s unanswered, the export timeout.

## Outstanding operational verification

None of these has been run:

- the corrected `request aborted` records, with their IDs, arriving in Loki;
- the **Open trace** link used in Grafana;
- request tracing overhead;
- Tempo storage growth.

## Limits

- A trace has one span: it times the request and shows nothing inside it.
- The route list now has three copies in the Collector and one in the API; a test fails if they differ.
- In development every request is sampled, health probes included. Volume, overhead and Tempo growth were not measured.
- A log written inside a span that another library opens would name that span, which is not exported. No such span appeared on the tested paths.
