# ST-E1-01 | Strict local data, identity and commitment primitives

**State:** Done (source-only gate) 2026-11-30 on `implementation/storyteller-mission`, source commit `60c43312998cc7d224d17088f7126c93b7279333`; build/typecheck/lint/tests NOT RUN, ST-A1/A8 compiled proof remains with ST-E1-06. Historical readiness: READY per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; commissioned 2026-11-30. **Kind:** implementation. **Baseline:** `d0e58167c0acb9873dafc3512ce0b358ee7e74e7` (`main`). **Owner authority:** [ratification at 37eb5d7a5dc8170a297913686c510122262cee92](../../../../../../work/designs/archive/storyteller-mission/OWNER-ACCEPTANCE.md), no implementation commission. **Integration target:** `implementation/storyteller-mission` (create only under later explicit commission); `change/st-e1-01-local-contracts` isolated linked worktree. [Group register](../../../../../designs/archive/storyteller-mission/implementation-record/README.md).

## Implementation first-screen brief

3 bounded serial cards; one coherent source outcome. Current contract, exact source and proof routes: [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md). Active implementation estimate: 5–15 minutes per bounded card, heuristic only (actual cost unknown). Heavy/assembled acceptance owned by acceptance lead, no paid child repeatedly running the suite.

> **Source:** [ST-E1-01 canonical contract](../../../../../../packages/storyteller/NARRATIVE-V1.md), verified existing manifest/tsconfig and selected actual caller anchors in group source map. New code only; no existing consumer rewrite.
> **Trap:** a validated local observation or digest is neither authorization nor a successful operation receipt. No model execution, new package, provider calls, actual Library/Workbench effects or public publication.
> **Target criterion:** Strict local data, identity and commitment primitives. None; ratified canonical contract and pre-freeze census required.
> **Route:** parent selects one eligible T-ID from TASKS only after readiness, explicit commission, actual named predecessors and path ownership. Source-only construction; source postcondition and test artifacts verified; all actual behavior assigned to ST-E1-06.

## Exact scope and exclusions

Permitted lasting writes (only after commission):

- `packages/storyteller/src/narrative-v1/capture.ts`
- `packages/storyteller/src/narrative-v1/contracts.ts`
- `packages/storyteller/src/narrative-v1/commitments.ts`
- `packages/storyteller/test/narrative-v1-contracts.test.ts`

Predecessors: None; ratified canonical contract and pre-freeze census required. Shared writes: one Change worktree; no other Change may write these paths. 06 serializes manifest/export edits; no lockfile changes. Generated dist/test output isolated in owned worktree. No external resources, app/Worker wiring, legacy migration/cutover, provider/SQL/Temporal, live calls, credentials, deployment, queue edit or successor commission. No selected product/technical policy changes; canonical promotion is already in this planning handoff.

## Acceptance and assigned proof

Source-only construction; source postcondition and test artifacts verified; all actual behavior assigned to ST-E1-06. Proof assignments: A1/A8 foundational contracts. See [PROOF](PROOF.md). Actual ST-J1–J4 held. No owner decision deferred to worker. M01 pre-freeze census and independent readiness still required; stop on material drift.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Selected authority and exact change/no-op | Related documents/maps to inspect | Evidence/decision |
| --- | --- | --- | --- |
| Product | unchanged because no player-visible route or authority behavior is changed; `docs/product/storyteller/behavior-and-quality.md` selected isolated E1 note remains | [behavior](../../../../../../docs/product/storyteller/behavior-and-quality.md) | No user-facing scene or tool activation |
| Technical | unchanged because ratified local contract remains the selected source target; `docs/technical/storyteller/prompts-and-tools.md`, `packages/storyteller/NARRATIVE-V1.md` | [technical](../../../../../../docs/technical/storyteller/prompts-and-tools.md), [ST-E1-01 canonical contract](../../../../../../packages/storyteller/NARRATIVE-V1.md) | Exact approved scope and construction contract; actual behavior proof remains distinct |
| Code | changed: `packages/storyteller/src/narrative-v1/capture.ts`; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/commitments.ts`; `packages/storyteller/test/narrative-v1-contracts.test.ts`; negative: A1/A8 foundational contracts actual discriminators assigned to ST-E1-06 | SOURCE-MAP and group PROOF | Source-only construction; source postcondition and test artifacts verified; all actual behavior assigned to ST-E1-06. |
| Related | unchanged because existing callers, dependency graph, package map and public runtime routes retained; package README already routes selected target | [package README](../../../../../../packages/storyteller/README.md), group SOURCE-MAP | No legacy edits or extra consumer edge; 06 proves old/new exports |

At closure fill actual four-plane reconciliation and proof receipt from exact joined source/diff; preserve canonical owners, repair only authorized relevant links; if a new material claim would be required return to planner. Parent owns lifecycle archive/join on recorded Design branch, no main join.
