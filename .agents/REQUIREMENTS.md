# .agents requirements

- **ID prefix:** `AH`
- **Kind:** document tree
- **Owns:** the coding-agent harness: what root `AGENTS.md`, `.agents/` and the client adapters (`CLAUDE.md`, `CHATGPT.md`, `.claude/`, `.cursor/`, `.github/copilot-instructions.md`) must be: one entry, where each kind of instruction lives, how an agent reaches it, what an adapter may add, and what keeps it all current and small.
- **Does not own:** what a rule says (each rule owns that), the process ([process model](../WORKFLOW.md)), the documentation tree ([documentation requirements](../docs/REQUIREMENTS.md)), the quality gates, the Git hooks and the protection of `main` ([engineering environment](../docs/system/engineering-environment.md)), or the product's Storyteller and its prompts ([Storyteller](../packages/domain/storyteller/REQUIREMENTS.md)).

## Purpose

The harness gives every coding agent the binding rules of this repository at its start, and the procedure, standard or knowledge that its task needs when it needs it.
How each client loads it, and what a session costs, is explained in [HARNESS.md](HARNESS.md).
Consumers: the coding agents of Claude Code, Cursor, Codex, GitHub Copilot and ChatGPT, the owner, who sets the rules and pays for the agents' time, and the engineers who read them.

## Promises

