# SPG-01 | Replace the generation-step callback lane

**State: proposed implementation packet, for independent readiness review. NOT commissioned.**

Repository `DenisSkulovic/offscreen-rpg`; integration `main`, inspected `d451115475a97449c3948ff8f68ba9356891cf6d`. Defended [SPG-D01](../../../designs/open/story-play-generation-step/README.md), candidate `8b7208fd99d44caf1ff12c040bba083968975122`, dossier blob `afbf017df02a1be2c46d21fa3bab2d957509684d`. Pass 03 persisted on `design/story-play-generation-step` at `8361020946ddacb0e009f250798dc06f0d2830d5` (last observed before current owner-recording assignment). The owner's agreement was interpreted in the conversation as ratification, supersession of the existing TEMPORAL-OPS-01 candidate with capabilities preserved, transfer of overlapping ownership and authority to plan, not construct. Cursor is recording the decision; verify the durable scope before admission. Usage agreement to `stepResultClearance` remains pending.

## Outcome

One procedural Story Play generation-step lifecycle replaces Models' `stepOperation` and six financial ports. Models owns native validation and supplier evidence; Usage owns money. Fix double release, actual-send cutoff, authoritative result recovery and codec-under-finance path. Preserve the defended I1–I7/H01–H06 semantics, all three native terminal capabilities, exact existing IDs, live/scripted isolation, preview, incident/recovery controls and public contracts. No new package, dependency, schema, migration, persisted receipt, digest format, Activity name/arguments, Workflow identity or retry policy. No paid calls, live activation, protected operations, control changes or permission expansion.

Requirements: [Story Play writing execution](../../../../packages/domain/story-play/REQUIREMENTS.md#writing-execution), recovery and invariants; [Models contract](../../../../packages/ai/models/CONTRACT.md); [Usage requirements](../../../../packages/commerce/usage/REQUIREMENTS.md#invariants); [spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md); [DUR E2 §7.1](../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#71-generation-step). The defended dossier and pass 03 own design semantics; this packet decides implementation and proof. Correct contradictions before commission.

## Mechanism map and scope

| Mechanism | Disposition | Physical scope (details in TASKS.md) |
| --- | --- | --- |
| Exact clearance | Add restricted read; retain state machine and publication clearance | Usage `src/composition/{clearance,index}.ts`, immutable binding helper in `dispatch.ts`, exact incident query in `db/queries.ts`, G02 fixture, agreed contract docs |
| Native execution | Modify preflight, typed native verdict, bounded invocation and transport fence | Models `src/execution/{execute-generation,step-invoker,transport,index}.ts`; native mapping/guard only for integration; existing unit/native tests |
| Supplier evidence | Move identity/qualification to Models; retain authenticated receipts | Models `src/execution/{step-invoker,transport,live-receipt,openrouter-generation,index}.ts`; existing receipt/lookup/invoker proof |
| Result custody | Modify authoritative row facts and SQL-only promotion | Story Play `src/writing/steps/{reserve,settle,capture}.ts`, `content/write.ts`, steps/content/custody fixtures |
| Recovery | Modify readback and native Run/cancellation handoff | Story Play `src/writing/steps/recover.ts`, `content/locks.ts`, `activities/create-activities.ts`, `workflows/attempt.workflow.ts`, existing recovery fixtures |
| Orchestrator & retirement | Remove financial callback lane, reconstruction, overrides, duplicate provider logic; transfer proof | Story Play `src/writing/steps/{generate-step,binding,step-facts}.ts`, `activities/{trace,create-activities,types,runtime}.ts`, bounded `writing/steps/settlement-report.ts` (from old candidate), existing tests; Models execution index and obsolete financial code, AGF-05/06 fixtures, living READMEs/CONTRACT, `docs/technical/platform/{inference,agent-core}.md` |

Retain authorize/release, input capture, double wire serialization, exact Usage permit mint/consume, executor fences, writer bounds, Agents/Temporal lifecycle. No raw Usage persistence SQL in Story Play. No changes to schemas, migration/lockfile, unrelated workspace/publication/admission, Worker/bootstrap policy, APIs or infrastructure. Package test-script path adjustments only if migrating a named test, no dependency change. New helpers stay in owning files; focused tests stay in existing test directories. Extra paths require a concrete integration reason and planner confirmation if consequential.

Scale: measured current orchestration files 926 + 791 = 1,717 source lines; five principal files (including invoker, settle, recover) total 2,562. Not a deletion estimate. Expect net orchestration reduction; readback and focused proof additions justified by H01–H06. Record actual footprint before acceptance; no line quota.

## Ownership and integration

One Change, six cards. Proposed target `implementation/story-play-generation-step`, created after accepted design/packet admitted to main and commissioned. Proposed Change `change/spg-01-generation-step-replacement` in dedicated worktree. Design constituent joins recorded implementation target under lock, then qualified Design join to main under main lock. No source on dossier branch or partial main checkpoint. Reconcile current lifecycle and catalog at admission; do not create a second target.

TEMPORAL-OPS-01 at `336eb6d3856c826b56b2ac06a2a9607167ae8815`: verify supersession and absence of overlapping active writes. Preserve its branch/evidence and actual sanitized settlement/lookup emissions (`settlement-report.ts`, `generate-step.ts`); integrate through existing Activity reporting, not a second authority. Search Attributes, Activity summaries, launcher readiness, UI and decoder remain separately outstanding. No decoder trust expansion or whole-branch merge. Usage concurrency/maintenance/recovery/sponsorship remain separately owned. ENT-SIMP-01, USG-SIMP-02, AGT-A01-01 and MONO-KNIP-01 reflected in baseline; use current gate and no exemptions.

T01 → T02 → T03 → T04 → T05 → T06. T01 is source-independent of T02/T03 but consent-gated. Serial for one economical worker and shared export/build/test custody. Coordinator owns index, commits and integration. Temporary seams on private Change branch only until T06 consumes/retires; never two production paths, no partial qualification. Gate each card, final combined proof once. No construction until durable authority, Usage coordination, independent plan READY verdict and explicit commission.

## Closure

[TASKS.md](TASKS.md) assigns mechanisms; [PROOF.md](PROOF.md) assigns actual commands and acceptance. Require complete consumer census/retirement, indispensable real DB and Temporal proof, independent built-result acceptance, target-copy gate and proportionate merged-tree evidence. Failed indispensable check stops publication. Archive, exact landed SHA, retire only clean integrated worktrees. No automatic live permission or next Change.

Planner inspected named main and current scripts/fixtures read-only. No tests/builds/runtime experiment run; no local worktree/infrastructure access. Proposed names are planner choices, not existing code. Independent plan verdict pending.
