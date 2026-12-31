# .agents requirements

- **ID prefix:** `AH`
- **Kind:** document tree
- **Owns:** the coding-agent harness: what root `AGENTS.md`, `.agents/` and the client adapters (`CLAUDE.md`, `CHATGPT.md`, `.claude/`, `.cursor/`, `.github/copilot-instructions.md`) must be: one entry, where each kind of instruction lives, how an agent reaches it, what an adapter may add, and what keeps it all current and small.
- **Does not own:** what a rule says (each rule owns that), the process ([process model](../WORKFLOW.md)), the documentation tree ([documentation requirements](../docs/REQUIREMENTS.md)), the quality gates, the Git hooks and the protection of `main` ([system requirements](project/PROJECT.md#places)), or an AI that is part of the product, and its prompts.

## Purpose

The harness gives every coding agent the binding rules of this repository at its start, and the procedure, standard or knowledge that its task needs when it needs it.
How each client loads it, and what a session costs, is explained in [HARNESS.md](HARNESS.md).
Consumers: the coding agents of Claude Code, Cursor, Codex, GitHub Copilot and ChatGPT, the owner, who sets the rules and pays for the agents' time, and the engineers who read them.

## Promises

- **AH-P1** **The same law for every agent.** Whichever program the owner opens, its agent is led to the same page first: requirements come before code, tests come before code, and the owner decides what the product does. Claude Code, Cursor and Codex load that page by themselves, Copilot gets a link to it, and a ChatGPT chat sees it only when it is told to fetch it. An agent can still read it and not follow it.
  For: [one process for every agent](../WORKFLOW.md#principles), [who decides](../WORKFLOW.md#roles-and-decision-rights), [the AGENTS.md format](https://agents.md/).
- **AH-P2** **An agent finds the rule for its task.** It need not read everything: the first page says which files a kind of task needs, every rule and procedure is in a list, and links lead somewhere. That a named command exists is checked for the common kind only.
  For: [commands can be discovered, and an engineer needs no private knowledge](project/PROJECT.md#places), [the Agent Skills specification](https://agentskills.io/specification).
- **AH-P3** **A rule stands in one place.** When the owner changes a rule, it is changed once, and no program keeps an older or a private version of it. Where a page lies tells an agent whether it binds.
  For: [one owner for each fact](project/PROJECT.md#places), [where requirements live](project/PROJECT.md#places).
- **AH-P4** **The first page tells every agent what needs the owner's leave.** It may not by itself spend money on model calls, use secrets, deploy, destroy, overwrite published history, throw away the work of others, or bring a change into `main`. This is a request and not a lock: a page cannot stop an agent that ignores it.
  For: [only the owner lands on `main`](project/PROJECT.md#places), [what each approval allows](../WORKFLOW.md#roles-and-decision-rights), [secrets and credentials](project/PROJECT.md#places).
- **AH-P5** **What every session reads stays short.** The owner pays for it each time, and an agent overlooks more in a long text. The first page, together with the short start files of the clients, has a limit, and so has each skill, a procedure for one kind of task. Both limits count lines and not their length. Everything but these start pages and the descriptions of the skills is read only when a task needs it.
  For: [Claude Code memory](https://code.claude.com/docs/en/memory), [the Agent Skills specification](https://agentskills.io/specification).
- **AH-P6** **Helpers run on the models that the owner chose.** The file of each helper that an agent can start by name names a model from the owner's list. Cursor is set up to refuse any other. In Claude Code nothing refuses it, and in both the model of the main session is chosen by hand.
  For: [the owner decides about spending](../WORKFLOW.md#roles-and-decision-rights).
- **AH-P7** **What an agent reads holds today.** A page says how things are now. It is not a diary, and it does not copy what the code can change behind its back.
  For: [current state, not an edit log](rules/documentation.md#current-state-not-an-edit-log), [the owners of facts](../WORKFLOW.md#artifacts).
- **AH-P8** **Work looks the same, whoever did it.** For everything that agents make there is one form, the usual one of the trade unless a reason for another is given, and the page that defines it can be found. Checks refuse some departures; review judges the rest. What reaches the owner is a change that a person can follow.
  For: [one way to do each recurring thing, and a person can follow what lands](project/PROJECT.md#places).
- **AH-P9** **The way we work can be taken along.** The general part of the harness can be copied into an empty repository of any product and any technology, and an agent there works by it on the same day. One page is filled in by hand. A new technology is added beside the general part and not inside it.
  For: [one process for every agent](../WORKFLOW.md#principles), [the AGENTS.md format](https://agents.md/), [presets that adapt a shared core without editing it](https://github.github.com/spec-kit/presets/api.html).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `AGENTS.md` | the entry | AH-1, AH-2, AH-21, AH-36 to AH-39, AH-42, AH-43 |
| `CLAUDE.md`, `CHATGPT.md`, `.github/copilot-instructions.md` | the start of one client | AH-2, AH-19, AH-33 |
| `.agents/README.md`, `.agents/knowledge/README.md` | indexes | AH-3 |
| `rules/`, `references/`, `skills/`, `knowledge/` under `.agents` | the four layers: folders | AH-7 to AH-10, AH-14 to AH-18 |
| `.agents/tools/copy-core.ts`, with the [empty project page](tools/project-page.md) | command | AH-55, AH-60 |
| `project/PROJECT.md` under `.agents` | the project page | AH-50, AH-52 to AH-54, AH-57, AH-59 |
| `stacks/<name>/` under `.agents` | the rules of one technology | AH-49, AH-52 |
| `.claude/skills/<name>/SKILL.md` | adapter of a skill | AH-20 |
| `.claude/agents/<name>.md`, `.cursor/agents/<name>.md` | native agent | AH-22, AH-23, AH-40 |
| `.cursor/rules/<name>.mdc` | rule that a task calls in | AH-19, AH-21 |
| `.claude/MODEL-POLICY.md`, `.cursor/MODEL-POLICY.md` | the models that are allowed | AH-23, AH-41 |
| The [document check](project/PROJECT.md#commands), with the lint of the agent setup | commands | AH-14, AH-35, and every tested one |

### Errors

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| A failed case of the [document check](project/PROJECT.md#commands), which names an ID | The harness departs from that statement | Nothing | The one it names |
| An error of the lint of the agent setup | A skill or the setup of a client is malformed | Nothing | AH-14, AH-35 |
| `Subagent blocked by the model policy: …` in Cursor | The model of a subagent is not permitted, or not recognized | Nothing; none was started | AH-41 |

### Configuration

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| `AGENTS_CURSOR_ALLOW_GROK`, in the environment of the hook | No | The model guard | AH-41 |
| `disabled_rules` in `.agnix.toml` | No | Review | AH-35 |

## Required behavior

### The entry

Constrained by the [AGENTS.md open format](https://agents.md/).

- **AH-1** Under headings of their own, `AGENTS.md` states test-driven development as the only way to build, reliance on runtime evidence when behavior is explained or claimed, the one structure of server-side logic with the services and folders that each requirement set lists, and the construction rules, each linking its rule. (for AH-P1)
- **AH-38** `AGENTS.md` states that the rules stand above patterns in existing code, and that a divergence is raised, never copied.
  Without it, an agent would take the nearest file as its model and spread an old fault. (for AH-P8)
- **AH-42** `AGENTS.md` states the requirements law, the goal and who decides what. (inspection) (for AH-P1)
- **AH-43** `AGENTS.md` holds a table that names the files to read for each kind of task. (inspection) (for AH-P2)
- **AH-39** `AGENTS.md` names what needs explicit authorization: paid provider calls, secrets, deployment, protected and destructive operations.
  It also says that an agent never force-pushes, never discards work that it did not create, and never pushes to `main`, merges a pull request, enables auto-merge or changes the protection of `main`. (inspection) (for AH-P4)
- **AH-2** Every supported client except ChatGPT is led to `AGENTS.md` at the start of a session: `CLAUDE.md` imports it with `@AGENTS.md`, `.github/copilot-instructions.md` links it, and Cursor and Codex read it natively.
  A ChatGPT chat sees it only when it fetches it, as `CHATGPT.md` instructs. (for AH-P1)
- **AH-21** `AGENTS.md` is the only instruction file meant for every client; beside it, a client loads at most its own start file, and no Cursor rule has `alwaysApply: true`.
  Without it, one client would follow a rule that the others never see, and every session would pay for it. (for AH-P1, AH-P5)

### Finding what a task needs

- **AH-3** Every Markdown file under `.agents/` can be reached by following relative links from `AGENTS.md`.
  `.agents/README.md` lists every rule, reference and skill of [core](#core-stacks-and-project) with one row each, and the knowledge router lists every knowledge guide. (for AH-P2)
- **AH-4** What a harness file names exists: the file and the heading of each relative link, each `.agents/`, `.claude/` or `.cursor/` path in code, and each `pnpm <script>` without `--filter` or `exec`, as a script of the root `package.json`. (for AH-P2)

### The layers

| Folder | Holds | Must not hold |
| --- | --- | --- |
| `rules/` | One binding engineering standard per file, triggered by a kind of task | Step-by-step procedures, background knowledge, product requirements |
| `references/` | The procedure of one process role | New binding standards; a rule restated |
| `skills/` | One repeatable task procedure per skill: trigger, inputs, steps, stop conditions and output | Binding standards a rule owns; background knowledge beyond the task |
| `knowledge/` | Product-agnostic professional engineering knowledge, one domain per guide | Binding rules, product requirements, project state |

- **AH-7** Every instruction under `.agents/` lies in one of the four folders `rules/`, `references/`, `skills/` and `knowledge/`, or in `stacks/` or `project/`; beside them are only `README.md`, `HARNESS.md`, this set, its `test/` folder and a folder for the command that copies core.
  Without it, an agent could not tell from its place whether a page binds. (for AH-P3)
- **AH-8** A file in one of these four folders holds what the table under [The layers](#the-layers) says of its folder, and nothing that the table keeps out; a file of a stack or of the project follows the row of its kind. (inspection)
  Without it, a binding rule could hide in a guide that nobody has to read. (for AH-P2, AH-P3)
- **AH-9** Every rule and reference, those of a stack or of the project included, opens directly under its title with `**Owns:**`, naming what it owns, followed by `**Does not own:**`.
  Without it, two files could claim one rule unnoticed. (for AH-P3)
- **AH-10** Every knowledge guide except the router opens directly under its title with `**For:**`, naming the roles and decisions it serves.
  Without it, an agent has to read a guide to learn whether it is meant for its task. (for AH-P2)
- **AH-13** The roles, work items, states, verdicts and severities that the harness names, native agents included, are those that the [process model](../WORKFLOW.md), [roles](references/roles.md) and the [review policy](rules/review-policy.md) define, under the same names; each vocabulary has one owner. (inspection)
  Without it, "Ready" from one agent would mean something else to the next. (for AH-P1, AH-P3)

### Core, stacks and project

Each harness file belongs to one of three parts. The folders above sort by kind, these parts by how far a file can travel.

| Part | Files | May link to, inside the repository |
| --- | --- | --- |
| **Core** | `AGENTS.md`, `WORKFLOW.md`, `.agnix.toml`, `docs/REQUIREMENTS.md`, `docs/test/`, the client files, the templates under `.github`, and all of `.agents/` that the next rows do not name | Core and the project page |
| **Stack** | `stacks/<name>/` under `.agents`, the skills that name it, and Cursor rules called `stack-<name>` | Core, the project page, and stacks |
| **Project** | `project/` under `.agents`, with the project page `PROJECT.md`, the skills that name it, and Cursor rules called `project-<name>` | Everything |

The adapter of a skill belongs to the part of its skill.

- **AH-48** Every link of a core file into the repository leads to a core file, to the project page, or to a heading of that page that AH-50 names.
  Without it, a copy of core would point to pages that the other repository does not have. (for AH-P9)
- **AH-49** Every link of a stack file into the repository leads to core, to a stack, to the project page, or to a heading of that page that AH-50 names.
  Without it, a technology could not be taken along without the product it was first used for. (for AH-P9)
- **AH-58** No core page names in code a command of the package manager, or a path into the folders of packages, applications, infrastructure, tools or scripts; it says what is meant and links Commands or Places on the project page.
  Without it, a new technology would need a change of core. (for AH-P9)
- **AH-50** The project page has these headings in this order: Name and purpose, Places, Commands, Tracker, Sensitive areas, Stacks, What to load, Optional parts, Replaced rules, Product words, Core version.
  Without it, a core file could rely on an answer that a project never gave. (for AH-P9)
- **AH-51** No core or stack file, code included, contains a name or word that the project page lists under Product words; the address of the repository is one of them.
  Without it, the first product would stay in the examples and names of every later one. (for AH-P9)
- **AH-52** The project page lists every folder of `stacks/` and every file of `project/`, and each file in these folders can be reached from it. (for AH-P2, AH-P9)
- **AH-53** Under Replaced rules, the project page says `None.` or has a table that names for each replaced core or stack rule the project's own rule and the reason. The project's rule then holds instead, and the first step under Start in `AGENTS.md` says so. (for AH-P9)
- **AH-59** Replaced rules names neither the requirements law, test-driven development, review nor what needs explicit authorization.
  Without it, a project could drop what makes the work trustworthy. (for AH-P1, AH-P4)
- **AH-54** Under Optional parts, the project page says for the board, goals and values, milestones, work sessions and epics whether each is used.
  Without it, a task of two days would carry the planning of a whole product. (for AH-P9)
- **AH-55** When the core files are copied into an empty Git repository, with or without the stacks, and the project page is filled in, the tests of this set pass there. They fail there on a link that leads nowhere, on a link in a direction that AH-48 or AH-49 forbids, and on a product word of that project.
  Without it, the first day in a new project would go into repairing its rules. (for AH-P9)
- **AH-60** One command copies every core file into another Git repository and, on request, every stack file. Where no project page exists it adds an empty one that names the commit the copy was made from; where one exists it leaves the whole project folder alone and prints that commit. It writes nothing when the target is no Git repository, is the source itself, or has uncommitted changes; when a file would land behind a symbolic link, in the place of a folder, or over a file that Git does not track there; or when a file to copy is not committed here as it stands.
  Without it, a copy would miss files, or overwrite work that nobody can bring back. (for AH-P9)
- **AH-56** A skill that is not core names its part in the field `part` of its `metadata`: `project`, or the name of its stack.
  Skills share one folder, because clients look for them there, so their place cannot tell. (for AH-P9)
- **AH-57** `CLAUDE.md` imports the project page beside `AGENTS.md`, and the first step under Start in `AGENTS.md` links it for every other client.
  Without it, an agent would know the rules and not the commands that they need. (for AH-P1, AH-P2)

### Skills

Constrained by the [Agent Skills specification](https://agentskills.io/specification).

- **AH-14** Every skill is a folder `skills/<name>/` holding `SKILL.md`, with YAML frontmatter whose `name` equals the folder name, uses only lowercase letters, digits and single hyphens, and has at most 64 characters. (analysis)
  The specification requires it, and a client that follows it strictly may not offer the skill. (for AH-P2)
- **AH-15** Every skill's frontmatter has a non-empty `description` of at most 1024 characters and no fields other than those the specification defines (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`). (for AH-P2)
- **AH-16** A skill's description says what the skill does, when to use it and, where an adjacent skill could match the same request, what it is not for; no two skills have the same trigger. (inspection)
  Without it, an agent would pick the wrong procedure: the description is all that it sees beforehand. (for AH-P2)
- **AH-18** A skill's supporting files sit in its own folder and are linked from its `SKILL.md`. (for AH-P2)

### Client adapters

- **AH-19** A client adapter holds only what its client needs to reach the canonical harness, and the client's own mechanics: loading syntax, model routing, tool permissions and transport.
  It states no engineering policy that the canonical harness lacks, and contradicts none. (inspection) (for AH-P1, AH-P3)
- **AH-20** Every skill has a Claude Code adapter `.claude/skills/<name>/SKILL.md` with the same `name` and `description` as the canonical skill and a body that only points to it; there is no adapter without a canonical skill. (for AH-P1, AH-P3)
- **AH-22** Every native agent has a unique `name`, equal to its file name, under which its client's model policy lists it. (inspection)
  Without it, a client could load only one of two agents with the same name, and the name in the policy would not lead to the agent's file. (for AH-P6)
- **AH-40** A role that is defined natively in more than one client has the same responsibility, write permission and procedure in each; only its model may differ. (inspection) (for AH-P1, AH-P3)
- **AH-23** Every native agent's model setting is one its client's model policy permits. (for AH-P6)
- **AH-41** Before Cursor starts a subagent, it runs the model guard: a model that the policy does not permit, a request that the guard cannot read, or a guard that fails starts none.
  A model that needs the owner's approval is refused as long as the setting `AGENTS_CURSOR_ALLOW_GROK` does not say that it was given. (for AH-P6)

### One form for each thing that agents make

- **AH-36** `AGENTS.md` states that units of one kind are built from one strict format, and links the [engineering precision rule](rules/engineering-precision.md).
  For each kind of artifact, that rule names the file that owns its format and the check that refuses a departure, or says that review judges it. (for AH-P8)
- **AH-37** The [pull request rule](rules/pull-requests.md) owns what one pull request to `main` holds: its one kind, its size limits, how larger work is split, and its description.
  `AGENTS.md` links it, and `.github/pull_request_template.md` has the headings the rule names, in the rule's order. (for AH-P8)
- **AH-44** The [GitHub issues rule](rules/github-issues.md) owns how work is tracked: what gets an issue, how one is written, labelled, ordered, valued, chosen, handed over and closed, and whose words in it count.
  `AGENTS.md` links it, and `.github/ISSUE_TEMPLATE/work-item.md` has the headings the rule names, in the rule's order. (for AH-P8)
- **AH-45** Where an issue stands, put off or chosen or in progress, is kept only in the columns of the board, whose names and meanings are in the GitHub issues rule.
  No page names a label for it.
  Without it, a label and a column contradict each other. (for AH-P8)
- **AH-46** The [delivery reference](references/delivery.md) owns how a work session of several issues is run and reviewed, and by which measures delivery is judged.
  `AGENTS.md` links it, and the [delivery report](project/PROJECT.md#commands) prints every measure it names. (inspection) (for AH-P8)
- **AH-47** The [feature request reference](references/feature-requests.md) owns how a large product request becomes issues that are ready to build: its steps in order, who does each, and what the owner decides.
  `AGENTS.md` links it.
  Without it, an agent goes from an approved design straight to the code, and the owner never sees the plan. (for AH-P8)

### Changing the harness

- **AH-24** A change to the harness is made in the file that owns the fact, and every adapter, index and router it affects changes in the same commit.
  The row of a file in an index agrees with the opening line of that file. (inspection) (for AH-P3, AH-P7)
- **AH-25** After a change to `AGENTS.md`, an adapter or a skill description, a fresh session in each client that can be run, and one delegated Claude subagent, state the requirements law, the file to load for a sample task and the [structure gate](project/PROJECT.md#commands) as the check before handoff; the issue holds the result. (demonstration) (for AH-P1)

## Services

None: the harness is text that agents read, with one hook, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of the harness are in its [index](README.md).

## Owned data

None: the harness stores nothing; its files are kept by Git.

## Invariants

- **AH-26** Every binding statement has one owning file; another harness file that needs it links that file's heading instead of restating it.
  `AGENTS.md` states the always-on rules in summary and links their owners. (inspection) (for AH-P3)
- **AH-27** Where a recognized industry convention covers a practice (for example Conventional Commits, Agent Skills, Nygard and MADR decision records, Diátaxis, RFC 2119 words), the harness adopts it in its conventional form and names it; a local departure states its reason beside it. (inspection) (for AH-P8)
- **AH-28** The harness holds no product requirement, product invariant or behavior of an AI that is part of the product.
  A product obligation that binds an agent lives in the requirements that own it, and the project page or `AGENTS.md` leads to it. (inspection)
  Without it, an agent could build to an outdated copy. (for AH-P3)
- **AH-32** Every harness file describes the current state.
  It records no standing or evidence: no commit SHA but the one under Core version, no ISO date, run result, pass number or issue ID used as history.
  It has no override appendix, supersession banner or correction section. (inspection) (for AH-P7)
- **AH-30** No harness file restates what the source owns and can change without it: dependency versions, package lists, configuration values or file inventories. (inspection) (for AH-P7)
- **AH-31** Where the harness names the product, it uses the current name and no earlier one that the [project page](project/PROJECT.md#name-and-purpose) lists; the repository and package scope names stay as they are.
  Without it, agents would write the old name into texts that people read. (for AH-P7)

## Bounds

- **AH-33** **Limit:** `AGENTS.md`, together with every other file a client loads at session start (`CLAUDE.md`, the project page, `.github/copilot-instructions.md`), has at most 200 lines. (for AH-P5)
- **AH-34** **Limit:** a skill's frontmatter and body have at most 500 lines together; more detail moves to its supporting files. (for AH-P5)

agnix warns at these values (AH-35), which never block:

| Policy value | Value | Serves |
| --- | --- | --- |
| `AS-021`, the body of a skill | About 5000 tokens | AH-35 |
| `CC-MEM-014`, one instruction file | 200 lines | AH-35 |
| `CC-MEM-015`, everything loaded at a start | agnix's combined budget | AH-35 |

## Best effort

- **AH-35** When a skill or the setup of Claude Code, Cursor, Codex or Copilot is malformed, the document check fails; when an instruction is too long or ambiguous, it warns, and its warnings never block.
  The linter [agnix](https://github.com/agent-sh/agnix) judges both; a rule of it is off only with its reason beside it in `.agnix.toml`. (inspection) (for AH-P2, AH-P5)

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | AH-39, which asks and does not refuse; what refuses is under [Not required](#not-required). |
| Untrusted input | AH-41: what the guard cannot read is refused. |
| Secrets and personal data | AH-39, as a request only. |
| Concurrent calls | None: sessions only read the harness; two changes of it meet in Git ([Git lifecycle](rules/git-lifecycle.md#parallel-work-and-recovery)). |
| Repetition and retry | None: reading an instruction twice changes nothing. |
| A dependency fails | AH-25 finds a client that no longer loads the entry; AH-41 covers a guard that fails. |
| Atomicity | AH-24 |
| Retention and erasure | None: nothing is stored. |
| Telemetry | None: the harness does not run; what an agent did shows in its commits and its [checkpoint report](references/checkpoint-report.md). |
| Paid or external calls | AH-39, as a request only; AH-23 and AH-41 for the models of helpers. |

## Not required

- A lock against what AH-39 forbids. GitHub refuses a push, force-push or deletion of `main` ([engineering environment](project/PROJECT.md#places)). It does not refuse a merge by an agent that uses the owner's account, or a force-push to another branch.
- Git hooks that cannot be skipped: they run on the workstation, and `--no-verify` passes them by ([commit messages](rules/git-commits.md#enforcement-and-its-limits)). CI repeats the checks of a push, not the check of a commit message.
- A refusal by the client. The repository holds no permission setting for Claude Code beyond the tools and mode of each native agent, and one with a shell can still change files ([model policy](../.claude/MODEL-POLICY.md#what-this-client-does-not-enforce)).
- Proof by static checks that a client loads what it should: AH-25 is a demonstration.
- A separate repository for core, or a tool that updates copies. Core is plain files; the project page names the version that was copied.
- That every gate travels with core. The checks behind the rules know the folders of this repository; a copy has the rules, and its project page names the commands that it does have.
- A measurement of what a session costs: [HARNESS.md](HARNESS.md#context-budget) says how such a claim is made, and AH-35 estimates size only.
- Checks that agnix already makes: the tests of this set keep what is specific to this repository or must block.
- Proof that a rule is right, or well written: its owner and [review](rules/review-policy.md) judge that, with [editorial craft](rules/documentation.md#editorial-craft).
- Requirements for `WORKFLOW.md`, the repository structure and `docs/`: they are linked here, not owned.

## Open questions

### Defects to fix

The owner decides about rules, adapters and native agents.

- **Defect:** the three tiers of [code quality](rules/code-quality.md#convention-tiers), two of the [verdicts](rules/review-policy.md#verdicts) and keeping issues in the repository depart from the usual forms, and no reason stands beside them. Waits: AH-27.
- **Defect:** a review does not show what it checked. For finished code nothing asks for outside standards, "no findings" needs no proof, and nobody knows how many serious defects our reviews miss. Target, decided by the owner: sources for each subject, each point met, not met or not checked; the strongest case against the code first; depth that follows the risk; the whole review posted on the pull request with the commit it read, a short check for a pure move, and the same form for the review of a whole package. The reviewers are tested before and after the change on old code, with at least six cases that hold a known defect and two that hold none. Decides: the tech lead, when (the [tracker](project/PROJECT.md#tracker) has the issue).

### Questions for the owner

- May the repository add refusals that hold for every copy of it? A GitHub ruleset against force-pushes on all branches would bind every client. Deny rules in the clients, for merging a pull request, `--no-verify` and reading `.env` files, would catch forgetfulness and not intent. Recommended: both. Decides: the owner, because it changes permissions. Waits: a stronger AH-P4.

### For the tech lead to find out

- Which measure of size keeps AH-P5? AH-33 counts lines, and single lines of `AGENTS.md` have more than 800 characters. The descriptions of all skills are loaded in every session too and are not counted, and Codex by default reads 32 KiB of instructions at most, of which `AGENTS.md` already fills most. Decides: the owner, on a proposal. Waits: AH-33.
- Does Cursor really run the guard before each subagent, and refuse when it fails? Its [tests](../.cursor/hooks/model-budget-guard.test.ts) prove its answers only. Decides: the tech lead. Waits: AH-41.
