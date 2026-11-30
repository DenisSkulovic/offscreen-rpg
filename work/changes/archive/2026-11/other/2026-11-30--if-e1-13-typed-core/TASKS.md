# IF-E1-13 | task queue

Base SHA: `5d2e36946ad2e9237a445d86e64c5d41bd7d001c`; latest: recheck. Change state: READY; not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: Core root/workflow export writes; independent of Node packages; preserve existing closure.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Define versioned mission and strict admission | PLANNER-READY

DEPTH=PATCH

Requires: none (shared fixture equality with 04 checked in 16)
May write: `packages/ai/agent-core/src/missions/typed-contracts.ts`, `packages/ai/agent-core/src/index.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/agent-core/src/missions/contracts.ts`, `validate.ts`, `index.ts`; [CORE-CONSTRUCTION §1](../../../../open/inference-foundation/CORE-CONSTRUCTION.md#1-input-and-recipe); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Implement selected serializable types, exact fixture recipe/Workflow ID and pure strict validation with UTF8 bound helper. Keep existing MissionV1 untouched. No new runtime dependency, no payer/route override in input; bindings are trusted. Export types and ID helper from root. Freeze full exact §2.1 registry literal and exact instruction equality, not just bounded text.
Test: none — T03 owns build/test.
Negative: Wrong ID/version/extra key/untrusted recipe refuses before work.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Build new typed loop and static read wrapper | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/ai/agent-core/src/tools/typed-read.ts`, `packages/ai/agent-core/src/loop/generate-typed.ts`, `packages/ai/agent-core/src/runtime/execute-typed.ts`, `packages/ai/agent-core/src/workflow.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/agent-core/src/loop/generate.ts`; `src/runtime/execute.ts`; `src/tools/dispatch.ts`; [CORE-CONSTRUCTION §2](../../../../open/inference-foundation/CORE-CONSTRUCTION.md#2-deterministic-execution); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Implement exact deterministic recipe using existing Temporal SDK, named read then schema-only output, static validated tool input/output and one-read gate, sticky stop and cancellation. Export new execute function on Workflow-only surface. Do not alter old functions or history; no new Worker profile. Keep fixture schema exact and no Node imports. Actual native composition owned 16/D06. Use exact registry instructions/schema/tool and no altered binding before Activity.
Test: none — T03.
Negative: Second read/invalid result never succeeds, no provider retries, no raw SDK error.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Prove pure typed admission and preserve old behavior | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/ai/agent-core/test/typed-contracts.test.mjs`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/agent-core/src/missions/typed-contracts.ts`, `src/tools/typed-read.ts`, `src/loop/generate-typed.ts`; [CORE-CONSTRUCTION §3](../../../../open/inference-foundation/CORE-CONSTRUCTION.md#3-source-proof); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Add focused pure fixtures for admission, bytes, recipe phase selection and terminal decision (pure helper extraction in same owned new files by T02), denial/limit and one-read guard. Build and run existing offline tests; no live qualification. Joint actual SDK call-shape fixture owned 16. Assert same recipe but changed instructions refused before SDK/dispatchRead.
Test: repo root: `pnpm --filter @offscreen/agent-core build && pnpm --filter @offscreen/agent-core test`.
Negative: Wrong Workflow ID, extra tools and invalid typed content refuse; no changes to existing synthetic histories claimed proven by unit test.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
