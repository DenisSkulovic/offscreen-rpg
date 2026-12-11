# Documentation requirements

Component requirements of the documentation tree `docs/`, ID prefix `DOC`. **Owns:** what every page under `docs/` must be: which areas and document types exist, where each lives, how it opens, what it holds and must not hold, how a reader reaches it, and what keeps it current. **Does not own:** how to write each type well, which is the writing practice in the [documentation rule](../.agents/rules/documentation.md) and the type rules it links; the requirement-set shape and current-state editing of every maintained document ([documentation rule](../.agents/rules/documentation.md)); documentation outside `docs/`. The specification tests are in [test/](test/docs.test.mjs) and run with `pnpm docs:check`.

## Purpose

`docs/` is the maintained documentation of Storyhand: the product and system specifications that code and tests are judged against, the architecture description and decision records that explain the design, and the guides and runbooks for working on and operating the system. Its readers are the owner, engineers, coding agents and reviewers, each looking for the one current answer to a question. Every page of one type has the same shape, so a reader who knows one knows them all. Constrained by the [artifacts of the process model](../WORKFLOW.md#artifacts) and the [requirements law](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact).

## Required behavior

**Navigation.**

- **DOC-1** Every Markdown page under `docs/` can be reached by following relative links from the [documentation router](README.md).
- **DOC-2** Every relative link in a page under `docs/` resolves to an existing file, and every heading anchor in such a link resolves to a heading of that file.
- **DOC-3** The [documentation router](README.md) links the router of each area and this set.
- **DOC-4** `docs/` holds only `README.md`, this set, its `test/` folder and the six areas: `product/`, `system/`, `architecture/`, `decisions/`, `guides/` and `runbooks/`.
- **DOC-5** Each area has a `README.md` router that links every other page of its area.
- **DOC-6** Every router, the [documentation router](README.md) included, holds routing only: what its area is in one paragraph, the link to that area's writing rule, and its index. It states no requirement, standing, warning, history or procedure. (inspection)

**Every page.**

- **DOC-7** Every page opens, directly under its title, with the opening line of its kind. Each field is a bold label followed by a colon:

  | Pages                                     | Opening line                                                                                                   |
  | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
  | Product and system pages                  | `**Type:** <type>. **Owns:** <what it owns>. **Does not own:** <the nearest things it leaves to other owners>.` |
  | Architecture views                        | `**Type:** <view> view. **Concern:** <the question the view answers>`                                          |
  | Runbooks                                  | `**Type:** runbook. **Environment:** <link to the deployment-view heading>. **Trigger:** <trigger>.`           |
  | Guides                                    | `**Type:** guide. **Task:** <task>. **Reader:** <reader>.`                                                     |
  | Decision records                          | The metadata lines of DOC-37, the MADR form                                                                    |
  | Routers (`README.md`)                     | None: the file name states the type                                                                            |
  | This set                                  | The opening of every component requirement set                                                                 |

- **DOC-8** What an opening line states is true of the page: it holds what its Owns, Concern or Task names, and the pages it names under Does not own hold those things. (inspection)
- **DOC-9** A reference to another Markdown page is a link, never a path in code formatting. The file names `README.md`, `REQUIREMENTS.md` and `CONTRACT.md` in code formatting name a kind of file, not a page.
- **DOC-10** No page links `work/`, `evidence/`, `research/` or a revision pinned by commit SHA, except where its type requires it: a decision record's Context links the design proposal at its full revision; an architecture view links the accepted design and work item of a labelled _Target_, and a risk links the work item that addresses it; a runbook's Exercised line links the record of its last run. `(not built)`: decision records 0001 and 0002.

**Product specification.** `docs/product/` is the owner-accepted target behavior of the product as its users experience it (ISO/IEC/IEEE 29148 stakeholder requirements). Participants and operators are user classes of one product: their pages share the types and folders below.

- **DOC-11** Every product page other than the router is one of the types below, in that type's location, and its opening line names that type.

  | Type                            | Answers                                                                 | Contains                                                                                                                                                                                      | Must not contain                                                    | Location                      |
  | ------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------- |
  | Vision                          | Why does the product exist, for whom, and what is it not?               | Problem and value, target users, design pillars, non-goals                                                                                                                                    | Features, mechanics, screens, increments, status                    | `foundations/vision.md`       |
  | Stakeholders and context of use | Who uses or is affected, with which goals, constraints and environment? | Every user class with its goals, constraints and jobs; the roles one person may hold; affected parties; context of use; summary journeys                                                     | Requirements, screens, staff permissions                            | `foundations/stakeholders.md` |
  | Glossary                        | What does each product term mean?                                       | One definition per term and the relations between terms                                                                                                                                       | Rules, behavior, examples standing in for definitions               | `foundations/glossary.md`     |
  | Story specification             | What holds in every story, whatever its surface?                        | One area of the story model: required behavior, invariants and bounds, independent of any screen                                                                                              | Presentation, layout, Storyteller prose quality, mechanisms         | `story/<area>.md`             |
  | Experience specification        | What does a user see and do on one surface or flow, in every state?     | One surface or flow of any user class: what is shown, available actions, states (empty, pending, failure, recovery), feedback, surface-specific accessibility                                  | What holds in every story, visual style, components                 | `experience/<surface>.md`     |
  | Storyteller specification       | What must the Storyteller do, refuse and achieve?                       | One behavior area: permitted and forbidden actions, quality criteria, memory behavior, creative controls offered to users                                                                     | Prompts, model routes, provider choices, tuning method              | `storyteller/<area>.md`       |
  | Product policy                  | Which promises hold across the whole product?                           | Cross-cutting obligations in user terms: privacy, charges and fairness, content safety, accessibility conformance, perceived responsiveness, retention promised to users, operator authority | An obligation of a single system or surface                         | `policies/<topic>.md`         |
  | Acceptance scenario             | Does the product, end to end, meet its requirements in a concrete case? | A named journey: its setup, steps and expected observable outcome                                                                                                                             | A rule that no requirement states, run results                      | `scenarios/<name>.md`         |

- **DOC-12** The vision, the stakeholders and context of use, and the glossary each exist exactly once.
- **DOC-13** Story, experience, Storyteller and policy pages use only the [requirement-set headings](../.agents/rules/documentation.md#requirement-sets), in their order.
- **DOC-14** An acceptance scenario has the sections Setup, Steps and Expected outcome, in that order, and every item of its expected outcome links the product requirement heading it checks.
- **DOC-15** Every paragraph, table row and list item of a product page is content its type contains, and none its type excludes. A statement belongs in the product specification only when a user could notice its violation. (inspection)
- **DOC-16** The product specification holds every owner-accepted product requirement, built or not, and nothing that is not accepted. The only standing it records is `(not built)` on an accepted statement that is not built. (inspection)
- **DOC-17** Within a type, each page covers one stable capability area, surface, flow, policy or scenario; no page or heading is organized by epic, increment, release, proof of concept, team or package. (inspection)
- **DOC-18** Every product term used with a specific meaning is defined once, in the glossary, and no other page gives it a conflicting definition. (inspection)
- **DOC-19** An example, diagram or sample prose in a product page is labelled as an example in its text and carries no rule that the requirement text lacks. (inspection)
- **DOC-20** The product router has one row per page, naming its type and the question it answers. (inspection)

**System requirements.** `docs/system/` states what the system as a whole must guarantee, one page per guarantee concern (ISO/IEC/IEEE 29148 system requirements).

- **DOC-21** `docs/system/` holds the router and exactly these concern pages, and each opens naming the type `system requirements`:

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

- **DOC-22** Every concern page uses only the requirement-set headings, in their order.
- **DOC-23** No system requirement names a technology, product or configuration: replacing the technology while keeping the guarantee changes no sentence. (inspection)
- **DOC-24** A system page states only guarantees that span more than one unit, each in exactly one concern; another concern that relies on it links it. (inspection)

**Architecture description.** `docs/architecture/` is the binding design for structure (ISO/IEC/IEEE 42010), outlined after arc42 with C4 diagrams.

- **DOC-25** `docs/architecture/` holds exactly these views: `README.md`, `context.md`, `solution-strategy.md`, `building-blocks.md`, `information.md`, `deployment.md`, `threat-model.md`, `risks-and-debt.md`, one `runtime/<flow>.md` per consequential flow and one `concepts/<concept>.md` per cross-cutting mechanism.

  | View                    | Reader and concern                                             | Contains                                                                                                                                                                     | Must not contain                                  |
  | ----------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
  | `README.md`             | Everyone: what is in scope, which view answers my question?    | Scope, stakeholders and their concerns mapped to views, the top three to five quality goals each linking its system requirement, the index                                   | Requirements, standing, history                   |
  | `context.md`            | What surrounds the system?                                     | The system, its users, external systems and providers, and what crosses each boundary (C4 level 1)                                                                           | Internal structure                                |
  | `solution-strategy.md`  | What principles and fundamental choices shape everything?      | The architecture principles, each naming its automated check or "review only"; the fundamental technology and structure choices, each linking its decision record           | Decision reasoning, coding conduct                |
  | `building-blocks.md`    | What are the parts and what does each own?                     | Apps, datastores and infrastructure services (C4 level 2); package families and consequential packages (C4 level 3); each element's responsibility, linking its unit README   | Classes, files, functions                         |
  | `information.md`        | Where does each kind of data live, and who is its authority?   | Each kind of data: authoritative unit, store, lifecycle, derived copies and caches, who may read or change it                                                                | Schemas and columns                               |
  | `runtime/<flow>.md`     | How does a consequential flow behave, including when it fails? | Participants, the normal path and the failure paths as sequence diagrams, linking the requirements the flow keeps                                                            | Trivial request and response flows, configuration |
  | `deployment.md`         | What runs where?                                               | Environments and the mapping of building blocks to infrastructure units, linking the infrastructure source                                                                   | Resource names, configuration values, commands    |
  | `concepts/<concept>.md` | How does a cross-cutting mechanism work everywhere?            | One mechanism: how it works across units and which system requirement headings it satisfies                                                                                  | A mechanism used by one unit only                 |
  | `threat-model.md`       | What is protected, from what, and how?                         | Assets, trust boundaries, threats, and the mitigation of each, linking the requirement it satisfies                                                                          | Threats without a mitigation and an owner         |
  | `risks-and-debt.md`     | What is known to be weak?                                      | Each architectural limitation or risk: its consequence, its owner, and the work item or decision that addresses it                                                           | Ordinary defects and per-unit gaps                |

- **DOC-26** Every view holds only the content of its row, and no view states required behavior. (inspection)
- **DOC-27** Every element maps to a current unit or a labelled target, has one name in every view, states its type, technology and responsibility, and links its unit README. (inspection)
- **DOC-28** No view describes structure below C4 level 3. (inspection)
- **DOC-29** Every diagram is a Mermaid code block.
- **DOC-30** Every diagram has a title, shows one level and one concern, has at most about twenty elements, and agrees with the text beside it. (inspection)
- **DOC-31** A view or element describes the current source on `main` unless it is labelled _Target_. A target links the accepted decision or design that selects it and the work item that carries the transition. Retired architecture is not described. (inspection)
- **DOC-32** Every architecture principle is stated once, in the solution strategy, naming its automated check or "review only"; other pages link it. (inspection)
- **DOC-33** Every concept and runtime flow links at least one system requirement page.
- **DOC-34** Every system concern is linked from at least one view other than the README, or listed in risks and debt with its owner.
- **DOC-35** Every building block, information entry and deployment mapping names a unit, dependency or store that exists in the current source, or is labelled _Target_. (inspection)

**Decision records.** `docs/decisions/` is the append-only log of consequential choices (Nygard's architecture decision records, MADR format).

- **DOC-36** Every page other than the router is named `NNNN-<slug>.md`, with a four-digit number no other record uses.
- **DOC-37** Every record has, in this order and nothing else: the title `# NNNN | <decision>`; the metadata lines Status, Date, Scope and Decided by; and the headings Context, Decision drivers, Considered options, Decision, Consequences, Revisit when and Realized in. `(not built)`: 0001 and 0002.
- **DOC-38** A record's status is exactly one of `Accepted`, `Superseded by [MMMM](<file>)` linking an existing record, or `Deprecated: <reason>`. There are no proposed, draft or rejected records. `(not built)`: 0001 and 0002 have no status line.
- **DOC-39** A record decides one choice that selects a lasting technology, sets structure, sets a contract style for an external or persisted interface, trades quality attributes, is costly to reverse, or is a lasting product trade-off the owner selected. Choices the requirements fully determine, local reversible choices, conventions and requirements themselves get no record. (inspection)
- **DOC-40** A record compares at least two real options against its decision drivers, and each driver links a requirement heading or names a quality attribute. (inspection)
- **DOC-41** The Realized in section of a record that is not deprecated links at least one requirement or architecture page. `(not built)`: 0001 and 0002.
- **DOC-42** No requirement, guarantee, configuration value, command or construction standing appears in a record. (inspection)
- **DOC-43** Revisit when names an observable condition. (inspection)
- **DOC-44** After acceptance, a record changes only in its status line, typos and links. Numbers are never reused, and a deprecated record is deleted only with the owner's approval. (inspection: `git log -p` of the record)
- **DOC-45** Every accepted record with Architecture scope is linked from the solution strategy and reflected in at least one view. (inspection)
- **DOC-46** The router lists every record with its number, title, status and scope, and each listed status equals the record's status line. `(not built)`: 0001 and 0002.

**Runbooks.** `docs/runbooks/` holds procedures for operating a named environment on one trigger (SRE practice).

- **DOC-47** Every runbook is `<environment>/<trigger>.md`, and its Environment links the deployment-view heading of that environment.
- **DOC-48** Every runbook's environment exists in the current `infra/` source, or is being brought up under a ROADMAP item or epic plan with an owner. No runbook exists for a retired environment, unit, fixture or command. (inspection)
- **DOC-49** A runbook answers exactly one trigger of one class: routine, alert response, recovery or incident. No two runbooks answer the same trigger in the same environment. (inspection)
- **DOC-50** A runbook has the sections Trigger, Authority, Impact, Preconditions, Steps, Verification, Back out and Escalation, in that order and no others.
- **DOC-51** The last line of a runbook is `**Exercised:** <link>` to the record of its most recent run, or `**Exercised:** Not exercised`.
- **DOC-52** Every runbook step gives an exact command with an explicit target, its expected result and how to verify it; placeholders use `<name>` and are defined before use; the point of no return is marked; each step is safe to rerun or says what a rerun does. (inspection)
- **DOC-53** A runbook calls the repository's entrypoint where one exists, links the steps of a single infrastructure unit from that unit's README instead of repeating them, and copies no configuration value or flag reference. (inspection)
- **DOC-54** Every alert rule that notifies an operator links its alert-response runbook, and every alert-response runbook names an alert rule that exists. (inspection)
- **DOC-55** The runbook router lists each environment, linked to its deployment-view heading and its `infra/` source, and under it the runbooks by trigger. (inspection)

**Guides.** `docs/guides/` holds procedures a contributor carries out in their own checkout or workstation (the how-to quadrant of Diátaxis).

- **DOC-56** Every guide is `<task>.md` directly under `docs/guides/`.
- **DOC-57** A guide has the sections Prerequisites, Steps and Result, optionally followed by Troubleshooting, in that order and no others.
- **DOC-58** No guide acts on a shared or non-disposable environment or needs authorization beyond working in one's own checkout. (inspection)
- **DOC-59** The first guide the guide router links takes a new contributor from a fresh clone to a running local system.
- **DOC-60** Every guide command can be run as written, names its target, defines its placeholders and states its expected result. (inspection)

**Procedures, both types.**

- **DOC-61** Every `pnpm <script>` a runbook or guide runs, without `--filter` or `exec`, names a script of the root `package.json`.
- **DOC-62** No runbook or guide shows a secret's value or puts a secret in a command's arguments; it names where the secret comes from. (inspection)

## Invariants

- **DOC-63** Every fact has one owning page under `docs/`; another page that needs it links that page's heading instead of restating it. (inspection)
- **DOC-64** Every page describes the current state. No page holds an override appendix, supersession banner, amendment chain or correction section ([current state, not an edit log](../.agents/rules/documentation.md#current-state-not-an-edit-log)); a decision record's status line is not one. (inspection)
- **DOC-65** No page records standing or evidence (selected, ratified, accepted, PASS, NOT RUN, receipts, pass numbers, historical, superseded) except a decision record's status line, a runbook's Exercised line and `(not built)` on an accepted statement. (inspection)
- **DOC-66** Product requirements constrain system requirements, and system requirements constrain component requirements. No product requirement defers its meaning to a technical page; architecture pages and decision records cite requirements and add none. (inspection)
- **DOC-67** No page restates by hand what the source holds or generates: configuration values, resource names, schemas, route lists, chart contents or command flags. (inspection)

## Not required

- **A rendered site.** The documentation is read as Markdown in Git; there is no site generator.
- **Prose style checks** such as spelling and tone. They belong to [editorial craft](../.agents/rules/documentation.md#editorial-craft) and review.
- **Semantic correctness from link checks.** DOC-1 and DOC-2 show that a route exists, not that the page it reaches is right.
- **Documentation outside `docs/`.** Root pages and `work/` belong to [repository structure](../REPOSITORY-STRUCTURE.md) and the [process model](../WORKFLOW.md); component requirement sets, interface specifications and unit READMEs to the [technical documentation rule](../.agents/rules/technical-documentation.md).
