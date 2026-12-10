# Agent knowledge and operating model

This is the file index for `.agents/`. [HARNESS.md](HARNESS.md) explains what each client loads and when. Root [`AGENTS.md`](../AGENTS.md) is the only always-loaded instruction. Its first engineering law is that requirements are the authority and code is an artifact. It then routes each task to what it needs. [Repository structure](../REPOSITORY-STRUCTURE.md) owns where files belong and when they retire; check it before adding harness folders or instruction files.

**Orientation for people:** the [engineering tour](../ENGINEERING.md) explains why the system works this way and the [process model](../WORKFLOW.md) defines the lifecycle, artifacts, work items, roles and terms. For an ordinary scoped task, skip both and load only what the task needs.

Permanent product and technical truth lives under [docs/product](../docs/product/README.md) and [docs/technical](../docs/technical/README.md). Work selection starts from [work/QUEUE.md](../work/QUEUE.md) ([work items](../WORKFLOW.md#work-items)); [STATUS.md](../STATUS.md) states what is demonstrated. Git history is not current authority.

## Where knowledge lives

| Kind | Purpose | Loading |
| --- | --- | --- |
| `AGENTS.md` | Requirements law, then goal, construction rules, authority, safety and task routing | Every session |
| `STATUS.md`, `ROADMAP.md` | Demonstrated boundary and strategy | Orientation; not authorization |
| `.agents/rules/` | Durable project rules, one owner per rule | When the task triggers them |
| `.agents/references/` | Role procedures and curated expertise | When the role needs them |
| `.agents/skills/<name>/SKILL.md` | Repeatable procedures | Description advertised; body on demand |
| [`.agents/knowledge/`](knowledge/README.md) | Professional manuals | One relevant domain when warranted |
| `docs/product`, `docs/technical` | Product bible and technical guarantees | The relevant owner and section |
| `work/changes/…/CHANGE.md` | An issue record; its optional `TASKS.md` holds the subtasks | Only when selected |
| `work/tasks/…/TASK.md` | An operation issue: a verification run, migration application or controlled experiment | Only when selected and authorized for its environment |
| `work/designs/open` | Design proposals not yet baselined | On demand; never product authority |
| Tests, fixtures, scripts | Executable evidence | Run selectively |

## Rules

- [`architecture-boundaries`](rules/architecture-boundaries.md): binding laws for apps (`web`, `api`, `worker`) and package shape. Load before placing or adding code.
- [`code-quality`](rules/code-quality.md): TypeScript, tests, dependencies, convention tiers and the structure gate. Stack rules load by work type: [`stack-web`](rules/stack-web.md), [`stack-data`](rules/stack-data.md), [`stack-server`](rules/stack-server.md).
- [`decision-rights`](rules/decision-rights.md): roles, simplification authority, selection, stop conditions and resource permissions.
- [`design`](rules/design.md): requirements analysis, design and independent design review.
- [`review-policy`](rules/review-policy.md): review types, severity, what every review checks, plan review.
- [`verification`](rules/verification.md): test levels, verification planning, retirement of code and its tests, verification records.
- [`git-lifecycle`](rules/git-lifecycle.md): branches, worktrees, locked merges, the structure gate at merge, issue closure.
- [`git-commits`](rules/git-commits.md): commit message format and evidence for every new commit.
- [`documentation`](rules/documentation.md), [`session-minutes`](rules/session-minutes.md), [`domain-design`](rules/domain-design.md), [`storyteller`](rules/storyteller.md), [`spending`](rules/spending.md).

## References

- Planning and construction: [planning](references/planning.md) (work breakdown and [subtasks](references/planning.md#subtasks)), [coordination](references/coordination.md), [plan review](rules/review-policy.md#plan-review).
- Owner decisions: [decision briefing](references/decision-briefing.md), required when requesting material owner approval; load it at the decision point.
- Repository health: [repository maintenance](references/repository-maintenance.md).
- Harness: [context economics](references/context-economics.md), [documentation navigation](references/documentation-navigation-standard.md), [industry practices](references/industry-practices.md).

## Roles and skills

- [Role catalog](roles/README.md), [catalog](roles/catalog.md), [assignments](roles/assignments.md), [UI playbook](roles/playbooks/ui-feature.md). Native subagents stay explicitly scoped.
- Skills live under [`skills/`](skills/); load a body when the task matches its description. Issue procedure: [`change-workflow`](skills/change-workflow/SKILL.md). Operation issue: [`task-workflow`](skills/task-workflow/SKILL.md).

## Repository commands

- `pnpm check:structure`: the structure gate. Run it while building and before handoff; `--prune` after fixing inherited debt; merges run the target's copy ([Git lifecycle](rules/git-lifecycle.md#structure-gate-at-merge)).
- `pnpm repo:footprint --base <ref>`: lines added and removed per package and kind of file.
- `pnpm docs:check`: broken Markdown links and heading anchors, then `docs/` pages with no route from `docs/README.md`. Passing it does not make a page true.
- `pnpm repo:snapshot`: writes `out/offscreen-snapshot.zip` from committed HEAD, without closed issue records and session notes.
