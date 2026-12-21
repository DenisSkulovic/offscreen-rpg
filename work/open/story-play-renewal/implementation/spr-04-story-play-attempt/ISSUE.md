# SPR-04 | Story Play attempt: durable execution, model calls, workspace, recovery, inspection

**State:** Done
Joined the renewal, merged to `main` in `e6c836bb8`; epic acceptance (built-result review, scripted journeys) pending.

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined.

**Outcome:** an admitted attempt runs as durable background work: the Storyteller orients, uses its tools on the Library and its workspace, makes guarded paid model calls, submits one proposal, seals, and the step publishes through SPR-03's `publishStep`; failures, holds, cancellation and recovery behave as required; development inspection shows it.

**Carried from SPR-03 review:** L5: the Usage operation's deadline must cover an attempt that starts late; set it from the attempt's start deadline plus its work deadline.

**Requires:** SPR-01 (USG-56, USG-57), SPR-02 (MOD-35, MOD-36, and MOD-25 for scripted settlement), SPR-03 (tables, commands, `publishStep`, harness bodies).

**Requirements:** [Story Play](../../../../../packages/domain/story-play/REQUIREMENTS.md): The Storyteller's step (SP-50 to SP-69), The workspace (SP-70 to SP-74), Retrying (SP-43 to SP-46, execution side), Recovery (SP-110 to SP-115), Execution modes (SP-120 to SP-122), Erasure (SP-131), Development inspection (SP-140 to SP-143), Best effort (SP-181, SP-182), Invariants (SP-172, SP-173), Bounds (SP-196, SP-197, SP-199). Binding design for the model-call lifecycle: [generation-step design](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/PROPOSAL.md) sections I1/H05, I2/H02, I3–I4/H03, I3/H04, H01 and I7. Specification tests: `test/spec/integration/{step,model-calls,workspace,publication,recovery,modes,inspection}.integration.ts`, the execution-side cases of `retrying`, `reading` and `erasure`, and `test/spec/durable/*`.

**Mechanism map:**

| Mechanism                                                                                      | Disposition                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legacy writing (`legacy/writing/`: mission, turn, drafts, retained drafts, composition digest) | **Remove** with the legacy folder (SPR-05); **Add** `src/writer/` and `src/steps/`. A source review of the legacy turn composition and call custody records what is reused verbatim, judged by the new tests. |
| Legacy workspace (working sets, files, receipts)                                               | **Remove** later; **Add** `src/workspace/` on `story_workspace_revision`                                                                                                                                      |
| Legacy execution, activities, workflows, reconcile                                             | **Remove** later; **Add** `src/workflows/`, `src/activities/`, `src/recovery/`, the `./worker` entry                                                                                                          |
| Legacy inspection (designation, access, streams)                                               | **Remove** later; **Add** `src/inspection/` on the opening step's opt-in and `story_inspection_audit`; the dev stream is judged and reused if it meets SP-141 and SP-181                                      |
| Harness `storyteller`, `runAttempt`, `recover`, `inspection`, `provisionDurable`               | **Add** bodies                                                                                                                                                                                                |

## Subtasks

Base: the integration branch after SPR-01, SPR-02 and SPR-03 joined; recheck before dispatch.
Shared resources: `test/spec/harness.ts` → T03 (`storyteller`, `runAttempt`, `startedStory`, `holdClearance`, the `Fault` and `ScriptedStep` kinds), then T04 (`recover`, `deliverEvidence`, `provisionDurable`) and T05 (`inspection`, `audits`, `diagnostics`, `previewFails`, `diagnosticsFail`); the `./worker` entry → T03; no migration (the tables are SPR-03's; a missing column is reported to the coordinator, who adds a migration under SPR-03's ownership rules).
Order: T01 and T02 in parallel → T03 → T04 and T05 in parallel.

### T01 | workspace and the Storyteller's tools | Ready

