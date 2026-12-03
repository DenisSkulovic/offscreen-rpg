# @offscreen/worker

`apps/worker` is the Offscreen RPG **worker application**: a Node process intended to run background workloads over time. Agent execution is one possible workload kind; this package does not implement any workload yet.

## Current status

The application is an **inactive scaffold**. It starts the local health HTTP server and process lifecycle hooks only. No Temporal connection, queue polling, database, Redis, provider initialization or job submission runs at startup. Importing application modules does not start a process or acquire resources.

## Build and test

```bash
pnpm --filter @offscreen/worker typecheck
pnpm --filter @offscreen/worker build
pnpm --filter @offscreen/worker test
```

Build compiles TypeScript to `dist/` only. There is no workflow bundle step.

## Health and lifecycle

- Health port **3003**, host `0.0.0.0`
- `GET /live` — process liveness (200 while the process is up)
- `GET /startup` — 200 after scaffold initialization; 503 while starting
- `GET /ready` — always **503** (no workloads configured)
- SIGINT/SIGTERM trigger idempotent shutdown, health server close and exit 0 on success; startup or cleanup failure exits nonzero.

## Workloads

No registered workloads or active queue consumers. Future workload composition and deployment are not decided in this package.