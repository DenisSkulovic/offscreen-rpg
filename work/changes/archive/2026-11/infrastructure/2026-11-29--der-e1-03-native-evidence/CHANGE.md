# DER-E1-03 | Native qualification process and evidence continuity

**Status:** Done at source scope 2026-11-29; native NOT RUN (not authorized). Commissioned on `change/der-e1-03-native-evidence`, base `9438310f7`; source T01 `3cc2e6f53`, T02 `28da17ceb`, T03 `08ae75029` + `e6775c510`; READY per [independent pass 03](../../../../../designs/archive/developer-environment-reliability/implementation-record/committee/readiness-03.md) (residual H03 closed). **Baseline:** `eb38918dbb42dca0033b8e2a09db34c83188fdcb` (`main`). **Target:** `implementation/developer-environment-reliability` (create only on commission); individual Change branch/worktree. [Group register](../../../../../designs/archive/developer-environment-reliability/implementation-record/README.md).

**Outcome:** native acceptance cannot pass on missing lease, a reused Pod name, mixed container incarnations, or silent log truncation. Closes A3 and the narrowly inspected native adapter evidence holes. Depends on 01 shared ownership and 02 actual image contract; no Worker Runtime architecture redesign or expansion of mission cases. Preserve original oracle and case cardinality. Qualification is still NOT RUN until owner operates exact joined source.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [EXECUTION](EXECUTION.md).

Coordinator owns bounded task receipts, exact scoped diff, assigned checks, serialized join and normal retirement. No live Docker/Kind/SQL/Temporal/provider operation, registry migration, tenant deletion, release edits, or changes outside write ownership. Injected fixtures only. Canonical documentation and evidence reconciliation belong to acceptance lead at joined tip; do not race the concurrent technical-knowledge renewal. Report any material source drift, unsafe intermediate state or failed required check to planner. No new queue selection.

## Closure receipt (2026-11-29)

**Proof (injected fixtures only, no live operation):** PROOF command (`qualification-native` + `qualification`) plus the new `qualification-watch` suite: 90/90 PASS (baseline 59/59; T01 69, T02 75, T03A 81, T03B 90). Worker mutation checks: T01 each process gate; T02 begin/end set, journal hydration, `--limit-bytes`; T03B H03 final gate, Activity check, custody checks. Native qualification, live operations and provider calls NOT RUN; no credit toward the 17-case oracle. Case IDs and counts unchanged.

**Material deviations (none Critical/High):**
- T01 left `qualification.mjs` initial/park gates unchanged (they already require literal `processesStopped === true`); added tests only. Lifecycle `probeLoopbackPortOccupied` reports connect error/timeout as free, used as the contract specifies.
- T02 `defaultRun` now returns raw `stdoutBytes` for strict UTF-8; admitted-node set comes from journaled `artifact.nodes`, falling back to the owner record's `binding.nodes` at first observation; Pod NotFound recognized from kubectl stderr text (unverified live).
- T03A legacy unmarked retained logs are refused in `logs.collect` (`retained-unmarked`), not returned as tagged historical text; `summarizePodEvent` selects the named `agent-worker` container; the old watcher test moved to `qualification-watch.test.mjs`; watcher treats the run finalized when the last journal record is a non-halted finalize `stage-end` and `receipt.json` exists.
- T03B final privacy requires `running` watcher custody; `closed-after-finalize` is accepted for shutdown evidence only.

**Open items transferred (none Critical/High):**
- Low: late-canary test, `perUid` missing cases and append-failure propagation not mutation-checked; no end-to-end zero-event Activity fence test; "historical receipt preserved" test only asserts receipt immutability.
- Low: real-adapter wiring of retained `perUid` and the default `readPod` kubectl path verified by fixtures only; first live proof is the owner-authorized native run.
- Low (readiness pass 03): typed final-observation reason appears as `final-observation-unavailable:<code>`.
- Medium (from 02): `loadApp` stale-composition refusal still has no direct test.
- Acceptance lead: reconcile `docs/technical/platform/developer-environments.md`, `docs/technical/platform/agent-worker.md`, `docs/runbooks/dev-worktree-stacks.md` (M01 cooperative PID limitation, M02 verification cost, retained-stream custody and watcher claim operation). Joint 01–03 acceptance: owner authorizes one exact owned dev slot, bounded native smoke then the original 17 cases on a fresh run ID (TASK-WR-NATIVE).
