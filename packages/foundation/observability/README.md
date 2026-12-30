# @offscreen/observability

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Shared application observability for Node processes: a Pino logger, one OpenTelemetry Node SDK per process, database pool and query metrics, the figures of Workflow starts, and a separate, default-off metadata tracer for the steps of agents. API, Web and Worker compose it; each application owns what it logs, measures and traces.

## Source map

The folders under `src/`, and what each is for, are listed in [Folders](REQUIREMENTS.md#folders), with the folder each export of the package comes from.

## Using it

- Call `startTelemetry` before the first import of Pino or a framework: it registers the ESM import hook that makes Pino instrumentation work, for the modules that its instrumentations name (`esmHook: false` skips it for a bundled host that does not log through Pino from ESM, such as Next standalone).
- With `traces: true`, `admitSpan` drops spans before export and `spanAttributes` exports only the listed attribute keys, without events or status descriptions: a host whose framework emits its own spans (Web, with Next's) uses both. `fetch: true` adds a client span per `fetch`, carrying its trace context; its own metric is dropped.
- `withPoolMetrics(database, name)` takes what `@offscreen/db`'s `createDatabase` returns; call it after `startTelemetry`. The SDK keeps exporting the last value of a series it has seen, so a process that closes a pool and lives on still shows that pool's last counts.
- `TemporalStartCalls` (from `./temporal-starts`) is an interceptor of a Temporal Client: give it to every Client that starts Workflows, after `startTelemetry`.
- `createPlannedSpans` (from `./planned-span`) is for work that no single process lives as long as: `plan(key)` in the first step, `under(plan, work)` in each process that does part of it, `write(plan, end)` where the end is known, with the instrumentation scope that the host's `admitSpan` admits.
- `startAgentTracing` takes the vocabulary of whoever runs the agent, and its caller decides when to start it and supplies the endpoint and key. Today that is the Worker, with `storyTraceVocabulary` from `@offscreen/story-play/activities`.

## Tests

- `pnpm test:unit --filter=@offscreen/observability`: the specification tests, offline: a spec beside each file in `src/`, and `test/public/` for the factories and the built package's exports. Each file runs in its own process because telemetry is process-global; the exporters are stubbed (`test/fixtures/stub-exporters.ts`).
- `pnpm test:integration --filter=@offscreen/observability`: needs one disposable PostgreSQL in `DB_TEST_ADMIN_URL`.

## Known gaps

- Database failure metrics (OBS-16, OBS-17) are not built: the pinned `@opentelemetry/instrumentation-pg` records a failed statement of a transaction like a successful one, and refused or never-acquired connections have no demonstrated mechanism.
- Timing a query adds about 6 to 30 µs of processor time (a `pg` pool against a local PostgreSQL). The rest of telemetry's cost in processor time and delay is not measured.
