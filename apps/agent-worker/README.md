# @offscreen/agent-worker

Private synthetic Storyteller Worker (E1). Contract owner: [agent-worker.md](../../docs/technical/platform/agent-worker.md). This README describes the source as built; it is **not** evidence of a ready deployment.

**Status:** construction-only. Offline fakes prove config, admission, lifecycle and client logic. Native Worker dispatch, replay, resource, shutdown and two-replica proof are NOT RUN and belong to WR-E1-06. No real data, provider call or spend is involved: the model is the static synthetic one.

## Commands

```
pnpm --filter @offscreen/agent-worker build      # tsc, then dist/workflow-bundle.js + dist/bundle-receipt.json
pnpm --filter @offscreen/agent-worker typecheck
pnpm --filter @offscreen/agent-worker test       # node --test, injected host/client/time/HTTP/signals, no native server
```

Process entrypoints (inside an admitted dev Pod only; there is no live runbook yet):

- Daemon: `node dist/main.js`
- Client: `node dist/client/main.js submit UUID` | `reconcile UUID` (one bounded UTF-8 text on stdin, at most 16 KiB and 4096 code units, never trimmed) | `get UUID RUN_UUID` (no stdin). UUID is a lowercase v4 caller-chosen mission id, recorded before start. There is no test-control argument.

## Configuration

Exactly these environment variables, no defaults: `OFFSCREEN_AGENT_PROFILE=synthetic-e1`, `OFFSCREEN_AGENT_NAMESPACE` (`offscreen-dev-N`), `OFFSCREEN_AGENT_NAMESPACE_ID` (UUID), `OFFSCREEN_AGENT_ADDRESS` (the fixed dev frontend), `OFFSCREEN_AGENT_QUEUE=agent-worker-e1-v1`, `OFFSCREEN_AGENT_POD_UID`, `OFFSCREEN_AGENT_POD_NAME`, `OFFSCREEN_AGENT_BUNDLE_SHA256`. Any other `OFFSCREEN_AGENT_*` key, and any provider/credential/OTLP environment, is refused. Refusals carry a static code, never a value.

## Trust and namespace proof

Before polling or submitting, both the daemon and the client call the native `DescribeNamespace` and require the exact name, namespace ID and registered state (5 s scoped deadline). The daemon also hashes `dist/workflow-bundle.js`, compares it with the receipt and the configured pin, and checks the receipt's package pins before acquiring the native host. Namespace and queue are trusted-local routing, not authentication.

## Lifecycle (daemon)

One generation: starting, serving, draining, stopped, failed. Signals are latched before `Runtime.install({shutdownSignals: []})` and before native acquire; this process is the sole signal owner. Startup deadline 90 s; shutdown deadline 35 s from the first intent (native grace 15 s, force 25 s, Kubernetes grace 45 s). Local health on `0.0.0.0:3003`: `GET /startup`, `/ready`, `/live` with empty 200/503; anything else 404. Ready needs serving intent, native `RUNNING` and both pollers `POLLING`; that is local state, not proof of remote dispatch.

- **M01:** a Worker start already admitted when SIGTERM arrives is awaited to settlement, never becomes ready, and the host is closed exactly once afterwards.
- **M02:** every result path (`submit`, `reconcile`, `get`) uses an explicit Run ID with `followRuns:false` and checks workflow ID, Run ID, type, queue and the decoded start payload; `reconcile` also compares the original request.
- An unexpected Worker end, a missed deadline or a cleanup failure exits nonzero. There is no restart loop.

## Client result contract

stdout: one JSON object `{classification, code?, workflowId?, runId?, outcome?}`. Classifications: `completed`, `denied` (exit 0); `workflow-failed`, `cancelled`, `terminated`, `timed-out`, `duplicate`, `ambiguous-start`, `unknown`, `mismatch`, `refused`, `observation-timeout`, `transport-uncertain` (exit 1); `usage` (exit 2). `duplicate`, `ambiguous-start` and `unknown` are uncertain, not a fresh submission: run `reconcile` with the same UUID and input. stderr: safe identifier receipts only (`recorded`, `started`). Windows: 5 s per RPC, 30 s result observation, 45 s process deadline. No automatic cancel, retry or replacement UUID.

## Known limits

- Diagnostics are static allowlisted JSON lines on stderr with a per-process generation UUID and monotonic nanosecond timestamps. No application telemetry enrollment.
- The bundle is verified by hash and then read by the SDK from `codePath`; the image is immutable, so a swap between check and read is out of scope here.
- Status `POLLING` begins optimistically; remote health is not asserted.
- Everything native (dispatch, replay, memory, shutdown under load, second replica) remains for WR-E1-06.
