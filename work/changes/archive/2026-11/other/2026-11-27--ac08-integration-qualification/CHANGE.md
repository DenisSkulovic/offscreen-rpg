# AC08 | Maintained runtime qualification and E1 joint acceptance

**State:** IMPLEMENTED — source gate passed; joint acceptance NOT RUN

**Kind:** implementation

**Target:** `implementation/agent-core-monorepo-map`. **Source baseline:** `1cf22fe0f512b5dd92b5cedaa2d35a3fe27cee7c` (main). Reviewed R10 `5ea13cc6ac6ade8c3909acbecd54a039ceeb17fe`. Final readiness confirmed at `96f0a26904a6a6e1fb07dfac0ccad618ea634ab2`; [review and owner commission](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/agent-core-monorepo-map/implementation-record/READINESS.md#targeted-independent-re-review--2026-11-27). Recheck actual latest target, plan guard and unrelated worktrees before dispatch. No paid/live/destructive permission. [Group schedule](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/agent-core-monorepo-map/implementation-record/README.md).

## Outcome and authority

One explicit maintained provider-free harness proves the complete E1 contract, existing workspace/app compatibility and no production exposure; final source join and joint acceptance are distinct.

**Gap:** Owner-operated P0/P1 and patched replay establish feasibility only. Maintained source build, pnpm closure, production isolation and all adverse lifecycle cases remain NOT RUN. AC-M04 requires ordinary offline tests separate from live qualification. See [source map](SOURCE-MAP.md). Primary owner: [Agent Core technical contract](../../../../../../docs/technical/platform/agent-core.md#residual-e1-proof-not-yet-run-for-maintained-source); [package organization](../../../../../../packages/README.md). Product promises unchanged: E1 is internal provider-free foundation, no player/game/Storyteller behavior or production deployment change. No new architectural choices, no legacy domain refactor. Preserve spending/trust/SQL/publication and existing app ownership. No real provider, protected data, migration, external tools or production activation.

## Implementation first-screen brief

5 tasks; Upper-end integration Change: 10–15 min+ source harness; substantial owner-operated live and affected proof excluded. Five bounded tasks; no separate Change for no-diff live proof.. Prerequisites: **AC01, AC02, AC03, AC04, AC05, AC06, AC07**. Parent reads this front door and [TASKS](TASKS.md), then first eligible card and its named anchors only. The [group readiness disposition](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/agent-core-monorepo-map/implementation-record/README.md#readiness-disposition) records the full-batch commission; dispatch only after this Change’s prerequisites hold. No additional owner approval or review required for unchanged scope. Verify predecessor archive/join receipts and exact source postconditions on the recorded implementation branch. Source postcondition and assigned focused checks; AC08 owns full joint proof. [PROOF](PROOF.md) owns assigned checks. No auto-next; one coordinator and worktree per Change.

## Planned specification and implementation delta | planned-impact.v1

Write ownership is the named T-ID files; no sibling file writes except parent-owned packet closure and target-locked catalog/ledger reconciliation. Technical owner retains exact qualification matrix and evidence tier; reconcile AC-M01–04 and package/repo README status only with actual proof, preserve all future gates. Existing Worker Zod follow-up remains separate.

| Plane | Selected authority and exact change/no-op | Related documents/maps | Evidence/decision |
| --- | --- | --- | --- |
| Product | unchanged because no player-facing behavior or authority changes | Existing product and Storyteller owners remain | No production consumers or effects |
| Technical | unchanged selected contract; implement [technical owner](../../../../../../docs/technical/platform/agent-core.md#residual-e1-proof-not-yet-run-for-maintained-source) and reconcile only observed status/limitations | [Package map](../../../../../../packages/README.md); named durable owners in TASKS | AC08 source gate, AC08 joint proof |
| Code | changed: `packages/ai/agent-core/tsconfig.test.json`, `packages/ai/agent-core/test/mission.workflow.ts`, `packages/ai/agent-core/test/qualification.mjs`, `packages/ai/agent-core/test/qualification-scenarios.mjs`, `packages/ai/agent-core/test/qualification-recovery.mjs`, `packages/ai/agent-core/test/qualification.test.mjs`; exact postcondition above | [Source map](SOURCE-MAP.md) | [Assigned proof](PROOF.md) and diagnostic negatives |
| Related | changed: own package/tooling README or status where assigned, otherwise unchanged because no public consumer; reconcile temporary packet/catalog at closure | [Group](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/agent-core-monorepo-map/implementation-record/README.md), technical owner | actual source status and durable findings |

## Handoff and closure

Owner-commissioned: linked Change worktree from latest verified `implementation/agent-core-monorepo-map`; run `node scripts/repo-tools/change-branch-guard.mjs --change AC08 --target implementation/agent-core-monorepo-map --design agent-core-monorepo-map` before writes. Parent executes selected tasks, records source/assigned checks, exact SHA and outstanding proof. Stop on material contradiction or failed assigned gate; no unapproved live operations. When assigned Change gate passes, reconcile durable knowledge, complete P/T/C/Related ledger with observed evidence, archive this leaf in same commission, commit closure, integrate under target lock and verify archive present/open absent before reporting. AC08 owns joint acceptance; no constituent main merge. No false PASS; if assigned gate fails keep worktree. No new required review for Medium/Low findings. Follow current AGENTS and change lifecycle, not historical packet examples.

## Reconciliation ledger (complete before Done)

| Affected selected claim/heading | Authority | Target delta (changed/unchanged; reason) | Source delta & inspected SHA | Status/evidence tier | Negative proof | Map/link update or N/A |
| --- | --- | --- | --- | --- | --- | --- |
| docs/technical/platform/agent-core.md findings | technical | unchanged contract; status now records offline pass and live NOT RUN | AC08 worktree after source edits | offline PASS; live NOT RUN | no provider or cluster call | technical owner updated |
| Product / existing application authority | product | unchanged: provider-free internal foundation | no app or domain behavior edits | source-inspected | no production exposure | no product change |
| packages/README.md / package README / repo-tools README | related | status only: build and offline tests passed; joint proof open | same worktree | offline PASS; joint NOT RUN | module-graph still has the pre-existing story-engine writer import | READMEs updated |
