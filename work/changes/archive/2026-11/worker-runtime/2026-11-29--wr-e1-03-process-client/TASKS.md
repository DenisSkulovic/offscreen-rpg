# WR-E1-03 | task queue

Base SHA: `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; recheck target before dispatch. Change state: READY (dependency-gated), not commissioned; selected task: none. Contract: [application](../../../../../../docs/technical/platform/agent-worker.md), [group](../../../../../designs/archive/worker-runtime/implementation-record/README.md). Shared path lock: parent; serial T01–T04; separate worktrees for parallel Changes.

## T01 | Config and admission | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: 01/02

May write: `apps/agent-worker/src/{config,admission,diagnostics}.ts`, `test/config.test.mjs`, app package.json, root pnpm-lock.yaml

Must not write: host package, Core, deployment files

Read: canonical [admission](../../../../../../docs/technical/platform/agent-worker.md#admission-exact-identity-and-observation); `TemporalHost.client`, pinned client Connection and DescribeNamespace

Algorithm: Exact env `OFFSCREEN_AGENT_PROFILE=synthetic-e1`, `OFFSCREEN_AGENT_NAMESPACE`, `OFFSCREEN_AGENT_NAMESPACE_ID`, `OFFSCREEN_AGENT_ADDRESS`, `OFFSCREEN_AGENT_QUEUE`, `OFFSCREEN_AGENT_POD_UID`, `OFFSCREEN_AGENT_POD_NAME`, `OFFSCREEN_AGENT_BUNDLE_SHA256`; fixed values per canonical, UUID name/id, namespace derived slot pattern, no defaults. Reject unexpected OFFSCREEN_AGENT_* keys and provider/credential/OTLP env per Core qualification credential regex, do not log values. `verifyNamespace(client,config)` uses default native service DescribeNamespace, exact name/id and registered enum, 5s scoped deadline, throws safe classified refusal. Host client connection obtained only via host; CLI own connection. `verifyBundle` reads bytes and receipt (02), hash and pin matches. Static diagnostics allowlist; UUID/IDs bounded, no raw error/SDK fields; use no-op/sanitized SDK logger. Add @offscreen/temporal-runtime workspace:*, @temporalio/client and @temporalio/common 1.24.0 runtime deps.

Test: test/config.test.mjs after compile

Negative: bad endpoint/namespace/ID/state/queue/profile, extra env credentials, hash mismatch; no start

Stop: pinned enum/connection contract materially different

Receipt: config shape and pin checks

## T02 | Daemon and readiness | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `apps/agent-worker/src/main.ts`, `src/runtime/{daemon,health}.ts`, `test/lifecycle.test.mjs`

Must not write: generic host internals; duplicate SDK Worker

Read: canonical [process lifecycle](../../../../../../docs/technical/platform/agent-worker.md#process-lifecycle-and-health), host getWorkerStatus, config/admission, synthetic plugin

Algorithm: Export injectable daemon lifecycle, direct main executable. Install signals then Runtime.install shutdownSignals[] with sanitized logger before openTemporalHost. Startup 90s, state initially starting; verify config/bundle, acquire host, check namespace, only start if intent not latched; if already-starting await handoff then close once. Immediately observe termination, classify unexpected success/failure; one idempotent shutdown promise and deadline from first intent, close only after start settles, no native independent release. On startup/close deadline fail process nonzero even if pending I/O; main owns exit, never duplicate cleanup. Start HTTP fixed port 3003 on 0.0.0.0 Pod network, only GET /startup,/ready,/live empty codes, no Service, other paths 404. Serve only if state+copied status; polling states not remote evidence. On shutdown keep readiness false and close HTTP, clear timers/listeners, sticky error class. Explicit slots/cache/thread/grace/force per canon, no watchers/tuner; load bundle by codePath, exact plugin. Log safe start/stop/failure and physical Activity identity from 02, add monotonic nanosecond timestamp as bounded decimal string and unique random UUID process generation for each process.

Test: test/lifecycle.test.mjs fake timers/host/health

Negative: M01 delayed start after signal no readiness, exactly once cleanup; unexpected run and cleanup errors never exit 0

Stop: SDK start/force semantics conflict with deadlines

Receipt: lifecycle tests and fixed options

## T03 | Client and reconciliation | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `apps/agent-worker/src/client/{main,execution}.ts`, `test/client.test.mjs`

Must not write: daemon/native Worker imports, host, persisted transcript

Read: canonical [admission](../../../../../../docs/technical/platform/agent-worker.md#admission-exact-identity-and-observation); SDK getHandle/start/fetchHistory, pure profile

Algorithm: Commands `submit UUID` and `reconcile UUID` read one bounded UTF-8 stdin text (max 16KiB bytes, reject invalid UTF8, <=4096 code units, no trim changing payload); `get UUID RUN_UUID` no stdin. Required caller UUID recorded before native start, safe IDs on stderr/receipt only, stdout one JSON result classification. Config + same verifyNamespace, client-only Connection.connect({address,connectTimeout:"5s"}); start fixed Workflow/queue/args/reuse/conflict/followRuns false, timeout120s, no retries. Capture firstExecutionRunId, exact handle; reconcile resolves current describe to actual Run ID then exact getHandle, validate describe identity and first history start event type/queue, defaultPayloadConverter decode exactly one argument, profile/UUID, original request equality on reconcile. All exact get path checks including queue; no followRuns. Unknown/missing/mismatch classified separately; result shape validates Core typed outcome. Each admission/start/describe/history bounded by scoped 5s deadlines within total observation window (30s from acknowledged start or reconcile/get admission); result via withDeadline/withAbortSignal, abort on timeout and observe rejection before closing once; hard process 45s, nonzero safe failure on cleanup. No auto cancel or replacement.

Test: test/client.test.mjs fakes including never-settling wait

Negative: ambiguous start, duplicate, wrong queue/type/run/payload, malformed history and late result; no fresh start on reconcile/get

Stop: pinned decode/deadline semantics cannot establish exact scope

Receipt: exact command/JSON contract and negative receipt

## T04 | Operational entrypoint docs and offline join | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01–03

May write: `apps/agent-worker/README.md`, focused test updates within 03 write set

Must not write: legacy app, live runbooks that imply available command

Read: canonical contract, app main/client and tests

Algorithm: Document node dist/main.js and node dist/client/main.js commands and trust/namespace proof; explicitly not live ready, include M01/M02 and expected receipts, no test-control argument. Run joined package checks once.

Test: PROOF commands

Negative: no claim native proof, no real data/spend

Stop: build/test fails or imported unsupported module

Receipt: build/typecheck/test/graph receipt
