# GRAF-D01 D2: native PostgreSQL instrumentation specimen

GAME-OBS-09B compatibility test, run 2026-12-09 against `main` `8675705dc1c87254f64f0b307656b0ce3474ae17`. The test itself changed no application source, dependency, Collector rule or dashboard; findings describe that revision and `@opentelemetry/instrumentation-pg` 0.76.0. [GAME-OBS-09B](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-09--game-obs-09b-pg-duration/ISSUE.md) then activated query durations only, and records the check of the built applications.

| Folder | Contents |
| --- | --- |
| `fixture/` | The source that ran and its direct dependency pins |
| `receipt/` | The exact resolved dependency tree (`package-lock.json`) |
| `evidence/` | `recommended.json` and `raw.json` (per case: outcome and observations, spans, canary scan) and `sql-received.log` (what the server received). `canary*` values are synthetic. |

## Verdict

**Privacy, SQL behaviour, spans and log correlation: works as specified. Technical failure marking: does not.** `error.type` is set only when `pg` completes a query through a callback. A query awaited as a promise on a held client is recorded **exactly like a success** when it fails. Drizzle runs every statement inside `db.transaction` that way, including `begin`, `commit` and `rollback`.

| Failed operation | Observation | `error.type` |
| --- | --- | --- |
| `pool.query` or Drizzle outside a transaction: constraint, statement timeout, terminated backend | one | `23505`, `57014`, `57P01` |
| `client.query` with a callback: constraint | one | `23505` |
| **Inside a transaction: constraint, statement timeout** | one per statement | **absent** |
| **Deferred constraint failing at `commit`** | one | **absent** (`23503` raised) |
| **`await client.query` on a held client: constraint, terminated backend** | one | **absent** |
| **Client `query_timeout`** (the error has no `code`), even through `pool.query` | one | **absent** |
| **Connection refused, wrong password, pool acquisition timeout** | **none** | none |

Of the 40 observations 5 carry `error.type`; 6 failed statements look successful and 3 connection failures are not counted at all. So absence of `error.type` does not mean success, and a failure rate built on it would be wrong.

## Version and resolution

**0.76.0** is the newest release on the repository's `@opentelemetry/instrumentation` `^0.223.0` line (peer `@opentelemetry/api` `^1.3.0`, `core` `^2.9.0`).

Used: Node 24.19.0, `pg` 8.23.0 (`pg-pool` 3.14.0), `drizzle-orm` 0.45.2 with `patches/drizzle-orm@0.45.2.patch`, `@opentelemetry/` api 1.9.1, instrumentation 0.223.1, sdk-node 0.223.1, sdk-metrics / sdk-trace-base / resources 2.12.1, semantic-conventions 1.43.0, instrumentation-pino 0.69.0, pino 10.4.0.

A lockfile-only dry run of adding it to `@offscreen/observability`, on a disposable copy of the manifests, added `instrumentation-pg` 0.76.0, `sql-common` 0.42.0, `@types/pg-pool` 2.0.7 and a second, types-only `@types/pg` 8.15.6. It reused the installed instrumentation 0.223.1, kept one `better-auth` instance and needed no override. pnpm also rewrote `supports-color` peer suffixes on unrelated entries; check that churn when the dependency is really added.

**The fix is upstream, out of reach of the current pins.** 0.79.1 sets `error.type` on the promise path (read from its source). 0.76.0 to 0.78.0 do not. 0.79.1 declares `@opentelemetry/api` `^1.10.0` and with 1.9.1 fails at import (`Named export 'logs' not found`), so it was never exercised. It also still needs the error to have a `code`, and measures no connection failures.

## Configuration that was safe

