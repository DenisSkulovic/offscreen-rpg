# Coding-agent harness requirements

Component requirements of the coding-agent harness: root `AGENTS.md`, `.agents/` and the client adapters (`CLAUDE.md`, `CHATGPT.md`, `.claude/`, `.cursor/`, `.github/copilot-instructions.md`), ID prefix `AH`. **Owns:** what the instructions every coding agent loads must be: one entry, where each kind of instruction lives and what it may hold, how an agent reaches it, what each client adapter may add, and what keeps the corpus current and small. **Does not own:** the engineering rules themselves (each rule owns its own content), the process model ([WORKFLOW.md](../WORKFLOW.md)), the documentation tree ([documentation requirements](../docs/REQUIREMENTS.md)), the guarantees of the engineering system and its quality gates ([engineering environment](../docs/system/engineering-environment.md)), or the product's Storyteller, its prompts and model routes. How each client loads the harness, the context budget and the external practice it follows are explained in [HARNESS.md](HARNESS.md). The specification tests are in [test/](test/harness.check.ts) and run with `pnpm docs:check`.

## Purpose

The harness gives every coding agent, in every supported client, the repository's binding engineering rules at session start and the procedure, standard or professional knowledge its task needs on demand, from one canonical source, at the lowest context cost that keeps the work correct. Its consumers are the coding agents of Claude Code, Cursor, Codex, GitHub Copilot and ChatGPT, the owner who sets the rules, and the engineers who read them. Constrained by the [requirements law](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact) and the owner's direction that recorded standards follow mainstream industry convention.

## Required behavior

