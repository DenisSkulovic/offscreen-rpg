# IF-E1-02 | task queue

Base SHA: `5d2e36946ad2e9237a445d86e64c5d41bd7d001c`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: `packages/usage-policy/package.json`; after 01.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Define strict metrics, scopes and selectors | PLANNER-READY

DEPTH=PATCH

Requires: 01 joined (new resolver export and legacy forwarder)
May write: `packages/usage-policy/src/budget-types.ts`, `packages/usage-policy/src/budget-policy.ts`, `packages/usage-policy/package.json`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/usage-policy/src/usage-policy.ts`; [POLICY-CONSTRUCTION §2](../../../../open/inference-foundation/POLICY-CONSTRUCTION.md#2-budget-contract)
Algorithm: Implement the exact strict schemas, canonical unit vector and snapshot/selector validation from §2; add compiled subpath export. Reuse existing window schemas, do not broaden V1. Registry finite and trusted; represent absence/empty explicitly. Do not add billing, new metering units, storage or hashes here.
Test: none — source gate; T03 proves.
Negative: Wrong scope/unknown selector/duplicate ID/undefined or missing metric cannot parse.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Resolve plan and window predicates | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/usage-policy/src/allocation-plan.ts`, `packages/usage-policy/src/window-semantics.ts`, `packages/usage-policy/src/budget-policy.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/usage-policy/src/budget-types.ts` (T01); [POLICY-CONSTRUCTION §3](../../../../open/inference-foundation/POLICY-CONSTRUCTION.md#3-plan-resolution-units-and-period-arithmetic); `packages/usage-policy/src/usage-policy-resolution.ts`
Algorithm: Implement complete-vector validation, unconditional legacy translation, exact AND matching, compatible duplicate minimum, stable-key sorting and deterministic canonical serialization per §3. No partial allowed plan. Window calculations explicit instant; no process clock. Export public names through facade. Use bigint arithmetic, decimal strings on serialized values, no data access.
Test: none — source gate; T03 owns tests.
Negative: Incompatible revision, missing required scope and unregistered selector deny; no implicit zero.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Prove composition and history-independent policy identity | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/usage-policy/test/allocation-plan.test.ts`, `packages/usage-policy/test/window-semantics.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/usage-policy/src/allocation-plan.ts`; `packages/usage-policy/src/window-semantics.ts`; [POLICY-CONSTRUCTION §4](../../../../open/inference-foundation/POLICY-CONSTRUCTION.md#4-discriminators)
Algorithm: Build explicit V1 profiles, registry and current-snapshot fixture. Exercise full vector, grant replacement, overlapping limits and nonmatching routes, stable keys, min duplicate, wrong scope and missing/empty distinction, window rollover, canonical sorting, high integer money. Pure fixture tests plan quantity only, not SQL conservation; no second real route. T03 must assert no new external dependency.
Test: repo root: `pnpm --filter @offscreen/usage-policy build && pnpm --filter @offscreen/usage-policy test`.
Negative: Grant omission does not omit shared account entry; incompatible definition and 101 entries refuse; cutoff equality and future dispatch excluded.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
