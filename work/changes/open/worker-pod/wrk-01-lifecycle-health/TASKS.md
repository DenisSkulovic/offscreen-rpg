# WRK-01 | task queue

Base: CHANGE. Proposed, none selected. T01 then T02 then T03 serial; no parallel source/build. Contract: current FIRST-WORKER §§2–6. No TMP wrapper prerequisite. Local owner verifies installed SDK 1.24.0 and mapped exact callers before readiness.

## T01 | Native app lifetime and pure admission | candidate only

DEPTH=PATCH

Write `apps/worker/src/{bootstrap.ts,main.ts,config/env.schema.ts,health/server.ts}` and delete `src/diagnostics.ts` only in this slice. Read source map and exact SDK native contract. Replace createWorkerBootstrap/BootstrapDeps/state/AbortController/timers/role callback with app-local `runTemporalWorker(config, registration)` concrete native sequence and signal flag. Native Runtime SIGINT/SIGTERM enabled, no direct shutdown on signals; health local failure alone uses guarded native shutdown if RUNNING, after late create if needed. Await native run, close connection only before Worker exists or after fulfilled run+STOPPED; preserve failed acquisition/run/cleanup distinctions, independent health cleanup; process exit after ordinary result. No app watchdog; exact native options/probes from FIRST-WORKER. Validate common config without fake roles or timeouts; no empty workload. Production main fails before I/O with static reason. Safe fixed messages, native raw output suppressed as specified, no diagnostics catalog. No chart/dev or shared OBS edit. T02 removes obsolete probe sources and changes dependent tests before typecheck/build; intermediate branch only. Stop if exact installed SDK signal latch or native option type differs.

## T02 | Test-only workload and dependency closure | candidate only

DEPTH=PATCH

Write `apps/worker/test/fixtures/{main.mjs,activities.mjs,workflows.ts}`, `test/{config,lifecycle,temporal-probe}.test.mjs` (retire old factory/role-specific tests, replace discriminators), `test/integration/native-process.test.mjs`, app package.json/README and remove `src/roles/temporal-probe/` files. Shared lockfile under actual owner custody. Fixture directly imports built bootstrap and config; uses actual native Workflows path and fixture activities, existing isolated route admission, no test flag in src. Preserve existing activity behavior/proxy timeout/retry and history proof. Child test entry changes to fixture, standard `/readyz` etc; replace event-catalog assertions with actual health, exit and history witnesses, safe bounded messages only when necessary. No extra fixture compiler or native abstraction; src tsconfig unchanged. Remove app TMP dependency, move activity/workflow deps to dev-only if all imports test-only, update lock via normal pnpm. Clear stale dist only in owned build workspace; check no old role or fixture in clean src/dist closure. Typecheck/build/test, no live provider.

## T03 | Focused source acceptance and native proof preparation | candidate only

DEPTH=PATCH

May write focused Worker tests only, including isolated test-only startup checkpoint child. Actual installed native factories temporarily instrumented in test child: original connect/create awaits, checkpoint sent before returning result, signal ack before release; no production seam. Preserve all prior five native witnesses plus late connect (no create), late create (one run, actual SDK latched shutdown, never ready), running/repeated SIGTERM/SIGINT, failures and safe connection custody. Tests may use controlled native doubles for failure paths; native process proof is separately authorized. Run offline typecheck/build/unit and diff check; production main exits nonzero, no fixture closure, no old role or TMP import. Confirm actual INFRA/DEV compatible disablement and release artifact postconditions from their accepted changes before integration, not modify their files. Stop on unknown caller/owner or actual native contradiction, return evidence rather than building another lifecycle. No deployment, no real product activation.
