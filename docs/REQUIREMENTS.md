# docs requirements

- **ID prefix:** `DOC`
- **Kind:** document tree
- **Owns:** what every page under `docs/` must be: which areas and kinds of page exist, where each lives, how it opens, what it holds and must not hold, how a reader reaches it, and what keeps it current.
- **Does not own:** how to write each kind well ([documentation](../.agents/rules/documentation.md) and the rules for [product](../.agents/rules/product-documentation.md), [technical](../.agents/rules/technical-documentation.md), [architecture](../.agents/rules/architecture-documentation.md) and [operations](../.agents/rules/operations-documentation.md) pages and [decision records](../.agents/rules/decision-records.md)), the headings of a requirement page ([requirement sets](../.agents/rules/documentation.md#requirement-sets)), or anything outside `docs/` ([repository structure](../REPOSITORY-STRUCTURE.md)).

## Purpose

`docs/` holds what is lastingly true about Storyhand: what the product does, what the system guarantees, how it is built and why, and how to run it.
Consumers: the owner, who decides from it; coding agents and engineers, who build and review against it; operators and contributors, who follow its procedures; and anybody who looks at the repository for the first time.

## Promises

- **DOC-P1** **Everything can be found.** From one starting page, every page is at most two links away. No link leads nowhere, and each page says at its top what it is about. Pages of one kind look alike, so whoever knows one knows them all.
  For: [what to load for a task](../AGENTS.md#what-to-load-for-your-task), [where things live](../REPOSITORY-STRUCTURE.md#3-root-and-permanent-document-zones), [readable by an engineer new to the code](system/engineering-environment.md#purpose).
- **DOC-P2** **Each fact stands in one place.** Whoever changes it changes one page, and nobody finds two answers to one question.
  For: [one owner per fact](../WORKFLOW.md#principles), [documents describe the current state](../AGENTS.md#documents-describe-the-current-state).
- **DOC-P3** **What is written is how it is now.** No reader has to work through old versions, corrections or reports of past runs. What is decided and not there yet says so. That a page has fallen behind is noticed only by somebody who reads it.
  For: [documents describe the current state](../AGENTS.md#documents-describe-the-current-state), [maintained specifications](../WORKFLOW.md#artifacts).
- **DOC-P4** **The owner can judge the product by reading.** The product pages say, in terms of what a user sees, everything that the owner accepted, and nothing that they did not.
  For: [who decides](../AGENTS.md#who-decides), [requirements are the authority](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact).
- **DOC-P5** **An explanation never becomes a rule.** What must hold stands in the requirements alone. An example, a drawing or an old decision adds nothing to it, and changing a technology does not change what the system owes people.
  For: [requirements are the authority](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact), [three layers, one fact each](../.agents/rules/technical-documentation.md#three-layers-one-fact-each).
- **DOC-P6** **A newcomer can see how the system is built.** A few pages with drawings show its parts and what each is for, where data lives, what is protected, which guarantee each design keeps and what is known to be weak, always under the same names.
  For: [readable by an engineer new to the code](system/engineering-environment.md#purpose), [architecture description](../WORKFLOW.md#artifacts).
- **DOC-P7** **Why something was chosen can still be read years later.** Each choice with lasting consequences has a record of what was chosen and why; some older choices still lack one. Nobody rewrites a record, and it goes only when its subject is gone and the owner agrees.
  For: [decision records](../WORKFLOW.md#artifacts), [what a decision record is](../.agents/rules/decision-records.md#what-a-decision-record-is).
- **DOC-P8** **A procedure can be followed without guessing and without harm.** It says what it acts on, what to expect after each command, from where there is no way back and what to do then. It gives away no secret. One that acts on a running environment says when it was last carried out, or that it never was.
  For: [operators inspect before they change anything](product/policies/operator-authority.md#acting), [bound to an explicit target](system/observability-and-operability.md#infrastructure-lifecycle), [secrets and credentials](system/security-boundaries.md#secrets-and-credentials).

## Interface

### Offers

| Name                                                      | Kind   | Statements                                      |
| --------------------------------------------------------- | ------ | ----------------------------------------------- |
| [`README.md`](README.md), the starting page               | router | DOC-2, DOC-4 to DOC-6                           |
| [`product/`](product/README.md): what the product does    | area   | DOC-11, DOC-13 to DOC-16, DOC-19, DOC-68        |
| [`system/`](system/README.md): what the system guarantees | area   | DOC-13, DOC-21, DOC-23, DOC-24, DOC-68          |
| [`architecture/`](architecture/README.md): how it is built | area   | DOC-25 to DOC-27, DOC-29 to DOC-31, DOC-33 to DOC-35, DOC-69 |
| [`decisions/`](decisions/README.md): why it was chosen    | area   | DOC-36 to DOC-39, DOC-41, DOC-44 to DOC-46      |
| [`runbooks/`](runbooks/README.md): operating it           | area   | DOC-47 to DOC-55, DOC-60 to DOC-62              |
| [`guides/`](guides/README.md): working on it              | area   | DOC-56 to DOC-62                                |

### Errors

| Error                                                    | Means                                          | What changed | Statements                              |
| -------------------------------------------------------- | ---------------------------------------------- | ------------ | --------------------------------------- |
| A warning of `pnpm docs:links`                           | A link or its heading does not exist           | Nothing      | DOC-2                                   |
| A failed case of `pnpm docs:check`, with the pages named | The pages break the statement in the case's title | Nothing      | Every statement without `(inspection)` |

### Configuration

None: pages are plain files, and their checks read no setting.

## Required behavior

The reviewer of a pull request reads the pages it changes against the statements marked `(inspection)`, and each [maintenance round](../.agents/references/repository-maintenance.md) reads one area.

### Finding a page

- **DOC-4** `docs/` holds only `README.md`, this set, its `test/` folder and the six areas: `product/`, `system/`, `architecture/`, `decisions/`, `guides/` and `runbooks/`. (for DOC-P1)
- **DOC-5** Every router links every page it is responsible for: the [documentation router](README.md) the router of each area and this set, and the `README.md` of an area every other page of its area. (for DOC-P1)
- **DOC-2** Every relative link in a page resolves to an existing file, and every heading anchor in such a link to a heading of that file. (for DOC-P1)
- **DOC-9** A reference to another Markdown page is a link, never a path in code formatting.
  The names `README.md` and `REQUIREMENTS.md` in code formatting mean a kind of file, not a page.
  Without it, a path that has moved would be noticed by no check. (for DOC-P1)
- **DOC-6** Every router holds routing only: what its area is in one paragraph, the link to that area's writing rule, and its index with what each page is about. (inspection)
  The architecture router also holds what its row under DOC-25 names.
  Without it, a requirement or a warning would stand where nobody who builds looks for it. (for DOC-P1, DOC-P2)

### Every page

- **DOC-7** Every page opens, directly under its title, with the opening line of its kind; each field is a bold label followed by a colon. (for DOC-P1)

| Pages                    | Opening line                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Product and system pages | `**Type:** <type>. **Owns:** <what it owns>. **Does not own:** <the nearest things it leaves to other owners>.` |
| Architecture views       | `**Type:** <view> view. **Concern:** <the question the view answers>`                                          |
| Runbooks                 | `**Type:** runbook. **Environment:** <link to the deployment-view heading>. **Trigger:** <trigger>.`           |
| Guides                   | `**Type:** guide. **Task:** <task>. **Reader:** <reader>.`                                                     |
| Decision records         | The metadata lines of DOC-37                                                                                   |
| Routers (`README.md`)    | None: the file name states the type                                                                            |
| This set                 | The opening of every [requirement set](../.agents/rules/requirement-sets.md#one-file)                          |

- **DOC-8** What an opening line states is true: the page holds what its Owns, Concern or Task names, and the pages it names under Does not own hold those things. (inspection) (for DOC-P1)
- **DOC-13** Story, experience, Storyteller, policy and system pages use only the [requirement-set headings](../.agents/rules/documentation.md#requirement-sets), in their order. (for DOC-P1)
- **DOC-10** Only these link `work/`, `evidence/`, `research/` or a version pinned by its commit: the Context of a decision record, a risk, a target in a view (DOC-31), and the last line of a runbook (DOC-51).
  Without it, a reader would be sent to a record of the past to learn what holds today. (for DOC-P3)

### Product pages

`docs/product/` states what the product does for its users (stakeholder requirements, ISO/IEC/IEEE 29148).
Participants and operators are users of one product, and their pages share the types below.

- **DOC-11** Every product page other than the router is of one of these types, stands in that type's location and names the type in its opening line.
  The vision, the stakeholders and context of use, and the glossary each exist. (for DOC-P1)

| Type                            | Answers                                                                 | Contains                                                                                                                                                                                      | Must not contain                                            | Location                      |
| ------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------- |
| Vision                          | Why does the product exist, for whom, and what is it not?               | Problem and value, target users, design pillars, non-goals                                                                                                                                    | Features, mechanics, screens, increments, status            | `foundations/vision.md`       |
| Stakeholders and context of use | Who uses or is affected, with which goals, constraints and environment? | Every user class with its goals, constraints and jobs; the roles one person may hold; affected parties; context of use; summary journeys                                                      | Requirements, screens, staff permissions                    | `foundations/stakeholders.md` |
| Glossary                        | What does each product term mean?                                       | One definition for every product term with a meaning of its own, and the relations between terms                                                                                              | Rules, behavior, examples standing in for definitions       | `foundations/glossary.md`     |
| Story specification             | What holds in every story, whatever its surface?                        | One area of the story model: required behavior, invariants and bounds, independent of any screen                                                                                              | Presentation, layout, Storyteller prose quality, mechanisms | `story/<area>.md`             |
| Experience specification        | What does a user see and do on one surface or flow, in every state?     | One surface or flow of any user class: what is shown, available actions, states (empty, pending, failure, recovery), feedback, surface-specific accessibility                                 | What holds in every story, visual style, components         | `experience/<surface>.md`     |
| Storyteller specification       | What must the Storyteller do, refuse and achieve?                       | One behavior area: permitted and forbidden actions, quality criteria, memory behavior, creative controls offered to users                                                                     | Prompts, model routes, provider choices, tuning method      | `storyteller/<area>.md`       |
| Product policy                  | Which promises hold across the whole product?                           | Cross-cutting obligations in user terms: privacy, charges and fairness, content safety, accessibility conformance, perceived responsiveness, retention promised to users, operator authority | An obligation of a single system or surface                 | `policies/<topic>.md`         |
| Acceptance scenario             | Does the product, end to end, meet its requirements in a concrete case? | A named journey: its setup, steps and expected observable outcome                                                                                                                             | A rule that no requirement states, run results              | `scenarios/<name>.md`         |

- **DOC-15** A product page holds what its type contains and nothing else, and only statements whose violation a user could notice. (inspection)
  Without it, the owner would have to approve mechanisms in order to approve a behavior. (for DOC-P4)
- **DOC-16** The product pages hold every product requirement that the owner accepted, built or not, and none that they did not accept. (inspection) (for DOC-P4)
- **DOC-68** A product or system requirement that is accepted and not built carries the words `not built` in brackets. (inspection)
  Without it, the owner would take a wish for something people already have. (for DOC-P3, DOC-P4)
- **DOC-19** An example, a drawing or sample prose in a product page is labelled as an example and carries no rule that the requirement text lacks. (inspection) (for DOC-P5)
- **DOC-14** An acceptance scenario has the sections Setup, Steps and Expected outcome, in that order, and every item of its expected outcome links the product requirement it checks.
  Without the link, a scenario would demand something that nobody accepted. (for DOC-P4, DOC-P5)

### System pages

`docs/system/` states what the system as a whole guarantees (system requirements, ISO/IEC/IEEE 29148).

- **DOC-21** `docs/system/` holds the router and exactly one page for each of these concerns, and each names the type `system requirements` in its opening line. (for DOC-P1)

| Concern                            | Covers                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `identity-and-access.md`           | Authentication, authorization, sessions, tenant and user isolation, staff access             |
| `security-boundaries.md`           | Trust boundaries, untrusted input, secrets, dependency and supply-chain integrity            |
| `privacy-and-data-lifecycle.md`    | Personal data, retention, export, erasure, redaction in telemetry                            |
| `data-integrity.md`                | State authority, transactions, concurrency, idempotency, ordering, consistency across stores |
| `durability-and-recovery.md`       | Loss tolerance, retries, ambiguous outcomes, backup and restore, recovery objectives         |
| `financial-integrity.md`           | Provider spending, charges, entitlements, limits, accounting of uncertain costs              |
| `performance-and-capacity.md`      | Latency and throughput bounds, resource limits, workload assumptions                         |
| `observability-and-operability.md` | Correlation, health, diagnosability, operator control, alerting obligations                  |
| `compatibility-and-delivery.md`    | Contract versioning, migrations, rollout and rollback safety, environment parity             |
| `engineering-environment.md`       | Reproducible builds, local environments, verification and quality-gate obligations           |

- **DOC-23** No system requirement names a technology, product or configuration: when the technology is replaced and the guarantee stays, no sentence changes. (inspection) (for DOC-P5)
- **DOC-24** A system page states only guarantees that span more than one unit, each in exactly one concern. (inspection) (for DOC-P2)

### Architecture pages

`docs/architecture/` is the binding design for structure (ISO/IEC/IEEE 42010), outlined after arc42 with C4 diagrams.

- **DOC-25** `docs/architecture/` holds exactly these views: each named file, one `runtime/<flow>.md` for each consequential flow, and one `concepts/<concept>.md` for each mechanism that cuts across units. (for DOC-P1, DOC-P6)

| View                    | Reader and concern                                           | Contains                                                                                                                                                                                | Must not contain                                                |
| ----------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `README.md`             | Everyone: what is in scope, which view answers my question?  | Scope, stakeholders and their concerns mapped to views, the top three to five quality goals each linking its system requirement, the index                                              | Requirements, standing, history                                 |
| `context.md`            | What surrounds the system?                                   | The system, its users, external systems and providers, and what crosses each boundary (C4 level 1)                                                                                      | Internal structure                                              |
| `solution-strategy.md`  | What principles and fundamental choices shape everything?    | The architecture principles, each naming its automated check or "review only"; the fundamental technology and structure choices, each linking its decision record                      | Decision reasoning, coding conduct                              |
| `building-blocks.md`    | What are the parts and what does each own?                   | Apps, datastores and infrastructure services (C4 level 2); package families and consequential packages (C4 level 3); what each is responsible for                                      | Classes, files, functions                                       |
| `information.md`        | Where does each kind of data live, and who is its authority? | Each kind of data: authoritative unit (linked), store, lifecycle, derived copies and caches, who may read or change it                                                                           | Schemas and columns                                             |
| `runtime/<flow>.md`     | How does a consequential flow behave, and when it fails?     | Participants, the normal path and the failure paths as sequence diagrams                                                                       | Trivial request flows, configuration, the inside of a package   |
| `deployment.md`         | What runs where?                                             | Environments and the mapping of building blocks to infrastructure units, linking the infrastructure source                                                                              | Resource names, configuration values, commands                  |
| `concepts/<concept>.md` | How does a cross-cutting mechanism work everywhere?          | One mechanism: how it works across units                                                                                             | A mechanism used by one unit only, the inside of a package      |
| `threat-model.md`       | What is protected, from what, and how?                       | Assets, trust boundaries, threats, and the mitigation of each, linking the requirement it satisfies                                                                                     | Threats without a mitigation and an owner                       |
| `risks-and-debt.md`     | What is known to be weak?                                    | Each architectural limitation or risk: its consequence, its owner, and the work item or decision that addresses it                                                                      | Ordinary defects and gaps of one unit                           |

- **DOC-26** Every view holds what its row names, and nothing else. (inspection)
  Without it, a reader would take an incomplete page for the whole. (for DOC-P6)
- **DOC-27** Every building block states its type, its technology and its responsibility, and links the README of its unit. (inspection) (for DOC-P6)
- **DOC-69** An element has one name in every view. (inspection) (for DOC-P6)
- **DOC-29** Every diagram is a Mermaid code block.
  Without it, a drawing could only be corrected in another program, and would be left behind when the text changes. (for DOC-P3)
- **DOC-30** A diagram has a title, shows one level and one concern in about 20 elements at most, and agrees with the text beside it. (inspection) (for DOC-P6)
- **DOC-35** Every building block, data entry and deployment mapping names a unit, a dependency or a store that exists in the current source, or is labelled _Target_. (inspection) (for DOC-P3)
- **DOC-31** A view describes the system as it is on `main`, and nothing that is retired; what is not there yet is labelled _Target_. (inspection)
  A target links the accepted decision or design that selects it and the work item that brings it about.
  Without the links, nobody could tell a plan from a wish. (for DOC-P3)
- **DOC-33** Every concept and every runtime flow links the system pages whose guarantees it keeps, at least one.
  Without it, a newcomer would see how it works and not what it must keep. (for DOC-P6)
- **DOC-34** Every system page is linked from at least one view other than the README.
  Without it, a guarantee that no part of the design keeps would stay unnoticed. (for DOC-P6)

### Decision records

`docs/decisions/` keeps the consequential choices, one page each (architecture decision records in the MADR format).

- **DOC-39** Every choice has a record, and a record one choice, that selects a lasting technology, sets structure or the style of an external or stored contract, trades one quality for another, is costly to reverse, or is a lasting product trade-off of the owner. (inspection)
  What the requirements settle, a local reversible choice and a convention get none. (for DOC-P7)
- **DOC-36** Every page other than the router is named `NNNN-<slug>.md`, with a four-digit number that no other record uses. (for DOC-P1, DOC-P7)
- **DOC-37** Every record has, in this order and nothing else: the title `# NNNN | <decision>`; the metadata lines Status, Date, Scope and Decided by; and the headings Context, Decision drivers, Considered options, Decision, Consequences, Revisit when and Realized in. (for DOC-P1, DOC-P7)
- **DOC-38** The status of a record is exactly one of `Accepted`, `Superseded by [MMMM](<file>)` with a link to an existing record, or `Deprecated: <reason>`.
  Without it, a reader could follow a choice that was replaced. (for DOC-P3)
- **DOC-41** The Realized in section of a record that is not deprecated links at least one requirement or architecture page.
  Without it, a reader would take the record itself for what holds today. (for DOC-P5)
- **DOC-44** After acceptance, a record changes only in its status line, its typos and its links. (inspection)
  It is deleted only when it is deprecated and the owner agrees, and its number is not used again. (for DOC-P7)
- **DOC-45** Every accepted record with Architecture scope is linked from the solution strategy and reflected in at least one view. (inspection) (for DOC-P6)
- **DOC-46** The router lists every record with its number, title, status and scope, and each listed status equals the status line of the record. (for DOC-P1, DOC-P3)

### Runbooks

`docs/runbooks/` holds procedures for operating a named environment on one trigger.

- **DOC-47** Every runbook is `<environment>/<trigger>.md`, and its Environment links the deployment-view heading of that environment. (for DOC-P1, DOC-P8)
- **DOC-48** The environment of every runbook exists in the current `infra/` source, or is being brought up under a ROADMAP item or an epic plan with an owner. (inspection)
  No runbook exists for a retired environment, unit, fixture or command. (for DOC-P3)
- **DOC-49** A runbook answers exactly one trigger, and no two runbooks of an environment answer the same one. (inspection)
  Without it, an operator in a hurry would have to choose between two procedures. (for DOC-P2, DOC-P8)
- **DOC-50** A runbook has the sections Trigger, Authority, Impact, Preconditions, Steps, Verification, Back out and Escalation, in that order and no others. (for DOC-P1, DOC-P8)
- **DOC-52** Every step of a runbook says how to verify its result and what repeating it does, and the point of no return is marked. (inspection) (for DOC-P8)
- **DOC-53** A runbook calls the repository's entrypoint where one exists, and links the steps of a single infrastructure unit from that unit's README instead of repeating them. (inspection) (for DOC-P2)
- **DOC-51** The last line of a runbook is `**Exercised:** <link>` to the record of its most recent run, or `**Exercised:** Not exercised`. (for DOC-P8)
- **DOC-54** Every alert rule that notifies an operator links its alert-response runbook, and every alert-response runbook names an alert rule that exists. (inspection)
  Without it, an operator would be woken up and not know what to do. (for DOC-P1, DOC-P8)
- **DOC-55** The runbook router links, for each environment, its deployment-view heading and its `infra/` source. (inspection) (for DOC-P1)

### Guides

`docs/guides/` holds procedures that a contributor carries out in their own checkout or on their own workstation.

- **DOC-56** Every guide is `<task>.md` directly under `docs/guides/`. (for DOC-P1)
- **DOC-57** A guide has the sections Prerequisites, Steps and Result, optionally followed by Troubleshooting, in that order and no others. (for DOC-P1, DOC-P8)
- **DOC-58** No guide acts on a shared or non-disposable environment or needs authorization beyond working in one's own checkout. (inspection)
  Without it, a contributor could damage what others use, without the warnings of a runbook. (for DOC-P8)
- **DOC-59** The first guide that the guide router links takes a new contributor from a fresh clone to a running local system. (for DOC-P1)

### Commands in runbooks and guides

- **DOC-60** Every command can be run as written, names its target, defines each `<placeholder>` before its use and states its expected result. (inspection) (for DOC-P8)
- **DOC-61** Every `pnpm <script>` without `--filter` or `exec` names a script of the root `package.json`. (for DOC-P3, DOC-P8)
- **DOC-62** No runbook or guide shows the value of a secret or puts a secret in the arguments of a command; it names where the secret comes from. (inspection) (for DOC-P8)

## Services

None: the unit is text, and holds no server-side logic.

## Files

None: this section lists the source of packages and apps; the routers list the pages (DOC-5).

## Owned data

None: the pages are kept by Git and stored nowhere else.

## Invariants

- **DOC-63** Every fact has one owning page under `docs/`; another page that needs it links the owning heading instead of restating it. (inspection) (for DOC-P2)
- **DOC-64** Every page describes the current state.
  None holds an override appendix, a supersession banner, a chain of amendments, a correction section or an account of how things used to be; the status line and the Context of a decision record are none of these. (inspection) (for DOC-P3)
- **DOC-65** No page records standing or evidence, such as `selected`, `ratified`, `accepted`, `historical`, `superseded`, `PASS`, `NOT RUN`, a receipt or the number of a pass. (inspection)
  The exceptions are the status of a decision record, in the record and in its router, the Exercised line of a runbook and the mark of DOC-68. (for DOC-P3)
- **DOC-66** No product requirement leaves its meaning to a technical page; architecture pages and decision records cite requirements and add none. (inspection) (for DOC-P5)
- **DOC-67** No page restates by hand what the source holds or generates: configuration values, resource names, schemas, route lists, chart contents or command flags. (inspection) (for DOC-P2)

## Bounds

None: a page is as long as its subject needs, and nothing here runs.

## Best effort

None: every statement here holds for every page it names.

## Concerns

| Concern                   | Answer                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: who approves a change to a page is decided by [decision rights](../.agents/rules/decision-rights.md), not here.              |
| Untrusted input           | None: every page is written by a contributor and reaches `main` through a pull request that the owner merges.                      |
| Secrets and personal data | DOC-62                                                                                                                             |
| Concurrent calls          | None: two changes to one page meet in Git, which refuses to join them unseen.                                                      |
| Repetition and retry      | DOC-52: a step says what repeating it does.                                                                                        |
| A dependency fails        | None: reading a page needs nothing that runs.                                                                                      |
| Atomicity                 | None: a pull request changes all its pages at once or none.                                                                        |
| Retention and erasure     | DOC-44, DOC-48                                                                                                                     |
| Telemetry                 | None: nobody records who reads a page.                                                                                             |
| Paid or external calls    | None: a page calls nothing; what a procedure may spend or change needs its own [permission](../.agents/rules/decision-rights.md). |

## Not required

- **A rendered site.** The documentation is read as Markdown in Git; there is no site generator.
- **Prose style checks** such as spelling and tone. They belong to [editorial craft](../.agents/rules/documentation.md#editorial-craft) and review.
- **Semantic correctness from link checks.** DOC-2 and DOC-5 show that a way to a page exists, not that the page is right.
- **Documentation outside `docs/`.** Root pages and `work/` belong to [repository structure](../REPOSITORY-STRUCTURE.md) and the [process model](../WORKFLOW.md); requirement sets, interface specifications and READMEs of units to the [technical documentation rule](../.agents/rules/technical-documentation.md).

## Open questions

### Defects to fix

Each of these is a page that breaks a statement; the statement stands. Decides: whoever owns the page.

- **DOC-26:** the [building blocks](architecture/building-blocks.md) leave out five packages: `ai/images`, `ai/model-execution`, `commerce/billing`, `commerce/pricing` and `web/billing`. A newcomer does not learn from them where a payment or a model call is handled.
- **DOC-35:** the same page says that six web packages have no README yet and points to the risks. All of them have one, and the risks say nothing about it.
- **DOC-26:** three entries of [risks and debt](architecture/risks-and-debt.md) name no work item or decision that addresses them: erasure, the preview stream and how the performance bounds are met.
- **DOC-27:** the building blocks link no README for PostgreSQL, Temporal, object storage and Redis.
- **DOC-39:** seven older choices, listed in the same [risks and debt](architecture/risks-and-debt.md), have no record.
- **DOC-29:** the test looks at code blocks only, so a drawing that is put in as an image passes. No view holds one today.
- **DOC-6:** the [documentation router](README.md) states rules of its own: that code cannot override the specifications, and that decision records are immutable.
- **DOC-23:** the [engineering environment](system/engineering-environment.md) names tools and their commands in most of its requirements, such as GitHub, TanStack Query and `pnpm check:trace`. The [infrastructure lifecycle](system/observability-and-operability.md#infrastructure-lifecycle) names Helm and Docker Compose, [financial integrity](system/financial-integrity.md) Stripe, and [security boundaries](system/security-boundaries.md) Kind, Docker and Kubernetes. For the first page the way out is not obvious, because the tools are its subject. Decides: the tech lead, whether its details move to a set of the engineering tools.
- **DOC-64:** the guide to [observing the local system](guides/development-observability.md) tells what a checkout from before a certain date still contains.
- **DOC-6:** the [documentation router](README.md) sends readers for a unit's requirements also to a section of its README. Only [`tools/db-migrations`](../tools/db-migrations/README.md) still keeps them there; it has no requirement set yet, and a README [holds no requirement](../.agents/rules/requirement-sets.md#one-file).

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

Nothing is open.
