# DE-E1-02R2 | Agent Core cleanup terminal-status allowlist

**State: Done (offline corrective source; native qualification NOT RUN, remains DE-E1-03).** Source SHA `6b68bf917c0fa216564b72b8e24dd2007bb148b8` on `change/de-e1-02r2-terminal-allowlist`, from the post-E2 synchronized `implementation/durable-execution` at `3022a63d44c36e728a5313ed9694716066cdf206`. Owner-commissioned 2026-11-29 as one narrow refinement of the archived [DE-E1-02R](../2026-11-28--de-e1-02r-telemetry-custody-correction/CHANGE.md) cleanup contract. The DE-E1-01, DE-E1-02 and DE-E1-02R receipts are preserved unchanged.

**Correction:** `packages/ai/agent-core/test/qualification.mjs` `close()` accepted any nonempty status other than `RUNNING` as terminal. It now uses the explicit allowlist already in the plain consumer (`COMPLETED`, `FAILED`, `CANCELLED`, `TERMINATED`, `TIMED_OUT`, `CONTINUED_AS_NEW`) through exported `isTerminalStatus`. An unknown or unspecified status stays unverifiable, so the run remains a residual with outcome `uncertain` until the existing bounded cleanup deadline. The bounded 30 s ceiling cleanup grace and the external 480 s process ceiling are unchanged.

**Proof (offline, fakes only):** new fixture in `infra/verification/smoke/temporal/qualify.test.mjs` (allowlist truth table plus a fake host reporting `UNSPECIFIED` and an empty status; both must stay residual). It fails against the previous predicate (32 pass / 1 fail) and passes with the correction (33/33). Agent Core build, typecheck and tests 33/33 pass. No other source change.

## Reconciliation ledger

| Affected selected claim/heading | Authority | Target delta | Source delta & inspected SHA | Status/evidence tier | Negative proof | Map/link update |
| --- | --- | --- | --- | --- | --- | --- |
| Cleanup requires verified terminal settlement (IR-H01) | archived DE-E1-02 EXECUTION, incremental custody receipt | unchanged contract; predicate tightened | `packages/ai/agent-core/test/qualification.mjs`; SHA `6b68bf917c0fa216564b72b8e24dd2007bb148b8` | source-tested with fake host; native NOT RUN | unknown/empty status stays residual | Design README receipts table |