**Entry.** Constrained by the [AGENTS.md open format](https://agents.md/).

- **AH-1** Root `AGENTS.md` is the only instruction file every session loads. It states the requirements law, test-driven development as the only way any change is built (under a heading of that name, linking the [test-driven development rule](rules/test-driven-development.md)), reliance on runtime evidence when behavior is explained or claimed (under its own heading, linking the [runtime evidence rule](rules/runtime-evidence.md)), the one structure all server-side logic has (under a heading "Service structure", linking the [service structure rule](rules/service-structure.md), with the services and the files each package's requirement set lists), that the rules stand above patterns observed in existing code and a divergence is raised, never copied (under a heading "Rules stand above existing code"), the goal, the construction rules in one line each (under a heading "Before you change code", linking the [construction rule](rules/construction.md) that holds them in full), decision rights, the safety limits and a routing table from task to file.
- **AH-36** Under the heading "Built like a microwave", `AGENTS.md` states that units of one kind are built from one strict format, and links the [engineering precision rule](rules/engineering-precision.md).
  For each kind of artifact, that rule names the file that owns its format and the check that refuses a departure, or says that review judges it.
- **AH-37** The [pull request rule](rules/pull-requests.md) owns what one pull request to `main` holds: its one kind, its size limits, how larger work is split, and its description.
  `AGENTS.md` links it, and `.github/pull_request_template.md` has the headings the rule names, in the rule's order.
- **AH-2** Every supported client receives `AGENTS.md` at session start: `CLAUDE.md` imports it with `@AGENTS.md`, `.github/copilot-instructions.md` links it, Cursor and Codex read it natively, and `CHATGPT.md` instructs loading it.
- **AH-3** Every file under `.agents/` can be reached by following relative links from `AGENTS.md`.
- **AH-4** Every relative link in a harness file resolves to an existing file, and every heading anchor in such a link resolves to a heading of that file.
- **AH-5** Every `.agents/`, `.claude/` or `.cursor/` path named in a harness file's code span exists.
- **AH-6** Every `pnpm <script>` a harness file names, without `--filter` or `exec`, is a script of the root `package.json`.

**Layers.**

- **AH-7** `.agents/` holds only `README.md`, `HARNESS.md`, this set, its `test/` folder and the four layers: `rules/`, `references/`, `skills/` and `knowledge/`.
- **AH-8** Each layer holds one kind of content:

  | Layer         | Holds                                                                                       | Must not hold                                                       |
  | ------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
  | `rules/`      | One binding engineering standard per file, triggered by a kind of task                      | Step-by-step procedures, background knowledge, product requirements |
  | `references/` | The procedure of one process role                                                           | New binding standards; a rule restated                              |
  | `skills/`     | One repeatable task procedure per skill: trigger, inputs, steps, stop conditions and output | Binding standards a rule owns; background knowledge beyond the task |
  | `knowledge/`  | Product-agnostic professional engineering knowledge, one domain per guide                   | Binding rules, product requirements, project state                  |

  (inspection)

- **AH-9** Every rule and reference opens directly under its title with `**Owns:**`, naming what it owns, followed by `**Does not own:**`.
- **AH-10** Every knowledge guide other than its router opens directly under its title with `**For:**`, naming the roles and decisions it serves.
- **AH-11** `.agents/README.md` lists every rule, reference and skill with one row each, and the knowledge router lists every knowledge guide. A row's description agrees with the file's opening line. (Row presence is tested; agreement is inspection.)
- **AH-12** The roles named in rules, references, skills and native agent definitions are the roles the [process model](../WORKFLOW.md#roles-and-decision-rights) defines, under the same names. (inspection)
- **AH-13** The work items, states, verdicts and severities named in the harness are those the [process model](../WORKFLOW.md) and the [review policy](rules/review-policy.md) define, under the same names; each vocabulary has one owner. (inspection)

**Skills.** Constrained by the [Agent Skills specification](https://agentskills.io/specification).

- **AH-14** Every skill is a folder `skills/<name>/` holding `SKILL.md` with YAML frontmatter whose `name` equals the folder name, uses only lowercase letters, digits and single hyphens, and is at most 64 characters. Verified by the agnix rules AS-001 to AS-006, AS-016 and AS-017, which fail `pnpm agents:lint`.
- **AH-15** Every skill's frontmatter has a non-empty `description` of at most 1024 characters and no fields other than those the specification defines (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`).
- **AH-16** A skill's description states what the skill does and when to use it, and, where an adjacent skill could match the same request, what it is not for. (inspection)
- **AH-17** No two skills have the same trigger. (inspection)
- **AH-18** A skill's supporting files sit in its own folder and are linked from its `SKILL.md`.

**Client adapters.** Constrained by the [AGENTS.md format](https://agents.md/): one instruction set that every client reads; client files point to it.

- **AH-19** A client adapter holds only what its client needs to reach the canonical harness and the client's own mechanics: loading syntax, model routing, tool permissions and transport. It states no engineering policy that the canonical harness lacks, and contradicts none. (inspection)
- **AH-20** Every skill has a Claude Code adapter `.claude/skills/<name>/SKILL.md` with the same `name` and `description` as the canonical skill and a body that only points to it; there is no adapter without a canonical skill.
- **AH-21** No client rule is always applied: no Cursor rule has `alwaysApply: true`. `AGENTS.md` is the always-on surface.
- **AH-22** Every native agent definition has a `name` equal to its file name and names a process role. A role defined natively in more than one client has the same responsibility, write permission and procedure in each; only its model may differ. (Names are tested; equivalence is inspection.)
- **AH-23** Every native agent's model setting is one its client's model policy permits.

**Change.** Constrained by [documents describe the current state](../AGENTS.md#documents-describe-the-current-state).

- **AH-24** A change to the harness is made in the file that owns the fact, and every adapter, index and router it affects changes in the same commit. (inspection)
- **AH-25** After a change to `AGENTS.md`, an adapter or a skill description, a fresh session in each supported client that can be run states the requirements law, names the file to load for a sample task and names `pnpm check:structure` as the check before handoff; the result is recorded in the issue record. (demonstration)

## Invariants

- **AH-26** Every binding statement has one owning file; another harness file that needs it links that file's heading instead of restating it. `AGENTS.md` states the always-on rules in summary and links their owners. (inspection)
- **AH-27** Where a recognized industry convention covers a practice (for example Conventional Commits, the Agent Skills specification, Nygard and MADR decision records, Diátaxis, RFC 2119 requirement words), the harness adopts it in its conventional form and names it; a local departure states its reason beside it. (inspection)
- **AH-28** The harness holds no product requirement, product invariant or Storyteller behavior. An obligation an agent must obey that is specific to the product lives in the specification that owns it (product, system or component requirements), which binds every agent through the [requirements law](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact); the `AGENTS.md` routing table routes the task to it. (inspection)
- **AH-29** No harness file records standing or evidence: no commit SHA, ISO date, run result, pass number or issue ID used as history. (SHAs and dates are tested; the rest is inspection.)
- **AH-30** No harness file restates what the source owns and can change without it: dependency versions, package lists, configuration values or file inventories. (inspection)
- **AH-31** The harness names the product by its current name, Storyhand; the repository and package scope names stay as they are.
- **AH-32** Every harness file describes the current state, with no override appendix, supersession banner or correction section ([current state, not an edit log](rules/documentation.md#current-state-not-an-edit-log)). (inspection)

## Bounds

- **AH-33** **Limit:** `AGENTS.md`, together with every other file a client loads at session start (`CLAUDE.md`, `.github/copilot-instructions.md`), is at most 200 lines ([Claude Code memory](https://code.claude.com/docs/en/memory): keep instruction files under 200 lines).
- **AH-34** **Limit:** a skill's frontmatter and body are at most 500 lines together ([Agent Skills specification](https://agentskills.io/specification): keep `SKILL.md` under 500 lines and move detail to supporting files).

## Best effort

- **AH-35** `pnpm docs:check` runs the maintained agent-configuration linter [agnix](https://github.com/agent-sh/agnix), configured in `.agnix.toml` for Claude Code, Cursor, Codex and Copilot, over the whole repository. It warns when a skill body exceeds about 5000 tokens (AS-021), an instruction file exceeds 200 lines (CC-MEM-014) or the always-loaded instructions together exceed their combined budget (CC-MEM-015), and reports ambiguous instructions and client-specific configuration faults. Its errors fail the check; its warnings never block, and the limits AH-33 and AH-34 block. A rule is disabled in `.agnix.toml` only with its reason beside it. (inspection of `.agnix.toml` and `package.json`)

## Not required

- **Proof that a client loads what it should.** Static checks prove routes and shape, not client behavior; AH-25 is a demonstration.
- **Cost measurement.** Claims about the cost of a session follow [HARNESS.md](HARNESS.md#context-budget); AH-35 estimates size, not cost.
- **Checks agnix already makes.** This set's own tests keep only what is specific to this repository or must block.
- **Semantic correctness of a rule.** The tests show that a route and shape exist, not that a rule is right; each rule's owner and review own that.
- **Prose style.** [Editorial craft](rules/documentation.md#editorial-craft) and review own it.
- **Requirements for `WORKFLOW.md`, `REPOSITORY-STRUCTURE.md` and `docs/`.** They are linked here, not owned.
