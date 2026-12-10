# GRAF-D01 D2: native HTTP instrumentation specimen

Run 2026-12-09 against `main` `009a4b7d8a4cb6b62b72cda2b0c65c595b70767c`. Evidence only: not an architecture selection and not an activation. No product code, development stack or paid call. Findings describe that revision.

| Folder | Contents |
| --- | --- |
| `fixture/` | The source that ran and its direct dependency pins (`package.json`) |
| `receipt/` | The exact resolved dependency tree (`package-lock.json`) |
| `evidence/` | Signals of selected cases per variant, per-case summary, sentinel scan and Collector replay counts. Stack traces, local paths and ephemeral ports are removed; the `SENTINEL` values are synthetic and are the evidence of what leaks. |

## Verdict

Native instrumentation gives the HTTP histogram, server spans and real route templates on Express 5 + Nest 12 under the API's ESM startup order. It does **not** fit the current rules unchanged:

| # | Incompatibility | Evidence |
| --- | --- | --- |
| 1 | The Collector drops every request log that has trace context. With traces on: 0 of 20 arrived. With app traces off (today's `traces: false`) but HTTP instrumentation on: only the 1 request without `traceparent` arrived, because the caller's trace ID is extracted and stamped on the log. | `evidence/collector-replay.txt`; control without processors got 20 logs, 20 with trace IDs |
| 2 | The Collector drops all HTTP metrics: it admits only the runtime-node scope. Expected, needs a new admission rule. | same |
| 3 | A request aborted before any response is recorded by the native span and histogram as **200**, status unset, no `error.type`, so they cannot supply the design's separate "aborted" series. The API's request log did the same at the run revision; GAME-OBS-06B records it as `request aborted`. | case `abort-before-headers` |
| 4 | `url.full` on outgoing client spans keeps the raw path (only some query values redacted). Closed natively by `disableOutgoingRequestInstrumentation: true`, which also stops outgoing context injection. | variants `proposed`, `incoming-only` |
| 5 | Incoming `tracestate` is copied verbatim into the server span (and outgoing headers). No SDK option found; needs Collector `set(span.trace_state, "")` (not tested). | `evidence/sentinel-scan.txt` |

## Versions

Node 24.19.0. `@opentelemetry/`: api 1.9.1, core 2.12.1, sdk-node 0.223.1, sdk-trace-base / sdk-metrics / resources 2.12.1, sdk-logs 0.223.1, instrumentation 0.223.1, semantic-conventions 1.43.0, instrumentation-pino 0.69.0, exporter-logs/metrics-otlp-grpc 0.223.1, **instrumentation-http 0.223.1** (new), **instrumentation-express 0.71.0** (new; the release on the `^0.223.0` line). Nest 12.0.3, express 5.2.1, helmet 8.3.0, pino 10.4.0, pino-http 11.0.0. Collector contrib 0.165.0, the locked digest.

instrumentation-http 0.223.2 also exists (dist-tag `latest-2`); not tested.

## Emitted shapes

### Server span (default configuration)

- Scope `@opentelemetry/instrumentation-http` 0.223.1, kind SERVER, remote parent from `traceparent`.
- Name `<method> <route>`; just `<method>` without a route. The name uses the raw method (`PROPFIND /api*path`).
- Attributes: `http.request.method`, `url.scheme`, `server.address`, `server.port`, `network.peer.address`, `network.peer.port`, `network.protocol.version`, `user_agent.original`, `url.path`, `url.query` (`sig` redacted, `token` not), `client.address` (from `x-forwarded-for`), `http.response.status_code`, `http.route`.
- Events none, links none. Status UNSET (0) for 2xx/4xx, ERROR (2) with no message for 500. `traceState` = incoming value.

### Express spans (default configuration)

Scope `@opentelemetry/instrumentation-express` 0.71.0. 4–7 per request: `middleware - <name>`, `request handler` with `express.name`, `express.type`, sometimes `http.route`. An error passed to `next(err)` adds an `exception` event (message, stacktrace) and status message, both holding the raw exception text. A Nest controller throw does not reach them.

`ignoreLayersType: ['middleware','router','request_handler']` removes all of them and **keeps `http.route`**.

### Metric

- `http.server.request.duration`, unit `s`, histogram, boundaries `.005 .01 .025 .05 .075 .1 .25 .5 .75 1 2.5 5 7.5 10`.
- Default dimensions: `http.request.method`, `url.scheme`, `network.protocol.version`, `http.route`, `http.response.status_code`, `error.type` (`"500"` on 5xx).
- Outgoing adds `http.client.request.duration` (`server.address`, `server.port`, ...).
- A View with `createAllowListAttributesProcessor` leaves exactly `http.request.method`, `http.route`, `http.response.status_code`, `error.type`. A View with `AggregationType.DROP` removes the client histogram.
- Views restrict keys, not values. Unknown methods become `_OTHER` (the log vocabulary says `OTHER`). Value bounds belong in Collector rules.

### Route values

| Case | `http.route` |
| --- | --- |
| matched Nest or raw Express route, 200/500/401 | template, e.g. `/api/stories/:storyId/publications/:sequence`, `/api/auth/sign-in/social` |
| `/healthz/live` | `/healthz/live` |
| unmatched under `/api`, including trailing slash | `/api*path` (Nest catch-all) |
| 403 origin refusal, HEAD refusal | `/api` (middleware mount, not an operation) |
| unmatched outside `/api`; malformed JSON 400 | absent |

No raw path appeared as a route. Without instrumentation-express there is no route at all. A malformed method is rejected by Node's parser: no span, metric or log.

An SSE stream closed by the client records 200 with the whole stream lifetime as duration; latency queries must exclude stream routes.

### Pino logs

- OTLP record: scope instrumentation-pino 0.69.0, attributes `service`, `requestId`, `responseTime`, `method`, `status`, plus record `traceId`, `spanId`, `traceFlags`.
- Stdout line also gains `trace_id`, `span_id`, `trace_flags`.
- `disableLogCorrelation: true` removes the stdout fields only. **The OTLP record keeps the IDs.**
- Unsampled requests also carry IDs (flags 0).

### Propagation

- NodeSDK's default propagator is W3C trace context **and baggage**: the incoming baggage sentinel was forwarded downstream.
- `textMapPropagator: new W3CTraceContextPropagator()` forwards `traceparent` and `tracestate`, no baggage.
- Global `fetch` (undici) received no context; instrumentation-http covers `node:http`/`https` only.
- `TraceIdRatioBasedSampler` (current `startTelemetry`) is not parent-based; the ratio is decided from the caller-supplied trace ID.

## Controls tested (`fixture/run.mjs`, variant `proposed`)

1. W3C-only `textMapPropagator`.
2. `startIncomingSpanHook` returning `undefined` for `url.path`, `url.query`, `client.address`, `network.peer.*`, `user_agent.original`, `server.*`, `http.request.method_original`. This relies on hook attributes being merged over the defaults.
3. Express `ignoreLayersType` for all three layer types.
4. The two metric Views.
5. `disableOutgoingRequestInstrumentation: true` (variant `incoming-only`).

With all five, the only sentinel left in spans, metrics, logs and stdout was `tracestate`. Sentinels: bearer, cookie, query, path, user agent, host, forwarded IP, baggage, tracestate, exception text from Nest and Express, request body.

## Also observed

- The workspace holds two `@opentelemetry/api` copies. With the global registered by 1.9.1 (what `@offscreen/observability` resolves), a 1.10.0 consumer gets a no-op tracer. Checked with the repository's two installed copies. HTTP instrumentation is unaffected; manual spans from a package resolving 1.10.0 would vanish.
- `npm audit` on the fixture reported a `multer` advisory, recorded with its owner in [verification programmes](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/verification-programmes.md).

## Limits

- The app is a copy of the API's composition and route shapes (`fixture/app.mjs`), not the built API: no real controllers, auth, database or Web.
- In-memory exporters for shapes; the Collector replay used the repository's processors with TLS removed and a debug exporter. No trace pipeline exists there, so no span admission was tested.
- HTTPS was checked in-process only (`url.scheme=https`, same behaviour). A response-stream `error` event, load and overhead were not tested.

## Rerun

Copy `fixture/*` and `receipt/package-lock.json` into an empty directory outside the repository, then:

```sh
npm ci --ignore-scripts
openssl req -x509 -newkey rsa:2048 -nodes -keyout tls.key -out tls.crt -days 1 -subj /CN=127.0.0.1
node run.mjs default   # or proposed, incoming-only, metrics-only, http-only, unsampled, https, no-log-correlation
node summ.mjs proposed && node scan.mjs default proposed incoming-only
```

Collector replay: take `infra/platform/observability/dev/collector.yaml` at the run revision, remove the receiver `tls` block, replace the exporters with `debug` (`verbosity: detailed`), keep each pipeline's processors, start the locked Collector image on `127.0.0.1:24317`, then run `OTLP_URL=http://127.0.0.1:24317 node run.mjs otlp-traces-on` (or `otlp-metrics-only`). The control keeps only the `batch` processor.