```js
const pgInstrumentation = new PgInstrumentation({
  enhancedDatabaseReporting: false,
  addSqlCommenterCommentToQueries: false,
  enableTraceContextPropagation: false,
  ignoreConnectSpans: true,
});
// NodeSDK: instrumentations: [..., pgInstrumentation], and these views
const scope = '@opentelemetry/instrumentation-pg';
const views = [
  {
    meterName: scope,
    instrumentName: 'db.client.operation.duration',
    attributesProcessors: [createAllowListAttributesProcessor(['db.system.name', 'error.type'])],
  },
  ...['count', 'pending_requests', 'max'].map((name) => ({
    meterName: scope,
    instrumentName: `db.client.connection.${name}`,
    aggregation: { type: AggregationType.DROP },
  })),
];
sdk.start();
// Must follow start(). A ProxyTracerProvider with no delegate only makes no-op spans.
pgInstrumentation.setTracerProvider(new ProxyTracerProvider());
```

- Because of the finding above, **leave `error.type` out of the allow list** unless every failure path is covered.
- The no-op tracer gave no `instrumentation-pg` spans, the same observations and unchanged log correlation. Leaving the spans to a drop processor like the API's `admitSpan` also kept them out, but they are still built, with query text, and then discarded.
- The Worker shape (no tracer provider) recorded the same observations and no spans.

## Emitted histogram

Scope `@opentelemetry/instrumentation-pg` 0.76.0, `db.client.operation.duration`, unit `s`, explicit boundaries `0.001 0.005 0.01 0.05 0.1 0.5 1 5 10`. With the views, the only attributes are `db.system.name` (`postgresql`) and `error.type`. Observed `error.type` values were SQLSTATE codes. It is whatever `code` the error object has, so Node codes such as `ECONNRESET` are possible: an open vocabulary that a Collector rule would have to bound.

**Duration** runs from the `query` call to its result:

- Excludes waiting for a pool connection (a 300 ms wait recorded about 1 ms) and opening one.
- Includes waiting behind another query on the same client (two queued 200 ms sleeps recorded about 0.4 s in total).
- Each statement is one observation: a transaction of N statements gives N + 2, and there is no transaction duration.
- Two pools in one process share the series; nothing tells them apart.

## What it holds without the views

`enhancedDatabaseReporting: false` only withholds parameter values.

- **Metrics:** `db.namespace`, `server.address`, `server.port` and `db.operation.name`. The last is the text before the first space, uppercased: a statement starting with a comment put the comment into the label.
- **Spans:** query text, prepared statement name, database name and user.
- **Pool instruments:** `db.client.connection.count`, `.pending_requests` and `.max`, with a pool name made of host, port and database. The views drop all three; a meter named `offscreen.db.pool` with the same instrument name (as in GAME-OBS-09A) was unaffected.

With the views and the no-op tracer no canary (SQL, comment, parameter, statement name, database, user, password, application name) or port appeared in metrics or spans.

## SQL on the wire

All six variants, including the one without instrumentation, sent the server the same 41 statements in the same order: no comment, no `SET application_name`, no added statement.

## Also observed

Without any instrumentation, a log written inside a `pool.query` callback carried the outer request span instead of the current operation span. With the instrumentation it carried the right one. Promise code was right in both.

## Limits

- A small program that copies how `@offscreen/db` and the API's spans are built, not the built applications.
- In-memory metric and span capture: no Collector, Prometheus or export.
- Overhead, load, cancellation, `LISTEN`/`NOTIFY`, cursors and `pg-native` were not tested.

## Rerun

Copy `fixture/*` and `receipt/package-lock.json` into an empty directory outside the repository, then, with `$REPO` set to the checkout:

```sh
npm ci --ignore-scripts
(cd node_modules/drizzle-orm && patch -p1 < "$REPO/patches/drizzle-orm@0.45.2.patch")
sh postgres.sh   # disposable container on 127.0.0.1:55439
for v in off raw admission recommended worker worker-raw; do PGPORT=55439 node run.mjs $v; done
sh compare-sql.sh
docker rm -f pg-instrumentation-specimen
```
