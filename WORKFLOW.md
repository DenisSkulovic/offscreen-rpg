# How we work | the engineering process

This page is the process model of the repository: the lifecycle we follow, the artifacts it produces, the work items that organize it, who decides what, and the terms we use. It is the single owner of those definitions. The files under [where the detail lives](#where-the-detail-lives) own the detailed practice; [AGENTS.md](AGENTS.md) is the binding entry for coding agents; the [software engineering manual](.agents/knowledge/software-engineering.md) explains the reasoning.

## Reference frame

We do not invent a methodology. We tailor established practice to a small team: one owner and many fast agents.

| Concern                                | Reference                                                             | What we take                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The discipline as a whole              | IEEE SWEBOK v4                                                        | The map of knowledge areas and their vocabulary                                                 |
| Lifecycle processes                    | ISO/IEC/IEEE 12207 (software life cycle processes)                    | The technical processes below, and **tailoring**: rigor in proportion to risk                   |
| Requirements                           | ISO/IEC/IEEE 29148 (requirements engineering)                         | Stakeholder, system and component requirements; quality criteria; baselines and change control  |
| Architecture                           | ISO/IEC/IEEE 42010 (architecture description)                         | The architecture description and recorded decisions (ADRs)                                      |
| Documentation                          | ISO/IEC/IEEE 15289 (life-cycle information items)                     | Which artifact is a maintained specification and which is a record                              |
| Maintenance                            | ISO/IEC 14764 (software maintenance)                                  | Corrective, adaptive, perfective and preventive change                                          |
| Reviews                                | IEEE 1028 (software reviews and audits)                               | Technical review, inspection, independence of the reviewer                                      |
| Verification and validation            | IEEE 1012; NASA Systems Engineering Handbook                          | Verification against the specification; validation against the need                             |
| Requirements and architecture together | B. Nuseibeh, "Weaving Together Requirements and Architectures" (2001) | The **Twin Peaks** model: requirements and design are explored together, then baselined         |
| Delivery and work management           | DORA research; Scrum and Kanban practice                              | Small batches, trunk-based integration, limited work in progress, Definitions of Ready and Done |

Tailoring is part of the standards, not an exception to them. A typo fix and a new financial boundary pass through the same model at very different rigor ([rigor levels](#rigor-levels)).

## The lifecycle

```mermaid
flowchart LR
  Need["1 Need"] --> Explore
  subgraph Explore["Exploration: requirements and design evolve together"]
    direction TB
    Req["2 Requirements"] <--> Des["3 Architecture and design"]
  end
  Explore --> Base{{"Baseline approved"}}
  Base --> Plan["4 Planning"]
  Plan --> Build["5 Implementation"]
  Build --> Ver["6 Verification and integration"]
  Ver --> Val["7 Validation"]
  Val --> Op["8 Release and operation"]
  Op -. "feedback, defects, new needs" .-> Need
  Ver -. "defect" .-> Build
  Ver -. "requirement gap" .-> Explore
```

| Stage                           | Question it answers                                                           | Output                                                                                                                            | Exit                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1. Need                         | What problem, for whom, and what outcome would show it is solved?             | A problem statement in the work item; an initiative brief for a large outcome                                                     | The owner agrees the problem is worth solving                                |
| 2. Requirements                 | What must the product do for its users, and what must the software guarantee? | Proposed changes to product, system and component requirements                                                                    | Requirements are necessary, unambiguous, consistent, feasible and verifiable |
| 3. Architecture and design      | How should the system meet them, and what is the simplest sufficient way?     | A design proposal for significant work; ADRs for lasting decisions                                                                | The design is reviewed at the rigor its risk needs                           |
| Baseline                        | Is this the target we build and accept against?                               | The approved design; then, as the first issues of its breakdown, its requirements in their maintained specifications and its ADRs | Owner approval where the owner decides ([roles](#roles-and-decision-rights)) |
| 4. Planning                     | How is the work divided, ordered and verified?                                | Issues, subtasks, dependencies, a verification plan                                                                               | Definition of Ready                                                          |
| 5. Implementation               | Specify it in tests, then build it.                                           | Specification tests first (failing), then source, schemas and configuration                                                       | The specification tests and the structure gate pass                          |
| 6. Verification and integration | Did we build it right, and does it work with the rest of the system?          | Code review, test results, verification records, the merge                                                                        | Definition of Done                                                           |
| 7. Validation                   | Did we build the right thing? Does the user journey work?                     | A demonstrated journey, or an explicit NOT RUN                                                                                    | Owner acceptance where required                                              |
| 8. Release and operation        | Does it work in its real environment, and what are we learning?               | Release, runbooks, telemetry, observations                                                                                        | Exposure decided by the owner                                                |

**Requirements and design evolve together until the baseline** (Twin Peaks). Exploring a design often reveals what is feasible to require, and a requirement often becomes precise only once a design is sketched. That iteration is legitimate. What is not legitimate is construction against a target that was never written down, or a design that silently redefines what the product must do. The baseline is the line between the two: before it, requirements and design may change freely; after it, a change of required behavior goes back through [requirements change control](#two-kinds-of-change).

**The lifecycle is iterative, not waterfall.** One pass delivers one increment: the smallest coherent outcome that is useful. Later increments raise capability. Each increment is complete and correct for what it supports, even if it supports little ([incremental delivery](.agents/rules/design.md#incremental-delivery)).

**Feedback enters at the right stage.** An implementation defect goes back to implementation. A gap or contradiction discovered in the requirements goes back to exploration and is resolved with its owner; developers never invent product behavior to fill it. Operational findings and new needs start a new pass.

## Principles

1. **Requirements are the authority for construction and acceptance.** Specification tests are their executable form and are written before the code; code is the artifact. Neither tests nor code establishes what the system must do ([the law](AGENTS.md#requirements-are-the-authority-code-is-an-artifact)).
2. **Build the simplest implementation that satisfies all the requirements.** Completeness is a constraint; simplicity is what we optimize ([the goal](AGENTS.md#the-goal)).
3. **One owner per fact.** Each requirement, decision and piece of state has one maintained home; everything else links to it.
4. **Evidence over assertion.** PASS, FAIL and NOT RUN are different claims. Verification and validation are different questions.
5. **Rigor follows risk.** Process is machinery too: each step must change a decision or catch a defect, or it goes.
6. **Small batches, integrated often.** Finished, integrated outcomes count; started work is inventory.

## Two kinds of change

Every change to the system is one of two kinds. There is no third kind in which behavior changes and the specification is forgotten.

| Kind                                 | What changes                                                    | Standard name                                                                                                                                                                    | Order                                                                                                                                                                                              |
| ------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Requirements change**              | Required behavior, a guarantee or a contract boundary           | Requirements change control (ISO/IEC/IEEE 29148)                                                                                                                                 | Explore, write and approve the new baseline in every affected specification; change its specification tests and see them fail; then build until they pass                                          |
| **Maintenance against the baseline** | Only the implementation; the behavioral requirements stay valid | ISO/IEC 14764: **corrective** (fix a defect), **adaptive** (keep working in a changed environment), **perfective** (improve or simplify), **preventive** (remove a latent fault) | Name the unchanged requirements the result is judged against; a fix first adds the failing specification test the defect escaped; then change the code. Existing specification tests do not change |

A change inside one file, such as a private rename, is perfective maintenance and needs no specification edit; reading the requirements is what establishes that. The same holds for a file inside its folder. Adding, removing, renaming or repurposing a folder changes the package's specified parts and starts in its [folder list](.agents/rules/service-structure.md#the-folder-list), even when no behavior changes. No change is too small or too urgent for this order. A stale normative requirement is a defect to repair, not documentation lag.

## Rigor levels

Tailoring chooses the rigor from risk, novelty, uncertainty, blast radius and cost of failure, not from file count or subsystem name. Correctness and safety are never tailored away: every level meets every requirement it touches.

| Level                              | When                                                                                                                                                                                                                                                                                                                                                                                                | Route                                                                                                                                                                                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Small**                       | Only these: wording or spacing; a correction in a document that changes nothing a statement requires; a rename inside one file; the repair of a test that keeps every case, assertion and limit. Product behavior does not change, no responsibility moves and no [sensitive area](.agents/rules/pull-requests.md#sensitive-areas) is touched. The repair of a defect in the product is never small | One pull request. The checks and CI pass, and the author reads the whole diff once more and says so in the description. No independent review. In doubt it is routine                                                                                                                                             |
| **1. Routine** (the default)       | Requirements and architecture are settled: fixes, small features on accepted interfaces, several recorded defects of one unit repaired together                                                                                                                                                                                                                                                     | One issue, one agent: read the requirements that own the behavior and decide the kind of change, write or change the specification tests and see them fail, build until they pass, one independent code review, its [corrections checked](.agents/rules/review-policy.md#review-types), merge. No design proposal |
| **2. Evolutionary**                | The work changes a subsystem within the accepted architecture: component requirements change, a package is reorganized, tooling or observability is extended                                                                                                                                                                                                                                        | Update the affected requirements first. A short design note only where it records a real decision; an epic only where several issues help. Proportionate review of the changed boundaries                                                                                                                         |
| **3. Architecturally significant** | New durable state authority, a new trust or external boundary, money or provider spend, distributed consistency, complex migration, a major redesign: work that touches **architecturally significant requirements**                                                                                                                                                                                | A design proposal with real alternatives, prototypes where behavior is uncertain, self-review, an **independent design review**, baseline approval by the owner. Then the breakdown into an epic, a plan review, the requirements and ADRs as its first part, and a review of the built result                    |

At every level, a change that adds or moves a responsibility gets its [allocation](.agents/rules/architecture-boundaries.md#responsibility-allocation--before-anything-is-specified) independently reviewed before its requirements are written. Small or routine work that uncovers a consequential product, authority, transaction, migration, security, financial or durability question stops and moves to the level that question needs.

## Artifacts

Artifacts fall into three classes with different lifetimes. Confusing them is the most common documentation failure: a proposal treated as a requirement, a requirement left only in a proposal, or a record edited to look current.

**Maintained specifications** stay current for the life of the product and are edited in place. Git is their history.

| Artifact                      | Standard name                                                | Holds                                                                                                                                                | Location                                                                                            |
| ----------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Product requirements          | Stakeholder / product requirements (29148 StRS)              | What the product does for its users, its rules and experience                                                                                        | `docs/product/`                                                                                     |
| System requirements           | System / software requirements (29148 SyRS, SRS)             | System-wide and cross-package guarantees: authority, identity, transactions, failure, security                                                       | `docs/system/`                                                                                      |
| Component requirements        | Component requirements and interface specification           | What one package, app or infrastructure unit must provide, including its public contracts and owned data, and the services and folders it is made of | Unit `REQUIREMENTS.md`                                                                              |
| Specification tests           | Executable specification (test cases traced to requirements) | Tests that prove named requirement statements through the unit's public contract                                                                     | The unit's tests, titled with the statement IDs they prove                                          |
| Architecture description      | Architecture description (42010)                             | Structure and views of the system, labelled current or target                                                                                        | `docs/architecture/`                                                                                |
| Architecture decision records | ADRs                                                         | One selected trade-off, its rationale, consequences and revisit trigger                                                                              | `docs/decisions/`                                                                                   |
| Operating procedures          | Runbooks                                                     | Operating one environment on one trigger: preconditions, steps, back-out, escalation                                                                 | `docs/runbooks/`                                                                                    |
| Contributor guides            | How-to guides                                                | Tasks in one's own checkout: workstation setup, local development and testing, authoring                                                             | `docs/guides/`                                                                                      |
| Engineering standards         | Process and coding standards                                 | This process and the rules for doing the work                                                                                                        | This page, [AGENTS.md](AGENTS.md), `.agents/rules/`, `.agents/references/`                          |
| Status and direction          | Status report, product roadmap                               | What is demonstrated today; strategic priority                                                                                                       | [README](README.md#status), [milestones](https://github.com/DenisSkulovic/offscreen-rpg/milestones) |

[Documentation](.agents/rules/documentation.md#requirement-sets) owns the requirement-set format and quality criteria; [product documentation](.agents/rules/product-documentation.md) owns the product document types and [technical documentation](.agents/rules/technical-documentation.md) the technical ones, and [operations documentation](.agents/rules/operations-documentation.md) runbooks and guides, each with its compliance audit; [repository structure](REPOSITORY-STRUCTURE.md#where-requirements-live) owns placement.

**Work artifacts** exist to get one piece of work done. They are [GitHub issues](https://github.com/DenisSkulovic/offscreen-rpg/issues), closed when the work is done; their lasting results move into maintained specifications and records. No file in the repository plans or tracks work.

| Artifact        | Where it is                                                                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item       | One issue, in the form of the [template](.github/ISSUE_TEMPLATE/work-item.md)                                                                                                                             |
| Epic plan       | The text of an issue with the label `epic`: its parts in order, each a sub-issue before it is built                                                                                                       |
| Design proposal | The text of an issue: problem, target requirements, alternatives, selected design. Rewritten in place. A prototype, or a design too long for an issue, stays on a branch `spike/<slug>`, linked by commit |
| Review record   | A review of the pull request, or for a design or plan a comment on its issue, bound to the revision reviewed                                                                                              |

**Records** say what happened. They are not edited to look current.

| Record               | Holds                                                     | Location                                          |
| -------------------- | --------------------------------------------------------- | ------------------------------------------------- |
| Verification records | What ran, at which revision, with which result and limits | The pull request, or the issue when there is none |
| Hand-off note        | What a fresh session needs to resume work                 | A comment on the issue                            |
| Source history       | Every version of every artifact                           | Git                                               |

## Work items

Work management organizes effort; it is not the engineering method. We use the ordinary agile hierarchy, and every level above the issue is optional.

| Item                | What it is                                                                                                                            | When to use it                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Initiative**      | A large outcome reached through several epics or design proposals                                                                     | Only when several of them must converge on one demonstrable result |
| **Design proposal** | The work of exploring requirements and design for significant work (an RFC). Its output is a baseline: approved requirements and ADRs | Level 3; level 2 when a decision needs a durable home              |
| **Epic**            | The issues that implement one approved design increment, landing on `main` one pull request at a time                                 | When an increment needs several issues                             |
| **Issue**           | One independently mergeable, verifiable outcome. **The basic unit of work**                                                           | Always                                                             |
| **Subtask**         | One bounded piece of an issue, assigned to one developer or agent (`T01`, `T02`…)                                                     | When an issue is split for parallel or delegated work              |

**Kinds of work** say what outcome is expected, not how it is done. On GitHub a feature has the [type](.agents/rules/github-issues.md#types-and-labels) `Feature`, a fix `Bug`, and an improvement, documentation or operation `Task`; a spike has the type of the work that it prepares.

| Kind          | Outcome                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature       | New or changed required behavior, built to an updated baseline                                                                               |
| Fix           | Corrective maintenance: restore conformance to an unchanged requirement                                                                      |
| Improvement   | Adaptive, perfective or preventive maintenance: simplification, refactoring, upgrades                                                        |
| Documentation | A change to a maintained specification or standard, with no executable edit                                                                  |
| Spike         | A time-boxed investigation that answers a question; the output is knowledge, not code                                                        |
| Operation     | A bounded action with no intended lasting diff: run a qualification test suite, apply a migration to a named database, execute an experiment |

Classify by outcome, not by verb. "Test the Storyteller" may be a feature (add a maintained test), an operation (run an existing suite as a tracked action) or a spike (find a cause). A repair that an operation shows to be needed is [a finding](.agents/rules/github-issues.md#what-gets-an-issue); the operation does not quietly become one.

**States**

| State           | Meaning                                                       |
| --------------- | ------------------------------------------------------------- |
| Proposed        | Exists, but scope, requirements or plan are not settled       |
| Ready           | Meets the Definition of Ready; may wait on named predecessors |
| Selected        | The owner has authorized it to start                          |
| In progress     | Being built                                                   |
| In verification | Built; required review or verification remains                |
| Done            | Meets the Definition of Done                                  |
| Cancelled       | Stopped with a recorded reason; unique findings preserved     |
| Superseded      | Replaced by other work, which it names                        |

A design proposal is Exploring while open, and Baselined once its baseline is approved and written into the specifications; then it closes. When the epic itself holds the design, it stays open until its own "Done when" is met. **Put off** and **Blocked** are flags on any state. How GitHub shows each of these is in the [GitHub issues rule](.agents/rules/github-issues.md#state).

A blocked item names the missing decision, prerequisite or permission and who owns it. One that is put off says why, and what would bring it back.

**Definition of Ready.** The outcome is stated and falsifiable. The requirements it builds to are baselined and linked; for maintenance, the unchanged requirements are named. The affected source has been investigated at the current revision. Consequential semantics are decided, not left to the developer. Predecessors and shared resources are named. The verification plan says what must be proved and where. Ready is not authorization to start.

**Definition of Done.** The outcome exists on its target branch, and on `main` the owner merged its pull request with green checks; a red CI run on `main` afterwards reopens the work that caused it. The structure gate passed. The assigned verification passed, and anything NOT RUN is named with an owner. The independent review, where the [rigor level](#rigor-levels) asks for one, left no open Critical or High finding. Affected specifications, status and links are current. The issue is closed, and its line in the epic is checked. A passing subtask, a green test run or a merged commit is not Done by itself. An epic is Done when its increment passes acceptance; an initiative when its outcome is validated.

**Selection.** Only the owner chooses work, with the column Next of the [board](.agents/rules/github-issues.md#the-board) or by naming an issue or a batch directly. An open issue, Ready status and roadmap position never select anything, and selection never grants a permission that needs separate authority: spending, live systems, destructive operations.

**Tracking.** The [GitHub issues rule](.agents/rules/github-issues.md) says how an issue is written, labelled, ordered, worked on, handed over and closed, and whose words in it count.

## Roles and decision rights

Roles are responsibilities, not people, clients or models. One agent may hold several; the owner holds several.

| Role            | Owns                                                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**       | Acts as the product manager. What the system must accomplish: product requirements and intended capabilities, material architecture, guarantees, external and persisted contracts, priorities, spending, permissions and these standards. Approves baselines, selects work, accepts results |
| **Designer**    | Exploring requirements and design for significant work; proposing the baseline                                                                                                                                                                                                              |
| **Tech lead**   | The simplest sufficient mechanism: source investigation, work breakdown, dependencies and the verification plan                                                                                                                                                                             |
| **Developer**   | The quality of the implementation: building it, simplifying inside the approved outcome, focused tests                                                                                                                                                                                      |
| **Coordinator** | Carrying a selected issue or epic through its subtasks, integration and closure                                                                                                                                                                                                             |
| **Reviewer**    | An independent verdict on a design, plan or built result they did not author                                                                                                                                                                                                                |
| **Test lead**   | Heavy verification and acceptance runs on an exact revision                                                                                                                                                                                                                                 |
| **Integrator**  | Serialized merges to shared branches and edits to shared records                                                                                                                                                                                                                            |

[Decision rights](.agents/rules/decision-rights.md) owns the detail: what may be simplified without approval, what needs the owner, and which operations need explicit permission.

**Approvals.** Each approval authorizes exactly one thing.

| Approval          | By                                      | Authorizes                                                                                | Does not authorize                                              |
| ----------------- | --------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Baseline approval | Owner                                   | The design and the requirement changes it names as the target to build and accept against | Starting construction                                           |
| Selection         | Owner                                   | Starting a named issue or batch and its routine lifecycle                                 | Successor work, unassigned heavy proof, live or paid operations |
| Review verdict    | Independent reviewer                    | Nothing by itself; it is an input to the next decision                                    | Anything                                                        |
| Merge             | Owner for `main`; integrator elsewhere  | Integrating verified source into its target                                               | Runtime certification or exposure                               |
| Acceptance        | Owner, or the test lead where delegated | The exact revision at the evidence level presented                                        | Later revisions; missing proof treated as PASS                  |
| Release           | Owner                                   | Making a capability available to users                                                    | Anything beyond that capability                                 |

## Branches and integration

`main` is the trunk. Each issue has its own short-lived branch and linked worktree. `main` changes only through a pull request that the owner merges by hand. Each issue is one pull request: one change of one kind, small enough to follow by scrolling. Larger work is an epic, planned as a sequence of them. Only an epic whose steps cannot each leave `main` working has an integration branch, which reaches `main` at coherent checkpoints; merges to it are serialized under a lock. Every merge passes the structure gate taken from the target's own copy. [Pull requests](.agents/rules/pull-requests.md) owns their kinds, size, splitting and description, and [Git lifecycle](.agents/rules/git-lifecycle.md) the procedure.

## Verification and validation

**Verification** asks whether the implementation satisfies its specification: review, static checks, unit, integration and system qualification tests. Specification tests are written from the requirements before the code they verify, and every one names the statements it proves. **Validation** asks whether the result serves its user: a demonstrated user journey. Work that serves a journey reports whether the journey was demonstrated and at which revision, or that it was NOT RUN. Verification is planned with the work, run where it is useful, and recorded truthfully. [Verification](.agents/rules/verification.md) owns test levels, scheduling, test retirement and verification records; [review policy](.agents/rules/review-policy.md) owns reviews and finding severity.

## Where the detail lives

| Topic                                                                    | Owner                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Binding law and agent entry                                              | [AGENTS.md](AGENTS.md)                                                   |
| Why: engineering reasoning                                               | [Software engineering manual](.agents/knowledge/software-engineering.md) |
| Requirements analysis, design, design review                             | [Design practice](.agents/rules/design.md)                               |
| Roles, approvals, simplification authority, permissions, stop conditions | [Decision rights](.agents/rules/decision-rights.md)                      |
| Review types, severity, what every review checks                         | [Review policy](.agents/rules/review-policy.md)                          |
| Test levels, verification planning, evidence                             | [Verification](.agents/rules/verification.md)                            |
| Branches, merges, the structure gate at merge                            | [Git lifecycle](.agents/rules/git-lifecycle.md)                          |
| Tracking work: issues, labels, hand-over, closing                        | [GitHub issues](.agents/rules/github-issues.md)                          |
| From a large product request to issues that are ready to build           | [Feature requests](.agents/references/feature-requests.md)               |
| Work breakdown, subtasks and their format                                | [Planning](.agents/references/planning.md)                               |
| Running a selected issue or epic with delegated subtasks                 | [Coordination](.agents/references/coordination.md)                       |
| Presenting a decision to the owner                                       | [Decision briefing](.agents/references/decision-briefing.md)             |
| Requirement-set format, documentation discipline                         | [Documentation](.agents/rules/documentation.md)                          |
| Where things live and for how long                                       | [Repository structure](REPOSITORY-STRUCTURE.md)                          |
| How the system itself is built                                           | [Engineering tour](ENGINEERING.md)                                       |

## Glossary

| Term                        | Meaning                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| ADR                         | Architecture decision record: one selected trade-off with rationale and consequences        |
| Architecturally significant | Work whose requirements shape the architecture; rigor level 3                               |
| Baseline                    | The approved requirements and decisions that construction and acceptance are judged against |
| Baseline approval           | The owner's acceptance of a baseline                                                        |
| Coordinator                 | The agent carrying a selected issue or epic through subtasks to merge                       |
| Definition of Ready / Done  | The entry and exit criteria of an issue                                                     |
| Design proposal             | The work item that explores and proposes a baseline for significant work (an RFC)           |
| Design review               | An independent technical review of a design proposal                                        |
| Developer                   | The role that builds and simplifies the implementation                                      |
| Epic                        | The issues implementing one approved design increment, landing one pull request at a time   |
| Epic branch                 | The integration branch of an epic whose steps cannot each leave `main` working              |
| Increment                   | The smallest coherent useful outcome delivered by one pass through the lifecycle            |
| Initiative                  | A large outcome reached through several epics or design proposals                           |
| Integrator                  | The role that serializes merges to shared branches and edits to shared records              |
| Issue                       | One independently mergeable, verifiable outcome; the basic unit of work                     |
| Issue branch                | The short-lived branch of one issue, named `change/<id>-<slug>`                             |
| Main checkpoint             | A coherent merge of an epic branch into `main` before the epic is Done                      |
| Merge                       | Integrating a branch into its target                                                        |
| Plan review                 | An independent check that a plan meets the Definition of Ready                              |
| Prototype                   | A small executable experiment that settles an uncertain design question                     |
| Pull request                | One issue's change to `main`, of one kind, read and merged by the owner                     |
| Qualification testing       | System-level verification of an integrated increment (12207)                                |
| Requirement ID              | The stable identifier of one component requirement statement (`TV-7`), named by its tests   |
| Rigor level                 | The tailored depth of process for a piece of work                                           |
| Selected                    | Authorized by the owner to start                                                            |
| Self-review                 | The designer's own adversarial examination of a design before independent review            |
| Specification test          | A test that proves named requirement statements through the unit's public contract          |
| Spike                       | A time-boxed investigation issue                                                            |
| Subtask                     | One bounded piece of an issue, assigned to one agent                                        |
| Tech lead                   | The role that plans the simplest sufficient mechanism and the work breakdown                |
| Test lead                   | The role that runs heavy verification and acceptance                                        |
| Verification point          | The stage at which a given piece of evidence must exist                                     |
| Verification record         | A factual account of what ran, where, with which result and limits                          |
