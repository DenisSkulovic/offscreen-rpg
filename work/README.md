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

**State.** The folder (`open/`, `backlog/`, `archive/`) gives the state of the top-level item. A nested item records its own state in its record; a Done issue stays inside its open epic until the epic closes. When a top-level item closes, its whole folder moves to `archive/`. After its results are reconciled into the maintained specifications it is deleted with a [ledger](ledger/) entry. Git keeps every version; age alone is never a reason to delete.

## Open

Standing is summarized here; each record owns the detail.

**[Agent foundation](open/agent-foundation/INITIATIVE.md)** (initiative). E1 baseline approved; E1-A and E1-B accepted at provider-free prototype scope.

- Design proposals: [AGT-D01 turn execution](open/agent-foundation/agent-execution/PROPOSAL.md), [TOOL-D01 tools](open/agent-foundation/agent-tools/PROPOSAL.md), [CTX-D01 context and memory](open/agent-foundation/agent-context/PROPOSAL.md), [SKL-D01 skills](open/agent-foundation/agent-skills/PROPOSAL.md), [CAP-D01 composition and discovery](open/agent-foundation/agent-capabilities/PROPOSAL.md).
- [E1 epic](open/agent-foundation/implementation/EPIC.md).

**[Domain capabilities](open/domain-capabilities/INITIATIVE.md)** (initiative). E2 architecture baseline approved at bounded scope.

- Design proposals: [DOM-D01 game domain decomposition](open/domain-capabilities/game-domain-decomposition/PROPOSAL.md) with its [E3 Story Play reconstruction epic](open/domain-capabilities/game-domain-decomposition/implementation/EPIC.md) (on `main`, acceptance pending); [CAM-D01 campaign](open/domain-capabilities/campaign/PROPOSAL.md); [STO-D01 storyteller](open/domain-capabilities/storyteller/PROPOSAL.md); [LIB-D01 document collections](open/domain-capabilities/document-collections/PROPOSAL.md); [WSP-D01 workspace](open/domain-capabilities/workspace/PROPOSAL.md); [document workbench](open/domain-capabilities/document-workbench/PROPOSAL.md); [RET-D01 retrieval](open/domain-capabilities/retrieval/PROPOSAL.md); [AUTHZ-D02 collaborative access](open/domain-capabilities/collaborative-access/PROPOSAL.md); [FND-D01 foundation integration](open/domain-capabilities/foundation-integration/PROPOSAL.md); [agent delegation](open/domain-capabilities/agent-delegation/PROPOSAL.md).
- [Writer epic](open/domain-capabilities/implementation/EPIC.md): built at source scope; issue [WVW-R02](open/domain-capabilities/implementation/wvw-r02-retrieval-correction/ISSUE.md) open.

**[First playable](open/first-playable/INITIATIVE.md)** (initiative). Six design proposals baseline-approved on 2026-12-06.

- Design proposals: [FSX-D01 first story experience](open/first-playable/first-story-experience/PROPOSAL.md), [SCP-D01 starter content](open/first-playable/starter-content/PROPOSAL.md), [DUR-D01 durable writer and funded execution](open/first-playable/durable-agent-execution/PROPOSAL.md) with its [epic](open/first-playable/durable-agent-execution/implementation/EPIC.md), [LWP-D01 live writer progress](open/first-playable/live-writer-progress/PROPOSAL.md), [DWB-D01 developer story workbench](open/first-playable/story-workbench/PROPOSAL.md), [PLIB-D01 product library](open/first-playable/product-library/PROPOSAL.md).
- [Epic](open/first-playable/implementation/EPIC.md): issues W6-07 to W6-11.

**Design proposals**

| Proposal | Standing |
| --- | --- |
| [ADM-D01 Offscreen Control](open/administration/PROPOSAL.md) | E1/A built and accepted for local development; B1 not selected |
| [DEV-D01 optional native platform services](open/development-platform-services/PROPOSAL.md) | E2 baseline approved; [epic](open/development-platform-services/implementation/EPIC.md) open |
| [ENT-D01 entitlements](open/entitlements/PROPOSAL.md) | E1 baseline approved; ENT-D01-01 Done at source scope |
| [GRAF-D01 operational observability](open/grafana-observability/PROPOSAL.md) | D1 baseline approved; [epic](open/grafana-observability/implementation/EPIC.md): issue 04 open, joint G1–G4 not passed |
| [INFRA-D01 operational ownership](open/operational-ownership/PROPOSAL.md) | E2 A/B1 baseline approved; [epic](open/operational-ownership/implementation/EPIC.md) Done at source scope, native checks NOT RUN |
| [LLM-D01 reliable LLM execution](open/llm-execution/PROPOSAL.md) | E1 defended; baseline approval pending; [epic](open/llm-execution/implementation/EPIC.md) drafted |
| [MONO-D01 monorepo engineering](open/monorepo-engineering/PROPOSAL.md) | A–D baseline approved; [epic](open/monorepo-engineering/implementation/EPIC.md): heavy verification open |
| [SPG-D01 Story Play generation step](open/story-play-generation-step/PROPOSAL.md) | Baseline approved 2026-12-09; [epic](open/story-play-generation-step/implementation/EPIC.md): SPG-01 planned, not selected |
| [UI-D01 frontend engineering foundation](open/ui-foundation/PROPOSAL.md) | E2 baseline approved; [epic](open/ui-foundation/implementation/EPIC.md): issues 02–06 open |
| [USG-D01 usage](open/usage/PROPOSAL.md) | E1 baseline approved; [epic](open/usage/implementation/EPIC.md); E2 deferred by the owner |
| [WRK-D01 native Worker transports](open/worker-native-transports/PROPOSAL.md) | Candidate open; not baseline-approved |

**Epics and issues without a parent**

| Item | Standing |
| --- | --- |
| [Agent observability](open/agent-observability/EPIC.md) (epic) | Boundary A approved; OBS-01 to OBS-03 merged; [OBS-06](open/agent-observability/obs-06-local-acceptance/ISSUE.md) open |
| [API-CRAFT-01](open/api-craft-01/ISSUE.md) | Nest provider naming and layout |
| [WEB-CRAFT-01](open/web-craft-01/ISSUE.md) | Merged to `main`; not reviewed or verified |
| [WEB-CRAFT-02](open/web-craft-02/ISSUE.md) | Launch selection, host imports and command networking |
| [WEB-HTTP-01](open/web-http-01/ISSUE.md) | Shared frontend HTTP transport |
| [WEB-SESSION-01](open/web-session-01/ISSUE.md) | Session fence, read ordering and bounded command recovery |
| [WORKER-CRAFT-01](open/worker-craft-01/ISSUE.md) | Temporal host transport extraction |

## Elsewhere

- [Selection](QUEUE.md) · [backlog](backlog/README.md) · [archive](archive/README.md) · [ledger](ledger/) · [sessions](sessions/README.md)
- What is demonstrated today: [STATUS](../STATUS.md). Strategy and priority: [ROADMAP](../ROADMAP.md).
