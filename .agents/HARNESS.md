# Agent harness | how coding agents load this repository

This file covers how coding agents load this repository's instructions:

- which agents: Claude Code, Cursor, Codex, GitHub Copilot and ChatGPT;
- which files: `AGENTS.md`, `CLAUDE.md`, `CHATGPT.md`, `.agents/`, `.claude/`, `.cursor/` and `.github/copilot-instructions.md`;
- what a session costs in context, and the external practice this setup follows.

It does not cover an AI that is part of the product, its prompts or its model behavior. The [requirements law](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact) in `AGENTS.md` is the binding order, and every client that loads that file receives it at startup.

## What each client loads

| Client                           | Loaded at start                                                                                    | On demand                                                                                                                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code                      | `CLAUDE.md`, which imports `AGENTS.md` with `@AGENTS.md`                                           | Skill descriptions from `.claude/skills/` (thin adapters to `.agents/skills/`); native agents and model routing in [.claude/MODEL-POLICY.md](../.claude/MODEL-POLICY.md)                                                                         |
| Cursor                           | `AGENTS.md` (native support)                                                                       | `.cursor/rules/*.mdc` by description or path match (none is always applied); skills from `.agents/skills/`; native agents in `.cursor/agents/` under [.cursor/MODEL-POLICY.md](../.cursor/MODEL-POLICY.md), enforced by the `subagentStart` hook |
| Codex                            | `AGENTS.md` (native support)                                                                       | Whatever `AGENTS.md` routes to, read as files; native skill discovery is not verified                                                                                                                                                            |
| GitHub Copilot                   | [.github/copilot-instructions.md](../.github/copilot-instructions.md), which points to `AGENTS.md` | Whatever `AGENTS.md` routes to, read as files                                                                                                                                                                                                    |
| ChatGPT (read-only, no checkout) | Nothing; load `AGENTS.md` and [CHATGPT.md](../CHATGPT.md) from the active branch                   | Through repository access or a [snapshot](project/PROJECT.md#commands)                                                                                                                                                                           |

`AGENTS.md` is the only always-loaded instruction. Its routing table says what each task loads; the [file index](README.md) lists everything. Do not preload rules, skills, documentation or code because the context window is large.

| Surface                                      | Load when                                                        |
| -------------------------------------------- | ---------------------------------------------------------------- |
| `.agents/rules/`                             | The task triggers that rule                                      |
| `.agents/stacks/<name>/`, `.agents/project/` | The task triggers that rule; the project page loads at the start |
| `.agents/references/`                        | The role needs that procedure                                    |
| `.agents/skills/<name>/SKILL.md`             | The task matches the skill's description                         |
| [`.agents/knowledge/`](knowledge/README.md)  | A consequential design or review decision needs that domain      |
| `docs/`, packages and tests                  | After scope and requirements are known: the relevant section     |

## Context budget

Optimize accepted, maintainable work per unit of total cost. That cost includes subscription allowance, billed usage, human attention, elapsed time, repeated context and rework. A smaller prompt that omits a crucial invariant is not cheaper.

Context is spent in three places:

1. **Startup:** the always-on `AGENTS.md`, `CLAUDE.md` and skill descriptions; [agnix](REQUIREMENTS.md#best-effort) reports their size. Each repeated instruction costs attention in every session.
2. **Per task:** requirement sections, code, skill bodies, logs and review output. Load only what resolves the current uncertainty.
3. **Accumulated conversation:** obsolete tool output, repeated debate and copied file content. This often outweighs the startup cost.

**Read in layers and stop early.** Widen the context one step at a time:

1. The task statement, `AGENTS.md` and the constraints it names.
2. The affected requirement headings, or the exact rule or skill. Search filenames and headings before opening large files.
3. The owning code, its callers and the failure path. For a subtask, read the whole mechanism it names, and the nearest source README before deep source.
4. Broader history or specialist knowledge, only for a named remaining uncertainty.

Stop when you can state the governing requirement, the current route, a meaningful negative case and the next action. At a role change, pass decisions and evidence identifiers, not the transcript.

| Question                     | First lookup                                    | Widen if                                        |
| ---------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| What should happen?          | The product requirement heading                 | Acceptance is undecided or contradictory        |
| Who guarantees correctness?  | The system requirement heading                  | State, retry or failure ownership is unclear    |
| What runs today?             | `rg` for the path or symbol; owner and callers  | A named cross-package path affects the result   |
| What professional knowledge? | One skill or engineering guide section          | It cannot distinguish the valid alternatives    |
| Did it work?                 | A targeted deterministic test and the real diff | The negative case needs integration or a person |

**Delegate for context hygiene, not only difficulty.** A subagent is also a context boundary. The coordinator keeps judgment, integration state and open decisions. A bounded chore that needs many reads, searches or mechanical edits, where only the result matters, goes to the client's utility route:

- Claude Code uses Haiku;
- Cursor uses Auto;
- both are defined in each client's model policy.

A delegated chore has a known finish line and stops on ambiguity. Do not delegate one or two small actions. Implementation, architecture, security reasoning and open-ended diagnosis stay on the stronger route.

**Do not make the developer redo settled design.** The tech lead does the expensive investigation and alternatives. A [subtask](references/planning.md#subtasks) gives the developer:

- the requirement anchors;
- two to five starting points;
- one failure case;
- the cheapest relevant check.

An unresolved contradiction goes back to the tech lead with concise evidence.

**Machine time.** Prefer pinned pnpm, workspace filters, warm Turbo, Next, Vitest and TypeScript caches, and staged check cadence. Never rebuild, reinstall or run end-to-end suites after every small edit, and never skip checks by default.

**Claude Code session hygiene.** Use:

- `/clear` between unrelated tasks;
- `/compact` within a long continuing task;
- `/context all` to inspect eager instructions;
- `/usage` for reported usage.

Subscription usage bars are not API prices.

**Measuring.** Record what actually loaded, the model and tool calls, tokens and time when the client reports them, wrong turns, owner interventions and defects caught. Never convert Markdown byte counts into claimed token savings. A claim of improvement needs the same accepted scope rerun in a fresh context, including rework and human corrections.

## Sessions and evidence

- **Continuity:** [hand-over comments](rules/github-issues.md#handing-over-unfinished-work) keep significant owner statements and decisions across sessions. They are context, not requirements or permission.
- **Roles:** [roles](references/roles.md) helps choose specialist roles and shapes handoffs. A subagent or independent session costs context and grants no permission. A native read-only critic does not replace an independent review context when one is required.
- **Revision identity:** for substantial investigations, designs, reviews and writes:
  - name the branch and full HEAD SHA you inspected;
  - recheck affected paths if the branch moved;
  - separate committed state from uncommitted files. An agent that cannot see the local worktree says so; it does not call it clean.
  - keep the approved baseline, observed implementation, test evidence, live evidence and proposals distinct.

## Guardrails

- No unapproved provider calls, deployments, destructive resets, secrets or automatic paid review loops. Inspection is not permission to change anything.
- A review must add evidence or independent judgment.
- Add a skill only for a distinct trigger with real procedure and a benefit that can be checked. Consolidate overlapping advice.
- Retrieval tooling beyond built-in search, such as semantic indexes or always-on MCP servers, needs its own selection, measured evidence and permission.
- Fix drift in the file that owns it.

## External practice this setup follows

| Source                                                                                     | Practice                                                                                        | How it applies here                                                                             |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [OpenAI harness engineering](https://openai.com/index/harness-engineering/)                | A small `AGENTS.md` that routes, indexed repository truth, enforced rules, regular pruning      | `AGENTS.md` routes; maintained specifications own the content; stale agent documents are pruned |
| [Claude Code best practices](https://code.claude.com/docs/en/best-practices)               | Short project memory, scoped rules, on-demand skills, enforceable checks                        | Specialist procedure lives in skills; no review agents for trivial work                         |
| [Claude Code memory](https://code.claude.com/docs/en/memory)                               | `@path` imports, `AGENTS.md` support, `/context all`                                            | The explicit `@AGENTS.md` import does not depend on a client version; no symlinks, for Windows  |
| [Claude Code costs](https://code.claude.com/docs/en/costs)                                 | Context accumulates; clear or compact; MCP and subagent overhead                                | Avoid long mixed-purpose sessions; record usage only when the client reports it                 |
| [Claude Code skills](https://code.claude.com/docs/en/skills)                               | Skills are advertised by description; the body loads on use                                     | Thin `.claude/skills/` adapters point to `.agents/skills/`                                      |
| [Cursor rules](https://cursor.com/docs/rules) and [skills](https://cursor.com/docs/skills) | `AGENTS.md` support; always-on, description, path and manual rules; `.agents/skills/` discovery | No redundant always-on rule; `.agents/skills/` is the portable skill directory                  |
| [Agent Skills specification](https://agentskills.io/specification)                         | Name and description frontmatter; supporting files loaded only when needed                      | Short precise triggers and stable links; no vague "expert" skills                               |
| [GitHub Spec Kit](https://github.github.com/spec-kit/)                                     | Specification, plan and tasks as distinct steps                                                 | The same intent-first order, through our own requirement owners, without installing Spec Kit    |

The separation of engineering roles from the clients and models that perform them is this repository's own design choice, not an established industry result.

## Proving that clients load it

Static Markdown checks do not prove client behavior. After an instruction change, open a fresh session in each client that can be run (Claude Code, Cursor, Codex, GitHub Copilot) and in one delegated Claude subagent, and record the result in the issue ([AH-25](REQUIREMENTS.md#required-behavior)). In each, check that the agent:

- can state the requirements law: requirements are the authority, code is the artifact, and the requirements are read before the implementation is assessed;
- names the file to load for a sample task, such as a database migration;
- names the command that must pass before handoff, the [structure gate](project/PROJECT.md#commands).

Record what actually loaded. Run the Cursor check before substantial construction in Cursor.

These client behaviors are not yet verified:

- whether Cursor de-duplicates the same skill reached through `.agents/skills/` and `.claude/skills/`;
- which skills each client loads automatically;
- whether this setup saves tokens.

When a session goes wrong, use the `harness-audit` skill.
