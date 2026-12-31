# Claude Code | model routing and native agents

This file applies only when Claude Code is the selected client. It sets model routing, native agents and session launch for this client. It does not redefine roles, acceptance, architecture or safety; those stay in [AGENTS.md](../AGENTS.md) and [WORKFLOW.md](../WORKFLOW.md). Delegated work follows [coordination](../.agents/references/coordination.md) and [subtasks](../.agents/references/planning.md#subtasks).

These are the owner's routing defaults, not measured costs or a comparison of model quality. Claude Code accepts the stable aliases `haiku`, `sonnet`, `opus` and `fable` as well as a full model id. This policy uses `haiku`, `sonnet` and `opus`.

## Model routing

| Responsibility                 | Alias               | When                                                                                                                                                                                                                                  |
| ------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coordinator                    | `sonnet`            | One selected issue: sequencing, diff review, verification records, closure                                                                                                                                                            |
| Developer                      | `sonnet`            | One subtask: reads its requirements, then the whole mechanism, chooses the implementation inside it, keeps the [structure gate](../.agents/project/PROJECT.md#commands) green. Consequential algorithms arrive settled in the subtask |
| Utility worker                 | `haiku`             | Deterministic chores: status, link sweeps, pre-specified edits, exact command sequences. Stops on ambiguity                                                                                                                           |
| Evidence runner                | `haiku`             | Runs an exact authorized command and reports the result. Judging the result beyond the subtask belongs to the coordinator                                                                                                             |
| Failure localization           | `sonnet`            | One failing command or assertion. Read-only; no patch                                                                                                                                                                                 |
| Documentation edits            | `haiku` or `sonnet` | Haiku for an already-specified link or wording edit; Sonnet when the edit changes a technical claim. Use the utility worker or the developer                                                                                          |
| Requirement sets               | `opus`              | Writing and reviewing a unit's [promises and reasons](../.agents/rules/requirement-sets.md): finding why a statement exists takes judgment. The dispatch passes the model                                                             |
| Code review of routine work    | `sonnet`            | The one [independent review](../.agents/rules/review-policy.md#review-types) before merge, in a fresh `general-purpose` agent that did not build the change. Small work gets none                                                     |
| Exceptional advanced reasoning | `opus`              | One named task the owner explicitly approves. Never the default                                                                                                                                                                       |

Do not silently substitute `fable`, a full dated model id or an inherited parent model for these rows. If an alias is unavailable in the running build, stop and report it; do not guess a replacement.

## Running a selected issue or batch

Start the coordinator in a fresh Sonnet session. The coordinator owns:

- sequencing;
- any shared factual preflight;
- diff acceptance;
- Git operations and closure.

It dispatches under [parallel dispatch](../.agents/references/coordination.md#parallel-dispatch):

- `developer` for one subtask, or for one issue of a single pull request;
- `utility-worker` for non-trivial deterministic chores;
- `evidence-runner` for assigned factual checks.

Trivial commands and edits it does directly. It does not use `general-purpose`, `Explore`, agent teams or a second coordinator as the routine implementation route. The two directions of a requirement set's [review](../.agents/rules/requirement-sets.md#review) each run in a fresh `general-purpose` agent, and so does a code review. Any other exception needs a concrete need the named agents cannot meet, explained before dispatch. An issue of one pull request may go to one developer whole when it is one goal of the [size a helper gets](../.agents/references/coordination.md#before-dispatch); otherwise it is split into subtasks. If a named agent is unavailable, report it and do bounded direct work, or stop that assignment.

Launch from the repository root (Claude Code v2.1.269 or later; confirm the installed version and the loaded agent roster):

```bash
CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS=6 \
CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1 \
CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS=4 \
claude --model sonnet
```

**Dispatch.**

- Up to six agents run at once, those of a workflow included. The client does not count workflow agents, so leave room for them before you start one. Fill the slots only with independent work that is ready, and never beyond what the owner can review: [at most six pull requests wait](../.agents/rules/pull-requests.md#order-and-number-waiting).
- One heavy command (tests, build, lint, type check, push) runs at a time on a machine, across every agent and session. On the owner's workstation a personal hook makes the others wait. When it answers `NOT RUN: another heavy command held the lock`, do other work and try again; never work around it.
- Do not nest agents, queue workers behind the cap, or spawn replacements for routine reports.
- Wait on long checks through a completion notification or a bounded wait, not repeated polling turns. Look at progress only for a material failure, a resource risk or a scheduling decision.
- Keep the assigned verification and its timeouts.

**Workflows.** A dynamic workflow (a script that runs several agents) is allowed for a sequence that repeats for many units, when the owner has asked for that work to be run with agents. Aim for fewer than five agents in a run. Its agents follow the same rules as any other: the model table (the script names each agent's model, or it runs on the session's), one worktree for each writer, and no merging. Ultracode stays off, because it ignores the agent limit.

These environment variables limit ordinary agent spawning and the agents of one workflow run. They do not limit total tokens, spending, resumed agents or other sessions.

**Do not:**

- enable agent teams;
- bypass permission controls;
- turn on ultracode;
- change global settings or add hooks, unless the owner asks for it;
- use arbitrary token or time cutoffs to skip required verification.

Existing worktrees on older branches follow this policy as read from the primary checkout. Do not merge or copy policy files into those branches to refresh them.

**Allowance.** The weekly allowance is paid for whether it is used or not. Two things are judged: the value it brings, and how little is left over at its reset. Never spend it on agents without a real task. The [delivery report](../.agents/project/PROJECT.md#commands) shows both, and [delivery](../.agents/references/delivery.md#the-measures) says what to do when one is off. The allowance is not an API price.

## What this client does not enforce

**Model choice.** The subagent `model` field selects an alias when the product honors it. No hook here rejects other models, and nothing here observes billing. A frontmatter alias is policy, not proof of what was billed. The parent model is a manual session choice: start coordinators on Sonnet, and use Opus only for the rows that name it or when the owner selects it.

**Permissions.** A parent in an automatic or bypass permission mode can override a subagent's `permissionMode`. Tool allowlists are the control this repository actually sets, and no agent here uses `bypassPermissions`. Bash-capable agents are not OS-level read-only sandboxes: lacking Edit and Write does not prevent shell mutation.

## Native agents

| Agent               | Model  | Tools                               | Writes                                                                                                            |
| ------------------- | ------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `developer`         | sonnet | Read, Grep, Glob, Edit, Write, Bash | Its assigned mechanism and that mechanism's tests only; never another subtask's mechanism or the quality controls |
| `utility-worker`    | haiku  | Read, Grep, Glob, Edit, Write, Bash | Pre-specified mechanical edits only                                                                               |
| `evidence-runner`   | haiku  | Read, Grep, Glob, Bash              | No file edits                                                                                                     |
| `failure-localizer` | sonnet | Read, Grep, Glob, Bash              | No file edits                                                                                                     |
| `design-reviewer`   | sonnet | Read, Glob, Grep                    | None. Explicit request only                                                                                       |
| `test-strategist`   | sonnet | Read, Glob, Grep                    | None. Explicit request only                                                                                       |

**Limits on native agents.** They never:

- select work;
- merge branches;
- run heavy verification;
- read secrets;
- authorize paid application calls;
- perform destructive operations.

**Respect the gates.** A client limitation is not permission to skip ownership, correctness or safety gates. Respect tool ceilings, effective permissions and named command authority. Stop rather than silently substitute a model, and do not launch extra agents automatically.

**The agent that built a change does not review it.** Its handoff report is not a review verdict. A review needs an independent context with adequate access, following the [review policy](../.agents/rules/review-policy.md#review-identity-and-evidence-reuse).

**Trivial work.** Do a trivial edit directly. Never spawn an agent to satisfy a ritual.
