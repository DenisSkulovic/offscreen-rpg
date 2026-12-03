# @offscreen/temporal-runtime

Private Node-only foundation workspace at `packages/foundation/temporal-runtime`. It owns generic SDK **connection** and **Worker custody**: at most one `Worker`, explicit address and namespace. Domain packages own business execution semantics; worker applications own registration and composition. Contract: [execution and delivery](../../../docs/technical/platform/execution-and-delivery.md#native-temporal-host-foundation-durable-execution-e1).

## Public entrypoints

| Export | Module | Owns |
| --- | --- | --- |
| `.` | `src/index.ts` → `host.ts` | `openTemporalHost`, `openTemporalWorkerHost`, host types, Worker lifecycle |
| `./client` | `src/client.ts` | `createClientConnection`, `namespaceRefusal` (no Worker import) |

## Host acquisition

| Entry | Connections | Use when |
| --- | --- | --- |
| `openTemporalWorkerHost({ address, namespace })` | One `NativeConnection` only | A process runs Workers and obtains Client access elsewhere (for example via `@offscreen/temporal-runtime/client` or an injected handle). |
| `openTemporalHost({ address, namespace })` | Native plus client `Connection` and a borrowed native `Client` | The process must start Workers and use the same host’s read-only `Client` (qualification harnesses, combined daemon paths). |

Both return the same Worker lifecycle (`startWorker`, `stopWorker`, `close`, `getWorkerStatus`). Neither starts a Worker until `startWorker` is called.

```text
src/
  index.ts    Root re-exports (host only)
  client.ts   Client-only lazy Connection custody
  host.ts     Native connection + Worker host
```

## Lifecycle (host)

Combined acquisition order: native connection, client connection, then `Client`. Worker-only acquisition opens the native connection only. At most one Worker generation; shared stop/close promise identity; `unsafe` retains the native connection when Worker quiescence is not established. `AggregateError` lists the primary failure first.

`startWorker` admits native Worker options with `workflowsPath` alone, `workflowBundle` alone, either workflow source together with activity functions, or activity functions alone (no workflow source). Supplying both workflow sources is rejected, as is an options bag with no workflow source and no own-enumerable activity function entries.

## Verification layout

| Area | Path | Discovery |
| --- | --- | --- |
| Unit (offline) | `test/unit/*.test.mjs` | `pnpm test` after `tsc` |
| Integration (offline gRPC fixture) | `test/integration/client-native.test.mjs` | `pnpm run test:integration:client-native` only |
| Native qualification consumers | `verification/*.mjs`, `verification/execution-probe.workflow.ts` | Not in `pnpm test`; joint runner only |

`qualify` (`node ../../../infra/verification/smoke/temporal/qualify.mjs`) is the only native qualification route. It creates the strict qualification namespace once, rechecks admission around each consumer, and passes the same in-process admission to the plain probe (`verification/qualification.mjs`) and Agent Core. Direct `node verification/qualification.mjs` refuses before any host (`joint-runner-required`).

Trace tooling (`verification/traces.mjs`) is opt-in through the runner (`E1_TRACE=1`). Native qualification evidence remains at DE-E1-03 scope ([evidence](../../../evidence/runs/2026-11-29-durable-execution-e1.md)); no production or failover claim.