# Work

Work artifacts and records: the initiatives, design proposals, epics and issues being worked on, and the records of what happened. They are temporary. Their lasting results move into the maintained specifications under `docs/`, the package requirement sets and the code. [How we work](../WORKFLOW.md#work-items) defines the work items, their states and the Definitions of Ready and Done; this page says where they live.

## Layout

```text
work/
  QUEUE.md          the currently selected work
  open/             current work items, nested by parent
  backlog/          deferred work items, each with a reason and a trigger to revisit
  archive/          closed work items awaiting reconciliation and pruning
  ledger/           the closure ledger: one line per closed item and its Git locator
  sessions/         session logs for resuming work
```

**A work item lives inside its parent.** Only a top-level item, one with no parent, sits directly under `open/`, `backlog/` or `archive/`. Every level above the issue is optional, so a standalone issue or design proposal is a top-level item too.

```text
open/<initiative>/INITIATIVE.md
open/<initiative>/<design-proposal>/PROPOSAL.md
open/<initiative>/<design-proposal>/implementation/EPIC.md
open/<initiative>/<design-proposal>/implementation/<issue>/ISSUE.md
open/<issue>/ISSUE.md                        a standalone issue
```

**One record per item, named by its type.**

| Record          | Holds                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `INITIATIVE.md` | The outcome, constituent design proposals and epics, and progress                                                     |
| `PROPOSAL.md`   | The design proposal's entry page: problem, current candidate, standing and links to its revisions (`E1-DRAFT.md`, …) |
| `EPIC.md`       | The epic plan: its issues, their order and dependencies, and the increment's acceptance                               |
| `ISSUE.md`      | The [issue record](../.agents/skills/issue-workflow/assets/issue-record.md)                                           |
| `SUBTASKS.md`   | An issue's subtasks, when it is split ([format](../.agents/references/planning.md#subtasks))                          |
| `VERIFICATION.md` | A verification plan or record too large for the issue record                                                        |

Supporting folders inside an item: `reviews/` (design and plan reviews, each bound to the revision it reviewed), `prototypes/` (throwaway code that answers a design question; never imported by production code) and `evidence/`.

**State.** The folder (`open/`, `backlog/`, `archive/`) gives the state of the top-level item. A nested item records its own state in its record; a Done issue stays inside its open epic until the epic closes. When a top-level item closes, its whole folder moves to `archive/`. Two days after closing it is deleted with a [ledger](ledger/) entry; Git keeps every version. Move anything it still owns to a maintained home before it closes.

## Open

Standing is summarized here; each record owns the detail.

| Item | Standing |
| --- | --- |
| [SPG-D01 Story Play generation step](open/story-play-generation-step/PROPOSAL.md) | Baseline approved 2026-12-09; [epic](open/story-play-generation-step/implementation/EPIC.md): SPG-01 planned, not selected |
| [Agent observability](open/agent-observability/EPIC.md) (epic) | Boundary A approved ([design](open/agent-observability/WRITER-QUALITY-EVALUATION.md)); OBS-01 to OBS-03 merged; [OBS-06](open/agent-observability/obs-06-local-acceptance/ISSUE.md) open |
| [Component requirements](open/component-requirements/EPIC.md) (epic) | Skill, template, worked example and stubs in place; one issue per unit, not selected |
| [Strict enforcement](open/strict-enforcement/EPIC.md) (epic) | Baseline approved 2026-12-11 (MONO-REQ-02); MONO-05 Done; [MONO-04A](open/strict-enforcement/mono-04a-restricted-disables/ISSUE.md) Done; [fix inventory](open/strict-enforcement/mono-fix-inventory/ISSUE.md) recorded; MONO-06 next remaining tooling |
| [Repository health](open/repository-health/EPIC.md) (epic) | Proposed 2026-12-19 from the repository audit at `e6c836bb8`; HEALTH-01 to HEALTH-05 not selected; owner decisions D1–D5 open |
| [GRAF-D01 operational observability](open/grafana-observability/PROPOSAL.md) | D1 baseline approved; [epic](open/grafana-observability/implementation/EPIC.md): issue 04 open, joint G1–G4 not passed |

## Elsewhere

- [Selection](QUEUE.md) · [backlog](backlog/README.md) · [archive](archive/README.md) · [ledger](ledger/) · [sessions](sessions/README.md)
- What is demonstrated today: [STATUS](../STATUS.md). Strategy and priority: [ROADMAP](../ROADMAP.md).
