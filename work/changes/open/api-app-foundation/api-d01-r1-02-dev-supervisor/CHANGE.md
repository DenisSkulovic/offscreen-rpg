# API-D01-R1-02 | Align API supervisor termination

**Status: PROPOSED — pre-ratification planning record, NOT an implementation packet, Ready or commissioned.**  
**Repository:** `DenisSkulovic/offscreen-rpg` · **Source evidence:** `3cd49f2709648de54cf5f08e2f424d910be7080b` · **Proposed target:** `implementation/api-app-foundation` (not created).  
**Authority:** [API-D01 candidate](../../../../designs/open/api-app-foundation/README.md), [group register](../README.md); final reconciliation, independent design defense and owner ratification pending.  
**Prerequisites:** R1 accepted shutdown budget; Dev owner grants the exact shared-file scope; no source predecessor for isolated supervisor test.

The named scope below is for owner/committee reconciliation. File/symbol anchors are inspected evidence or explicitly proposed additions, not authorization to edit. After the design gate, finalize task cards, source map, proof fixtures and readiness for this precise scope; no implementation agent is assigned investigation or architecture choices.

## Intended delta

`tools/dev-environments/runtime/compile-watch.mjs` blob `e9099282a8bc3ca6102e572c32f73321266722a7`: `CHILD_STOP_TIMEOUT_MS=10000`, `WORKER_RUNTIME_STOP_TIMEOUT_MS=40000`, `POST_SIGKILL_EXIT_TIMEOUT_MS=5000`. `resolveRuntimeChildStopTimeoutMs(role)` currently returns 40s for worker else 10s; runtime force-exit wait uses 5s for worker else runtime child timeout. `stopChildBounded`, `shutdownSupervisor`, reload path and main options share this logic. API proposal requires 25s app absolute shutdown and 45s dev pod grace. No generic supervisor replacement.

Select API runtime TERM allowance 30000ms, post-SIGKILL 5000ms in both default resolver/CLI and effective injected runtime option path. Keep compiler 10000ms and worker 40000/5000ms unchanged; non-API roles unchanged. Preserve supplied explicit options (test injection), error/exit classification, no replacement before previous child exit, and ordinary park/slot custody. Use one explicit API branch in existing resolver and same force-wait policy on reload and shutdown; no common new runtime package. Scope only this file plus `tools/dev-environments/test/dev-compile-watch.test.mjs` (`61a248badfa2740dbe2d0cd875b55c4ac950c4e9`) and affected factual docs if required. Do not edit Worker source, Helm, image or shared slot admission. No local pod/slot operation.

## Proof and integration

Focused `node --test tools/dev-environments/test/dev-compile-watch.test.mjs` (already existing). Proposed cases: API resolver default 30000; worker 40000; compiler/default unchanged; API stop and reload pass correct TERM/post-KILL allowances; intentional termination and bounded force-kill only after budget; no replacement while old child not proved gone. Use existing fake child/test timer seams, no wall-clock 30s sleeps in offline suite. R1-03 owns rendered pod grace and joint native supervised reload/exit. Source-only join may precede R1-01; deployment remains joint. Coordinate exact collision with Dev and Worker before dispatch; inspect installed supervisor source/fixture drift and actual CLI options on final revision. No verification result or commission yet.
