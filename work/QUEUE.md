# Work selection | single current-work authority

**Direction:** [implementation roadmap](IMPLEMENTATION-ROADMAP.md) owns priorities; the single `Current work:` line below owns default selection. Historical Change statuses belong in the catalogs/ledgers. Explicit owner-commissioned Change chats may run independently of this selector, but must preserve resource and integration ownership. No implicit paid model spend or unsafe cluster authorization.

Current work: none

**DEVELOPMENT FREEZE (owner direction 2026-12-02):** normal dispatch, correction, review and qualification cycles are suspended. No Design, Change, Task or batch may be started, resumed, released or commissioned from this queue until the owner lifts the freeze in this file. Unfinished packets, obligations, receipts, recovery refs and worktrees are preserved unchanged; the freeze does not mark anything Done, accepted or qualified. Safety gates (security, data integrity, financial, migration, activation) are not waived; no deployment, migration application, feature activation, provider call or protected-data operation is authorized. Frozen-source consolidation record: [session entry](sessions/entries/2026-12-02/repo--frozen-source-consolidation--7c1e5a90b2d44f6e8a3b19d0c4e57f21.md). Next stage: owner-led legacy inventory ([HOR-D02](designs/open/legacy-source-retirement/README.md)), one application or package at a time.

**Reconciliation 2026-11-25:** INF49 composition source Done/archived (live install NOT-RUN); INF50 residual regression source Done/archived; INF47 historical CLI source Done/archived (live query NOT-RUN); INF52 lifecycle programmes source Done/archived (live NOT-RUN; capability catalog); INF38 deferred; no current commission. INF51 archived, INF29 superseded. [Consolidation](undertakings/archive/storyteller-workshop/CONSOLIDATION.md). No change to selection pointer or live permission.

The [open Changes](changes/open/README.md) are the current sprint, including all current proposed, blocked and dependency-gated packets, not just the next dispatch. The [domain backlog](changes/backlog/README.md) holds genuinely deferred work outside that sprint (potentially weeks or months later). Neither location selects work or confers commission, spend or deploy permission. `Current work:` remains the one default selector.

This is the **one active selection pointer** for independently tracked work. The current themed integration envelope, when one exists, is recorded separately under [Undertakings](undertakings/README.md) and never selects execution by itself. [Vocabulary and routing](WORK-TAXONOMY.md) · [Change catalog](changes/README.md) · [Standalone Task catalog](tasks/README.md) · [Open designs](designs/README.md).

Use exactly one `Current work:` line near the top. Valid values are `none`, a Markdown link to `changes/open/<leaf>/CHANGE.md`, or a Markdown link to `tasks/open/<leaf>/TASK.md`. Examples (illustrative, **not selected**): a Markdown link to an existing open `changes/open/<leaf>/CHANGE.md` or `tasks/open/<leaf>/TASK.md`. Do not copy placeholder paths into the selector. No `TASKS.md#Txx` or open design is a top-level selection.

**Selection is not execution permission.** The selected item must still be Ready for its particular authorized scope and meet environment, cost, destructive-op, data privacy, actor and dependency constraints. One selected Change may have a bounded implementation T-ID, but that T-ID remains inside the Change. One selected standalone Task has one exact operator action/receipt. Explicit approved batch handoffs may coordinate disjoint work without introducing another global selector. `none` is valid, including during planning-only audits.

## Where to look

| Intention | Index | Authority |
| --- | --- | --- |
| Modify implementation or ratified documents | [Changes](changes/README.md) | Each `CHANGE.md`, with optional subordinate `TASKS.md` |
| Execute independently tracked verification, migration or maintenance | [Tasks](tasks/README.md) | Each `TASK.md` with prerequisites, scope, stops and evidence |
| Resolve an unknown or design choice | [Designs](designs/README.md) | Open study; not automatically executable |
| Understand the current themed integration push | [Undertakings](undertakings/README.md) | Coordination envelope only; never a work selector |
| Read concluded investigations | [Research](../research/README.md) | Non-normative findings |
| Assess actual successful/failed runs | [Evidence](../evidence/README.md) | Dated reproducible observations |
| Know shipped/observed capability | [STATUS](../STATUS.md) | Demonstrated implementation only |

## Dispatch

**Finite parent control:** a named user-authorized batch is a temporary schedule, not another selector or permission to drain every Ready Change. Checkpoint after 2–5 T-IDs, then continue. A full dedicated Change commission continues within the same Change. A batch commission stops at its agreed boundary. A routine checkpoint does not require another owner confirmation of an already commissioned task. Follow [parent policy](../.agents/references/bounded-parent-orchestration.md). A Done T-ID leaves its parent Change open until the Change's actual acceptance is proved; completed Changes should be archived in the same batch window, not forgotten.

Start with this pointer, then the selected packet, then **one** T-ID when the selection is a Change. The owner selects the execution client per commission; the queue selects work, not a client or model. Model choice belongs to the selected client's execution policy. An unresolved technical decision goes back to the planner for source-backed investigation. Do not turn it into a paid investigation by default. [Task execution standard](../.agents/references/task-execution-standard.md).

## Transition

The previous `Current change:` line in the Change catalog is retired as an independent selector. The maintenance scanner and repository brief must read **this file**, not infer selection from a Change-only index. Open Change packets remain in `work/changes/open/` until each packet's independently verifiable Goal is proved. WORK01 is Done and archived. WR02 and WR03 are Done and archived. No successor Change is selected. No standalone Task is selected.