Mechanism: per-step workspace revisions and the tool set over the Library, passages, workspace and skills.
Outcome: the workspace tests pass at the tool level, driven by T03's runner once it exists; until then, the tool functions are exercised by `workspace.integration.ts` cases that call them through the step.
Start from: Agents' tool binding and workspace tools (`@offscreen/agents`), Document Collections reads as of an edition, Storyteller skills.
Requirements: SP-54 to SP-57, SP-70 to SP-74, SP-196, the tool table of [E1-INTERFACE](../../E1-INTERFACE.md#the-storytellers-tools-sp-54).
Boundaries: no model calls, no attempt states.
Algorithm: each tool call has the effect key `(attempt, ordinal)`; a write is applied by inserting `story_tool_call` and the revision in one transaction, and a redelivery with the same key returns the recorded result (SP-57). A write whose acknowledgement is lost is `unknown` until recovery reads the row.
Tool names and inputs follow Agents' bindings (`read_file`, `list_files`, `grep`, `write_file`, `edit_file`, `delete`, `move_file` with `source`, `destination`), with the Agents turn id equal to the attempt id; the spec's `workspace_*` names and shapes in `target.ts`, `E1-INTERFACE.md` and the spec files change to them first (SPR-06 T08 handed this here, since nothing bound tools before this subtask).
Disappears: none outside legacy.
Tests: `workspace.integration.ts`, the SP-54 to SP-57 cases of `step.integration.ts`.
Gate: pnpm check:structure
Stop: an Agents tool contract that cannot carry the effect key.

### T02 | the guarded model call | Ready

Mechanism: one model call from deadline to settlement, and its recovery.
Outcome: the model-calls tests pass.
Requirements: SP-58, SP-59, SP-65 to SP-69, SP-115, SP-172, SP-173; USG-56, USG-57; MOD-35, MOD-36.
Algorithm, as the generation-step design states it: fix the deadline before reserving (I2/H02); record the exact input, then reserve with the call's identity and binding (I3–I4/H03); authorize once and send once through the prepared step (I1/H05); accept the result only when it is the committed, unerased one and `attemptClearance` reports it `clear` (H01); release a reservation refused or cancelled before send exactly once, proven by Usage; hold the charge on two effect identities (I3/H04); after cancellation, settle and never use a late result (I7). Recovery replays a reservation only with `expect: 'existing'` and changes nothing until the finance facts are known.
Boundaries: no tool or workspace code; no publication.
Tests: `model-calls.integration.ts`; negative: a lost response is resent only after release is proven, and `sendPermits` stays at one per physical send.
Gate: pnpm check:structure
Stop: any step of the design that Usage or Models cannot express as built in SPR-01 and SPR-02 (report; never add a second financial path).

### T03 | the attempt and its execution | Ready after T01, T02

Mechanism: the attempt workflow and activities, orientation, the Agents turn, `submit` and seal, failure reasons and operation closure, cancellation, modes, the publish trigger, the `./worker` entry, and the harness `storyteller` and `runAttempt`.
Outcome: the step, publication, modes and the execution-side retrying, reading and erasure tests pass.
Requirements: SP-50 to SP-53, SP-60 to SP-64, SP-43 to SP-46, SP-120 to SP-122, SP-131, SP-197.
Algorithm: the workflow takes the attempt id; `begin`, in one `financeTransaction`, locks the attempt and, if it is `admitted`, calls `bindExecution(operationId, executionRef)` and sets `running` with that reference (otherwise returns its state); each model step is T02's call; tool calls are T01's; `submit` runs `checkProposal` and the Library checks that need state (SP-96's `spoiler-limit`, now in `publish()` as `refuseBeyondSpoilerLimit` from SPR-06 M1, moves or is shared here so it is correctable before the seal), returns problems as a correctable result, and on success stores the proposal and sets `sealed` in one transaction; then `publishStep`. A known failure (limit, deadline, model failure, invalid proposal per SP-46) sets `failed` with its reason and `closeOperation(failed)` with the attempt's execution, in one finance transaction; an unknown outcome sets `held`. Erasure first changes from SPR-03's direct `failed` mark to a cancellation request the attempt honors (SPR-06 E1). Cancellation (revocation, erasure, SP-64, SP-131) stops new calls, lets in-flight calls settle or release, then fails the attempt with `cancelled` and closes the operation as failed; while an outcome is unknown it is `held`. `publishStep` returning `pending` is retried by the workflow with backoff until its run timeout, then left to recovery.
Tests: the files above, plus `test:spec` unit.
Gate: pnpm check:structure
Stop: a configuration captured at admission (SP-52) that Storyteller or Stories cannot pin.

### T04 | recovery and the durable suite | Ready after T03

Mechanism: the periodic bounded pass, the engine lookup, `provisionDurable` and the durable tests.
Outcome: `recovery.integration.ts` and `test/spec/durable/*` pass.
Requirements: SP-50, SP-110 to SP-114, SP-199.
Algorithm: per pass, up to the row limit, oldest first: start `admitted` attempts whose start is overdue; publish `sealed` attempts whose execution ended; fail an ended, unsealed attempt only when every call is settled or released and every tool effect known (SP-112), else hold it; fail an attempt never started by its deadline only when the engine reports no execution (SP-113), closing its never-bound operation with `closeOperation(failed)` and a null execution. An execution counts as ended only on the engine's answer or after its run timeout with the engine not knowing (SP-111). The pass ends at its run timeout (SP-114).
Tests: the files above (`test:spec:durable` runs the Temporal test server; one heavy suite at a time).
Gate: pnpm check:structure
Stop: none beyond the epic's.

### T05 | development inspection | Ready after T03

Mechanism: `createInspection`, the opt-in, the audit, the live preview, activity diagnostics.
Outcome: `inspection.integration.ts` passes.
Requirements: SP-140 to SP-143, SP-181, SP-182.
Algorithm: every read and stream checks the allowlist, the story's opt-in and current read access, writes the audit event first, and answers `not_found` on any denial or audit failure.
Tests: `inspection.integration.ts`.
Gate: pnpm check:structure
Stop: none beyond the epic's.

**Closure:** joins the integration branch with the named suites passing; the README source map describes the new execution modules.