- **AH-P1** **The same law for every agent.** Whichever program the owner opens, its agent is led to the same page first: requirements come before code, tests come before code, and the owner decides what the product does. Claude Code, Cursor and Codex load that page by themselves, Copilot is sent to it, and ChatGPT has to be told. An agent can still read it and not follow it, and nobody has yet tried the present page in a fresh session of each program.
  For: [one process for every agent](../WORKFLOW.md#principles), [who decides](../WORKFLOW.md#roles-and-decision-rights), [the AGENTS.md format](https://agents.md/).
- **AH-P2** **An agent finds the rule for its task.** It need not read everything: the first page says which file a task needs, each index is complete, and no link or command that a page names leads nowhere.
  For: [commands can be discovered, and an engineer needs no private knowledge](../docs/system/engineering-environment.md#engineering-system), [the Agent Skills specification](https://agentskills.io/specification).
- **AH-P3** **A rule stands in one place.** When the owner changes a rule, it is changed once, and no program keeps an older or a private version of it.
  For: [one owner for each fact](../docs/system/engineering-environment.md#invariants), [where requirements live](../REPOSITORY-STRUCTURE.md#where-requirements-live).
- **AH-P4** **Every agent is told what needs the owner's leave.** At its start it reads that it may not spend money on model calls, use secrets, deploy, destroy, force-push or merge to `main` by itself. This is a request and not a lock: nothing in the harness stops an agent that ignores it.
  For: [only the owner lands on `main`](../docs/system/engineering-environment.md#engineering-system), [what each approval allows](../WORKFLOW.md#roles-and-decision-rights), [secrets and credentials](../docs/system/security-boundaries.md#secrets-and-credentials).
- **AH-P5** **What every session reads stays short.** The owner pays for it each time, and an agent overlooks more in a long text. The number of lines is limited, not their length. Everything else is read only when a task needs it.
  For: [Claude Code memory](https://code.claude.com/docs/en/memory), [the Agent Skills specification](https://agentskills.io/specification).
- **AH-P6** **Helpers run on the models that the owner chose.** Each helper that an agent can start by name has one role, and its file names a model from the owner's list. Cursor is set up to refuse any other. In Claude Code nothing refuses it, and in both the model of the main session is chosen by hand.
  For: [the owner decides about spending](../WORKFLOW.md#roles-and-decision-rights).
- **AH-P7** **What an agent reads holds today.** A page says how things are now. It is not a diary, and it does not copy what the code can change behind its back.
  For: [current state, not an edit log](rules/documentation.md#current-state-not-an-edit-log), [the owners of facts](../WORKFLOW.md#artifacts).
- **AH-P8** **Work looks the same, whoever did it.** For everything that agents make there is one form, and the page that defines it can be found. What reaches the owner is a change that a person can follow.
  For: [one way to do each recurring thing, and a person can follow what lands](../docs/system/engineering-environment.md#engineering-system).

## Interface

### Offers

| Name                                                             | Kind                        | Statements                         |
| ---------------------------------------------------------------- | --------------------------- | ---------------------------------- |
| `AGENTS.md`                                                      | the entry                   | AH-1, AH-2, AH-21, AH-36 to AH-39  |
| `CLAUDE.md`, `CHATGPT.md`, `.github/copilot-instructions.md`     | the start of one client     | AH-2, AH-19, AH-33                 |
| `.agents/README.md`, `.agents/knowledge/README.md`               | indexes                     | AH-3, AH-11                        |
| `rules/`, `references/`, `skills/`, `knowledge/` under `.agents` | the four layers             | AH-7 to AH-9, AH-14 to AH-18       |
| `.claude/skills/<name>/SKILL.md`                                 | adapter of a skill          | AH-20                              |
| `.claude/agents/<name>.md`, `.cursor/agents/<name>.md`           | native agent                | AH-22, AH-23, AH-40                |
| `.cursor/rules/<name>.mdc`                                       | rule that a task calls in   | AH-19, AH-21                       |
| `.claude/MODEL-POLICY.md`, `.cursor/MODEL-POLICY.md`             | the models that are allowed | AH-23, AH-41                       |
| `pnpm docs:check`, `pnpm agents:lint`                            | commands                    | AH-14, AH-35, and every tested one |

### Errors

| Error                                                 | Means                                                       | What changed              | Statements       |
| ----------------------------------------------------- | ----------------------------------------------------------- | ------------------------- | ---------------- |
| A failed case of `pnpm docs:check`, which names an ID | The harness departs from that statement                     | Nothing                   | The one it names |
| An error of `pnpm agents:lint`                        | A skill or the setup of a client is malformed               | Nothing                   | AH-14, AH-35     |
| `Storyhand subagent blocked: …` in Cursor             | The model of a subagent is not permitted, or not recognized | Nothing; none was started | AH-41            |

### Configuration

| Setting                                                       | Required | Checked by      | Statements |
| ------------------------------------------------------------- | -------- | --------------- | ---------- |
| `OFFSCREEN_CURSOR_ALLOW_GROK`, in the environment of the hook | No       | The model guard | AH-41      |
| `disabled_rules` in `.agnix.toml`                             | No       | Review          | AH-35      |

## Required behavior

### The entry

Constrained by the [AGENTS.md open format](https://agents.md/).

- **AH-1** Under headings of their own, `AGENTS.md` states test-driven development as the only way to build, reliance on runtime evidence when behavior is explained or claimed, the one structure of server-side logic with the services and files that each requirement set lists, and the construction rules, each linking its rule. (for AH-P1)
- **AH-38** `AGENTS.md` states that the rules stand above patterns in existing code, and that a divergence is raised, never copied.
  Without it, an agent would take the nearest file as its model and spread an old fault. (for AH-P8)
- **AH-42** `AGENTS.md` states the requirements law, the goal, who decides what, and a table that names the files to read for each kind of task. (inspection) (for AH-P1, AH-P2)
- **AH-39** `AGENTS.md` names what needs explicit authorization: paid provider calls, secrets, deployment, protected and destructive operations.
  It also says that an agent never force-pushes, never pushes to `main` or merges into it, and never discards work that it did not create. (inspection) (for AH-P4)
- **AH-2** Every supported client is led to `AGENTS.md` at the start of a session: `CLAUDE.md` imports it with `@AGENTS.md`, `.github/copilot-instructions.md` links it, Cursor and Codex read it natively, and `CHATGPT.md` instructs loading it. (for AH-P1)
- **AH-21** `AGENTS.md` is the only instruction file that every session loads: no rule of one client is always applied, and no Cursor rule has `alwaysApply: true`.
  Without it, one client would follow a rule that the others never see, and every session would pay for it. (for AH-P1, AH-P5)

### Finding what a task needs

- **AH-3** Every Markdown file under `.agents/` can be reached by following relative links from `AGENTS.md`. (for AH-P2)
- **AH-4** Whatever a harness file names exists: the file and the heading of each relative link, each `.agents/`, `.claude/` or `.cursor/` path in code, and each `pnpm <script>` without `--filter` or `exec`, as a script of the root `package.json`. (for AH-P2)
- **AH-11** `.agents/README.md` lists every rule, reference and skill with one row each, and the knowledge router lists every knowledge guide. (for AH-P2)

### The layers

| Layer         | Holds                                                                                       | Must not hold                                                       |
| ------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `rules/`      | One binding engineering standard per file, triggered by a kind of task                      | Step-by-step procedures, background knowledge, product requirements |
| `references/` | The procedure of one process role                                                           | New binding standards; a rule restated                              |
| `skills/`     | One repeatable task procedure per skill: trigger, inputs, steps, stop conditions and output | Binding standards a rule owns; background knowledge beyond the task |
| `knowledge/`  | Product-agnostic professional engineering knowledge, one domain per guide                   | Binding rules, product requirements, project state                  |

- **AH-7** `.agents/` holds only `README.md`, `HARNESS.md`, this set, its `test/` folder and the four layers.
  Without it, a fifth place would hold instructions of which nobody can say how strongly they bind. (for AH-P3)
- **AH-8** Each file of a layer holds what the table above says of its layer, and nothing that it keeps out. (inspection)
  Without it, a binding rule could hide in a guide that nobody has to read. (for AH-P2, AH-P3)
- **AH-9** Every rule and reference opens directly under its title with `**Owns:**`, followed by `**Does not own:**`; every knowledge guide except the router opens with `**For:**`, naming the roles and decisions it serves.
  Without it, two files could claim one rule unnoticed. (for AH-P2, AH-P3)
- **AH-13** The roles, work items, states, verdicts and severities that the harness names, native agents included, are those that the [process model](../WORKFLOW.md) and the [review policy](rules/review-policy.md) define, under the same names; each vocabulary has one owner. (inspection)
  Without it, "Ready" from one agent would mean something else to the next. (for AH-P1, AH-P3)

### Skills

Constrained by the [Agent Skills specification](https://agentskills.io/specification).

- **AH-14** Every skill is a folder `skills/<name>/` holding `SKILL.md`, with YAML frontmatter whose `name` equals the folder name, uses only lowercase letters, digits and single hyphens, and has at most 64 characters. (analysis)
  `pnpm agents:lint` judges it, by the rules AS-001 to AS-006, AS-016 and AS-017.
  Without it, a client passes the skill over. (for AH-P2)
- **AH-15** Every skill's frontmatter has a non-empty `description` of at most 1024 characters and no fields other than those the specification defines (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`). (for AH-P2)
- **AH-16** A skill's description says what the skill does, when to use it and, where an adjacent skill could match the same request, what it is not for; no two skills have the same trigger. (inspection)
  Without it, an agent would pick the wrong procedure: the description is all that it sees beforehand. (for AH-P2)
- **AH-18** A skill's supporting files sit in its own folder and are linked from its `SKILL.md`. (for AH-P2)

### Client adapters

- **AH-19** A client adapter holds only what its client needs to reach the canonical harness, and the client's own mechanics: loading syntax, model routing, tool permissions and transport.
  It states no engineering policy that the canonical harness lacks, and contradicts none. (inspection) (for AH-P1, AH-P3)
- **AH-20** Every skill has a Claude Code adapter `.claude/skills/<name>/SKILL.md` with the same `name` and `description` as the canonical skill and a body that only points to it; there is no adapter without a canonical skill. (for AH-P1, AH-P3)
- **AH-22** Every native agent definition has a `name` equal to its file name.
  Without it, a dispatch by the name that the model policy lists would find no agent, or another one. (for AH-P6)
- **AH-40** A role that is defined natively in more than one client has the same responsibility, write permission and procedure in each; only its model may differ. (inspection) (for AH-P1)
- **AH-23** Every native agent's model setting is one its client's model policy permits. (for AH-P6)
- **AH-41** Before Cursor starts a subagent, it runs the model guard: a model that the policy does not permit, or a guard that fails, starts none. (inspection)
  A model that needs the owner's approval is refused until `OFFSCREEN_CURSOR_ALLOW_GROK` says that it was given. (for AH-P6)

### One form for each thing that agents make

- **AH-36** `AGENTS.md` states that units of one kind are built from one strict format, and links the [engineering precision rule](rules/engineering-precision.md).
  For each kind of artifact, that rule names the file that owns its format and the check that refuses a departure, or says that review judges it. (for AH-P8)
- **AH-37** The [pull request rule](rules/pull-requests.md) owns what one pull request to `main` holds: its one kind, its size limits, how larger work is split, and its description.
  `AGENTS.md` links it, and `.github/pull_request_template.md` has the headings the rule names, in the rule's order. (for AH-P8)

### Changing the harness

- **AH-24** A change to the harness is made in the file that owns the fact, and every adapter, index and router it affects changes in the same commit.
  The row of a file in an index agrees with the opening line of that file. (inspection) (for AH-P3, AH-P7)
- **AH-25** After a change to `AGENTS.md`, an adapter or a skill description, a fresh session in each supported client that can be run states the requirements law, names the file to load for a sample task and names `pnpm check:structure` as the check before handoff; the result is recorded in the issue record. (demonstration) (for AH-P1)

## Services

None: the harness is text that agents read, with one hook, and holds no server-side logic.

## Files

None: this section lists the source of packages and apps; the files of the harness are in its [index](README.md).

## Owned data

None: the harness stores nothing; its files are kept by Git.

## Invariants

- **AH-26** Every binding statement has one owning file; another harness file that needs it links that file's heading instead of restating it.
  `AGENTS.md` states the always-on rules in summary and links their owners. (inspection) (for AH-P3)
- **AH-27** Where a recognized industry convention covers a practice (Conventional Commits, Agent Skills, Nygard and MADR decision records, Diátaxis, RFC 2119 words), the harness adopts it in its conventional form and names it; a local departure states its reason beside it. (inspection)
  Without it, agents and engineers would have to learn private forms for what they already know. (for AH-P2)
- **AH-28** The harness holds no product requirement, product invariant or Storyteller behavior.
  An obligation of the product that binds an agent lives in the product, system or component requirements that own it, and the routing table of `AGENTS.md` leads to it. (inspection)
  Without it, an agent could build to a copy that the product has left behind. (for AH-P3)
- **AH-29** No harness file holds a commit SHA or an ISO date. (for AH-P7)
- **AH-32** Every harness file describes the current state: no standing, evidence, run result, pass number or issue ID as history, no override appendix, supersession banner or correction section. (inspection) (for AH-P7)
- **AH-30** No harness file restates what the source owns and can change without it: dependency versions, package lists, configuration values or file inventories. (inspection) (for AH-P7)
- **AH-31** The harness names the product by its current name, Storyhand; the repository and package scope names stay as they are.
  Without it, agents would write the old name into texts that people read. (for AH-P7)

## Bounds

- **AH-33** **Limit:** `AGENTS.md`, together with every other file a client loads at session start (`CLAUDE.md`, `.github/copilot-instructions.md`), has at most 200 lines. (for AH-P5)
- **AH-34** **Limit:** a skill's frontmatter and body have at most 500 lines together; more detail moves to its supporting files. (for AH-P5)

agnix warns at these values (AH-35), which never block:

| Policy value                               | Value                   | Serves |
| ------------------------------------------ | ----------------------- | ------ |
| `AS-021`, the body of a skill              | About 5000 tokens       | AH-35  |
| `CC-MEM-014`, one instruction file         | 200 lines               | AH-35  |
| `CC-MEM-015`, everything loaded at a start | agnix's combined budget | AH-35  |

## Best effort

- **AH-35** `pnpm docs:check` runs the maintained agent-configuration linter [agnix](https://github.com/agent-sh/agnix) for Claude Code, Cursor, Codex and Copilot.
  Its errors fail the check; its warnings about size, ambiguous instructions and the setup of a client never block.
  A rule is disabled in `.agnix.toml` only with its reason beside it. (inspection) (for AH-P2, AH-P5)

## Concerns

| Concern                   | Answer                                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | AH-39, which asks and does not refuse; what refuses is under [Not required](#not-required).                                               |
| Untrusted input           | AH-41: what the guard cannot read is refused.                                                                                             |
| Secrets and personal data | AH-39, as a request only.                                                                                                                 |
| Concurrent calls          | None: sessions only read the harness; two changes of it meet in Git ([Git lifecycle](rules/git-lifecycle.md#parallel-work-and-recovery)). |
| Repetition and retry      | None: reading an instruction twice changes nothing.                                                                                       |
| A dependency fails        | AH-25 finds a client that no longer loads the entry; AH-41 covers a guard that fails.                                                     |
| Atomicity                 | AH-24                                                                                                                                     |
| Retention and erasure     | None: nothing is stored.                                                                                                                  |
| Telemetry                 | None: the harness does not run; what an agent did shows in its commits and its [checkpoint report](references/checkpoint-report.md).      |
| Paid or external calls    | AH-39, as a request only; AH-23 and AH-41 for the models of helpers.                                                                      |

## Not required

- A lock against what AH-39 forbids. GitHub refuses a push, force-push or deletion of `main` ([engineering environment](../docs/system/engineering-environment.md#engineering-system)). It does not refuse a merge by an agent that uses the owner's account, or a force-push to another branch.
- Git hooks that cannot be skipped: they run on the workstation, and `--no-verify` passes them by ([commit messages](rules/git-commits.md#enforcement-and-its-limits)). CI repeats the checks of a push, not the check of a commit message.
- A refusal by the client. The repository holds no permission setting for Claude Code beyond the tools and mode of each native agent, and one with a shell can still change files ([model policy](../.claude/MODEL-POLICY.md#what-this-client-does-not-enforce)). A person's own settings can refuse more.
- Proof by static checks that a client loads what it should: AH-25 is a demonstration.
- A measurement of what a session costs: [HARNESS.md](HARNESS.md#context-budget) says how such a claim is made, and AH-35 estimates size only.
- Checks that agnix already makes: the tests of this set keep what is specific to this repository or must block.
- Proof that a rule is right, or well written: its owner and [review](rules/review-policy.md) judge that, with [editorial craft](rules/documentation.md#editorial-craft).
- Requirements for `WORKFLOW.md`, `REPOSITORY-STRUCTURE.md` and `docs/`: they are linked here, not owned.

## Open questions

### Defects to fix

- **AH-25:** no check in a fresh session is recorded for the present `AGENTS.md`, in any client. Decides: the coordinator of the [harness issue](../work/open/component-requirements/ah-req-01-harness-requirements/ISSUE.md), who runs it.
- **AH-13:** utility worker, evidence runner, failure localizer, researcher and documentation integrator are native agents, but neither the [process model](../WORKFLOW.md#roles-and-decision-rights) nor [roles](references/roles.md) defines such a role.
- **AH-19:** the Cursor rule [local-infra-unblock](../.cursor/rules/local-infra-unblock.mdc) forbids an agent to use the ambient `kubectl` context and to stop a process by its number alone. The canonical rules say the first only of written procedures and the second not at all, so agents of other clients are not told.
- **AH-19:** the Cursor rule [execution-depth](../.cursor/rules/execution-depth.mdc) tells the agent never to bypass "the branch guard", and there is none.
- **AH-13:** Claude's [evidence runner](../.claude/agents/evidence-runner.md) waits for `DEPTH=VERIFY`, a word that only [Cursor's policy](../.cursor/MODEL-POLICY.md#execution-depth-is-not-model-price) explains.
- **AH-40:** the evidence runner may edit no file in Claude Code, and may edit evidence files in Cursor.
- **AH-30:** [code quality](rules/code-quality.md#structure-gate) lists the files that the structure gate protects, and the list already lacks `check-coverage.ts`.
- **AH-32:** [commit messages](rules/git-commits.md#enforcement-and-its-limits) says that installing the hooks keeps an existing hooks path unless `--force` is given. The command replaces it without asking and has no such option. [Git lifecycle](rules/git-lifecycle.md#parallel-work-and-recovery) names two of the three hooks.
- **AH-27:** the three tiers of [code quality](rules/code-quality.md#convention-tiers) and keeping issues in the repository depart from the usual forms, and no reason stands beside them.

### Questions for the owner

- May the repository itself refuse what agents are only asked not to do: merging a pull request, force-pushing a branch, skipping a hook, reading the file with the provider key? Today an agent that forgets the rule could do each of them. Recommended: yes, by the permission settings that the clients offer for this. Decides: the owner, because it changes permissions. Waits: a stronger AH-P4.

### For the tech lead to find out

- **AH-33:** the limit counts lines, and single lines of `AGENTS.md` have more than 800 characters. Which measure of size would keep AH-P5, and what do the clients cut off?
- **AH-41:** the [tests of the guard](../.cursor/hooks/model-budget-guard.test.ts) name no statement, and nobody recorded that Cursor really runs the hook.
