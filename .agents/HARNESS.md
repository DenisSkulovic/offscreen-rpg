# Coding-agent harness | layer zero

**Owns:** how coding agents (Claude Code, Cursor, Codex, Copilot, ChatGPT) load this repository's instructions: `.agents/`, `AGENTS.md`, `CLAUDE.md`, `CHATGPT.md`, `.cursor/`, `.claude/` and `.github/copilot-instructions.md`. **Not:** the in-game Storyteller, its prompts or model behavior. [WORKFLOW.md](../WORKFLOW.md) is the human lifecycle map; [ENGINEERING.md](../ENGINEERING.md) is the public tour. Neither is a second policy owner.

The harness keeps three authority layers apart: product documentation (what and why), technical documentation (architecture, authority and invariants) and code with tests (what is built). The binding order is the [requirements law](../AGENTS.md#requirements-are-the-authority-code-is-an-artifact) in `AGENTS.md`, which every client that loads that file receives at startup. Code never becomes the product specification.

## What each client loads

| Client                           | Loaded at start                                                                                    | Everything else                                                                                                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code                      | `CLAUDE.md`, which imports `AGENTS.md` with `@AGENTS.md`                                           | Skill descriptions from `.claude/skills/` (thin adapters to `.agents/skills/`); native agents and model routing in [.claude/MODEL-POLICY.md](../.claude/MODEL-POLICY.md) |
| Cursor                           | `AGENTS.md` (native support)                                                                       | `.cursor/rules/*.mdc` by description or path match; canonical skills; [.cursor/MODEL-POLICY.md](../.cursor/MODEL-POLICY.md)                                              |
| Codex                            | `AGENTS.md` (native support)                                                                       | Skills, rules and references on demand                                                                                                                                   |
| GitHub Copilot                   | [.github/copilot-instructions.md](../.github/copilot-instructions.md), which points to `AGENTS.md` | On demand                                                                                                                                                                |
| ChatGPT (read-only, no checkout) | Nothing automatically; load `AGENTS.md` and [CHATGPT.md](../CHATGPT.md) from the active branch     | On demand through repository access or a `pnpm repo:snapshot` archive                                                                                                    |

`AGENTS.md` is the only always-loaded instruction file. Its routing table says what each task loads. Everything else loads on demand:

| Surface                                     | Load when                                                                                                         |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `.agents/rules/`                            | The task triggers that rule (code placement, code quality, verification, Git, authority, spending, documentation) |
| `.agents/references/`                       | The role needs it: planner standard, task card, coordination, readiness review, owner briefing, maintenance       |
| `.agents/skills/<name>/SKILL.md`            | The task matches the skill's description                                                                          |
| [`.agents/knowledge/`](knowledge/README.md) | A consequential design or review decision needs one professional domain                                           |
| `docs/`, packages and tests                 | After scope and authority are known: the relevant section, symbol and caller                                      |

Do not preload all rules, skills, docs or code because the context window is large. The [file index](README.md) lists the files.

## The structure gate

Written policy guides behavior but cannot guarantee it. Structural growth is therefore checked mechanically: agents run `pnpm check:structure` while building and before handoff; the locked join runs the target's copy of the gate, so a candidate cannot weaken it; the pre-push hook and CI give earlier, bypassable signals. The quality controls are owner-controlled, and a product Change cannot change them. [Code quality](rules/code-quality.md#structure-gate) owns what the gate checks; [Git lifecycle](rules/git-lifecycle.md#structure-gate-at-the-join) owns how joins enforce it and what is preventive versus detection only.

## Context expansion

- **R0:** the task statement, `AGENTS.md` (including the requirements law) and the constraints it names.
- **R1:** the affected requirement owners, then one product or technical section, or the exact rule or skill. Search filenames and headings before opening large documents.
- **R2:** the owning code, its callers and the relevant failure path, after those requirements. For an implementation card, the whole mechanism it names.
- **R3:** broader investigation, history or specialist references, only for a named remaining uncertainty.

Stop widening when you can state the authority, the current route, a meaningful negative case and the next action. At a role change, pass decisions and evidence identifiers, not the transcript. Before deep source, read the nearest source-adjacent README.

## Sessions, roles and receipts

- **Continuity:** [session minutes](rules/session-minutes.md) keep significant owner statements and decisions across chats. Fresh substantive sessions read the latest relevant entry; minutes are context, not contracts or permission.
- **Roles:** [work authority](rules/work-authority.md#engineering-roles) owns who decides what. The [role catalog](roles/README.md) helps choose specialist roles. A subagent or independent chat is a context cost, not a mandatory step or a permission grant. A native read-only critic does not replace an independent review context when one is required.
- **Receipts:** for substantial investigations, designs, reviews and writes, name the inspected branch and full HEAD SHA, recheck affected paths if the branch moved, and separate committed HEAD from dirty files. An agent that cannot see the local worktree says it is unobservable, not clean. Separate ratified target, observed implementation, test proof, live proof and proposal.

## Guardrails

- No unapproved provider calls, deployments, destructive resets, secrets or automatic paid review loops. Inspection is not permission to mutate.
- A review must add new evidence or independent judgment; repeated praise is redundant cost.
- Add a skill only for a distinct trigger with expert procedure and an evaluable benefit. Consolidate overlapping advice.
- Retrieval tools beyond built-in search (semantic databases, always-on MCP servers) need separate selection, measured evidence and permission.
- Fix drift in its owning file; Git keeps the history.

## Proving that clients load it

Static Markdown checks do not prove tool behavior. After an instruction change, check in a fresh Claude Code, Cursor and Codex session, and one delegated Claude worker, that each can state the requirements law (requirements are the authority; code is the artifact; read them before assessing the implementation) and names the file it must load for a task (for example a database migration) and the command that must pass before handoff (`pnpm check:structure`). Record what actually loaded. Reading the rule text in this file is not evidence that a fresh session reasoned from it. At the 2026-12-09 activation, Claude Code and a delegated Claude worker passed the earlier load check (name the migration file and `pnpm check:structure`); they were not asked to state the requirements law, which this Change adds. Cursor (not logged in) and Codex (not installed) were not run. Run the Cursor check before substantial construction in Cursor. Claim no token saving until it is measured. When a coding-agent session goes wrong, use the `harness-audit` skill for setup problems or [context economics](references/context-economics.md) for waste, and fix one owning layer.
