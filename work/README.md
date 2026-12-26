# Work

Work artifacts and records: the initiatives, design proposals, epics and issues being worked on, and the records of what happened. They are temporary. Their lasting results move into the maintained specifications under `docs/`, the package requirement sets and the code. [How we work](../WORKFLOW.md#work-items) defines the work items, their states and the Definitions of Ready and Done; this page says where they live. Requirements: [REQUIREMENTS.md](REQUIREMENTS.md) (filing, retention and the ledger).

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

**State.** The folder (`open/`, `backlog/`, `archive/`) gives the state of the top-level item. A nested item records its own state in its record ([enums](../WORKFLOW.md#work-items)); a Done issue stays inside its open epic until the epic closes. `pnpm check:work` ([requirements](REQUIREMENTS.md)) keeps the records, this table and `STATUS.md` consistent. When a top-level item closes, its whole folder moves to `archive/`; [retention](REQUIREMENTS.md) says when `pnpm work:prune` deletes it.

## Open

Standing is summarized here; each record owns the detail.

| Item | Standing |
| --- | --- |
| [Repository standard](open/repository-standard/EPIC.md) (epic) | Selected by the owner 2026-12-25; the studies run, the precision rule is written |
| [Frontend standard](open/frontend-standard/EPIC.md) (epic) | Selected by the owner 2026-12-24; FE-01 to FE-18 done |
| [Service structure](open/service-structure/EPIC.md) (epic) | Selected by the owner 2026-12-23; the rule is written; Story Play's two main operations are converted next, then read by the owner |
| [COST-01 cost recorded at once](open/late-charge/ISSUE.md) | All four steps are on `main`; one real estimated price corrected by the supplier's record is still to be seen |
| [FREEZE-01 admin freeze](open/admin-freeze/ISSUE.md) | Selected by the owner 2026-12-22; built on COST-01, awaiting review of the built result |
| [API-DOC-01 API description](open/api-description/ISSUE.md) | Selected by the owner 2026-12-23; in construction |
| [Story Play renewal](open/story-play-renewal/PROPOSAL.md) | Approved 2026-12-18; [SPR-E1](open/story-play-renewal/implementation/EPIC.md) plan reviewed; SPR-01 and SPR-02 built on the integration branch, not joined |
| [DC-CONF-01 Document Collections conformance](open/document-collections-conformance/PROPOSAL.md) | Decided 2026-12-10: retirement is built now; public reading, copy and fork wait for their product issue |
| [ENT-PRD-01 Entitlements](open/entitlements/PROPOSAL.md) | Decided 2026-12-10 and written into the requirement sets; next: Story Play and Admin consume it |
| [Agent observability](open/agent-observability/EPIC.md) (epic) | Boundary A approved ([design](open/agent-observability/WRITER-QUALITY-EVALUATION.md)); OBS-01 to OBS-03 merged; [OBS-06](open/agent-observability/obs-06-local-acceptance/ISSUE.md) open |
| [TURN-01 each call of a turn is its own step](open/turn-steps/PROPOSAL.md) | Design approved by the owner 2026-12-26; being built, step 8 of 9 |
| [Component requirements](open/component-requirements/EPIC.md) (epic) | Skill, template, worked example and stubs in place; one issue per unit, not selected |
| [Strict enforcement](open/strict-enforcement/EPIC.md) (epic) | Baseline approved 2026-12-11 (MONO-REQ-02); MONO-05 Done; [MONO-04A](open/strict-enforcement/mono-04a-restricted-disables/ISSUE.md) Done; [fix inventory](open/strict-enforcement/mono-fix-inventory/ISSUE.md) recorded; MONO-06 next remaining tooling |
| [Repository health](open/repository-health/EPIC.md) (epic) | In progress; selected 2026-12-19 with D1–D5 approved; HEALTH-01, 02, 06 and 07 done; 03 and 04 next |
| [TEL-01 telemetry import hook](open/telemetry-import-hook/ISSUE.md) | Proposed 2026-12-25; a started process wraps only the modules that telemetry instruments |
| [GEN-01 generic packages](open/generic-packages/ISSUE.md) | Proposed; the owner decides the stored names and where the migrations live |
| [GRAF-D01 operational observability](open/grafana-observability/PROPOSAL.md) | D1 baseline approved; [epic](open/grafana-observability/implementation/EPIC.md): issue 04 open, joint G1–G4 not passed |

## Elsewhere

- [Selection](QUEUE.md) · [backlog](backlog/README.md) · [archive](archive/README.md) · [ledger](ledger/) · [sessions](sessions/README.md)
- What is demonstrated today: [STATUS](../STATUS.md). Strategy and priority: [ROADMAP](../ROADMAP.md).
