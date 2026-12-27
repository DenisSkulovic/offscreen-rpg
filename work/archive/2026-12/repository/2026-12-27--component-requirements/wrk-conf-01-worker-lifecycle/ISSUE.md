# WRK-CONF-01 | The Worker's lifecycle meets its requirements

**Type:** Fix
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-REQ-01](../wrk-req-01-worker-requirements/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 ("close them one by one")

## Outcome

WRK-14, WRK-21, WRK-24, WRK-26 and WRK-30 of the [Worker requirements](../../../../../../apps/worker/REQUIREMENTS.md) are built, and their specification tests pass.

## Requirements

- **Kind of change:** corrective maintenance against the baseline. Those statements are unchanged; their tests judge the result.
- **Built to:** WRK-14, WRK-18, WRK-19, WRK-21, WRK-24, WRK-26, WRK-30 and WRK-43.

## Changes

- **The host owns the shutdown signals.** The Temporal Runtime is installed with no signal handlers of its own. On SIGTERM or SIGINT, the host marks the shutdown (readiness turns false at once, WRK-19) and asks the Worker to drain. A `run()` that ends with no shutdown asked for fails the host (WRK-26).
- **Forced stop.** A signal starts a deadline of the drain deadline plus `WORKER_SHUTDOWN_CANCEL_MS`. If the stop outlives it, the host stops waiting, skips closing resources that stuck units may still hold, and the process exits nonzero (WRK-21, WRK-24). The SDK's `shutdownForceTime` is set to the same bound, so its own cleanup starts too, but the host does not rely on the SDK's rejection: the SDK may wait for activities during finalization.
- **A signal during startup.** The Worker still runs and is asked to drain at once, so the exit is clean. A Worker that never ran keeps the SDK connection, which refuses to close, so the host skips closing it.
- **Readiness.** Readiness also requires the Temporal frontend's gRPC health service to report the workflow service as serving (WRK-14). That call carries a deadline equal to the readiness bound, and every readiness check answers within `HEALTH_READY_TIMEOUT_MS` (WRK-30). Under WRK-14's definition, object storage is not a required dependency: only payloads over the claim threshold use it.
- **Settings:** two new settings, each validated against a range (WRK-43).
- **Testing seam:** `runTemporalWorker` takes the SDK's entry points as an optional argument, so the lifecycle tests pass a fake SDK. The module hook they used before is an experimental Node feature, which the strict lint presets refuse. The health enum comes from `@temporalio/proto`, now a direct dependency.

## Review

An independent review of the first revision found no Critical issues. Its findings, and what was done with each:

- **H1:** a signal during startup made the clean exit fail, because closing the connection threw. Fixed, and tested.
- **M1:** a forced stop was bounded only up to the SDK's rejection, and cleanup could wait on held resources. Fixed: the host keeps its own deadline and skips cleanup after it expires.
- **M2:** the frontend health call had no deadline. Fixed.
- **L1:** health startup sat outside the cleanup. Fixed.
- **L2:** the WRK-26 check cannot fire with the real SDK today. Kept, because it documents WRK-26.
- **L3:** SIGQUIT and SIGUSR2 no longer drain the Worker. This is consistent with WRK-18, which names only SIGTERM and SIGINT.

A second pass confirmed that H1, M1 and M2 are closed. It found two more issues, both now fixed and tested:

- a signal while the role was still starting was not bounded;
- removing the signal listeners before cleanup let a second signal cut cleanup short.

A role whose start fails still leaves the native Worker unfinalized; the process exits nonzero anyway.

## Verification

- `node --test test/*.test.mjs` in `apps/worker`: 43 pass, 5 todo (the observability statements, which are WRK-CONF-02), 0 fail.
- The real SDK accepts the Runtime install (the spawn test reaches the connection). The frontend health call and the forced stop are proven against a fake SDK only. On a Temporal server they are NOT RUN, because no `TEMPORAL_CLI` is installed.
